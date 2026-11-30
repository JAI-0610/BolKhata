from __future__ import annotations

import asyncio
import gzip
import hashlib
import json
import mimetypes
import os
import threading
import time
import uuid
from collections import defaultdict
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import (
    Cookie,
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    Request,
    Response,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel

from backend.asr import asr_service, compute_pcm16_rms_db
from backend.auth import (
    SESSION_COOKIE_NAME,
    SESSION_TTL_DAYS,
    create_session_token,
    decode_session_token,
    hash_password,
    verify_password,
)
from backend.db import LedgerDatabase
from backend.nlu import parse_command


class SignupRequest(BaseModel):
    ownerName: str
    shopName: str
    category: str = "Kirana / Grocery"
    identifier: str
    password: str
    defaultLanguage: str = "en-IN"


class LoginRequest(BaseModel):
    identifier: str
    password: str


class ShopSettingsRequest(BaseModel):
    shopName: str | None = None
    category: str | None = None
    upiId: str | None = None
    supplierPhone: str | None = None
    defaultLanguage: str | None = None


class VoiceCommandRequest(BaseModel):
    transcript: str
    pendingAction: dict[str, Any] | None = None
    awaitingRestockApproval: bool = False
    language: str = "en-IN"


class CreateTransactionRequest(BaseModel):
    id: str | None = None
    type: str
    mode: str
    customerId: str | None = None
    customerName: str = "Walk-in Customer"
    items: list[dict[str, Any]] = []
    amount: float
    rawTranscript: str = ""
    timestamp: str | None = None
    displayTime: str | None = None


class EditAmountRequest(BaseModel):
    amount: float


class CreateCustomerRequest(BaseModel):
    name: str
    tag: str = ""
    phone: str = ""
    initialBalance: float = 0.0


class CreateInventoryRequest(BaseModel):
    name: str
    unit: str = "kg"
    stock: float = 0.0
    pricePerUnit: float = 0.0
    lowStockThreshold: float = 5.0
    aliases: list[str] = []


class AdjustInventoryRequest(BaseModel):
    delta: float


class ShopSyncHub:
    """Manages active multi-device WebSocket connections per shop_id."""

    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = defaultdict(set)
        self._lock = threading.Lock()

    def connect(self, shop_id: str, ws: WebSocket) -> None:
        with self._lock:
            self._connections[shop_id].add(ws)

    def disconnect(self, shop_id: str, ws: WebSocket) -> None:
        with self._lock:
            conns = self._connections.get(shop_id)
            if conns and ws in conns:
                conns.discard(ws)

    async def broadcast_state(self, shop_id: str, state: dict[str, Any], event: str = "sync") -> None:
        with self._lock:
            targets = list(self._connections.get(shop_id, set()))
        if not targets:
            return
        payload = json.dumps({"type": "state_sync", "event": event, "state": state})
        dead: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_text(payload)
            except Exception:
                dead.append(ws)
        if dead:
            with self._lock:
                for ws in dead:
                    self._connections[shop_id].discard(ws)


db = LedgerDatabase()
sync_hub = ShopSyncHub()


def _format_qty(val: float) -> str:
    return str(int(val)) if val == int(val) else str(val)


def _set_auth_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        max_age=SESSION_TTL_DAYS * 24 * 60 * 60,
        path="/",
    )


def get_current_session(
    bolkhata_session: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
) -> dict[str, Any]:
    session = decode_session_token(db, bolkhata_session)
    if not session:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return session


def execute_nlu_action(
    shop_id: str,
    parsed: dict[str, Any],
    asr_meta: dict[str, Any] | None = None,
    initial_state: dict[str, Any] | None = None,
) -> dict[str, Any]:
    state = initial_state or db.get_state(shop_id)
    status = parsed.get("status", "NOISE")
    intent = parsed.get("intent") or status

    asr_lang = (asr_meta or {}).get("language", state.get("defaultLanguage", "en-IN"))
    asr_conf = float((asr_meta or {}).get("confidence", 1.0))
    asr_lat = float((asr_meta or {}).get("latency_ms", 0.0))

    if status == "NOISE":
        spoken = parsed.get("spokenPrompt") or "Shoor zyada hai, phir se boliye."
        db.log_voice_event(
            shop_id=shop_id,
            transcript=parsed.get("rawTranscript", ""),
            language=asr_lang,
            confidence=asr_conf,
            latency_ms=asr_lat,
            parsed_intent="NOISE",
            raw_entities={"fuzzy_matches": parsed.get("fuzzy_matches", [])},
            status="REJECTED_NOISE",
        )
        return {
            "nlu": parsed,
            "state": db.get_state(shop_id),
            "spoken_reply": spoken,
            "transaction": None,
            "toast_kind": "error",
            "toast_title": spoken,
            "toast_detail": "No ledger entry was saved.",
            "mutated": False,
        }

    if status in ("DISAMBIGUATE_CUSTOMER", "MISSING_CUSTOMER", "MISSING_AMOUNT"):
        spoken = parsed.get("spokenPrompt") or "Clarification needed."
        db.log_voice_event(
            shop_id=shop_id,
            transcript=parsed.get("rawTranscript", ""),
            language=asr_lang,
            confidence=asr_conf,
            latency_ms=asr_lat,
            parsed_intent=str(intent),
            raw_entities={
                "items": parsed.get("items", []),
                "amount": parsed.get("amount"),
                "fuzzy_matches": parsed.get("fuzzy_matches", []),
            },
            status=status,
        )
        return {
            "nlu": parsed,
            "state": db.get_state(shop_id),
            "spoken_reply": spoken,
            "transaction": None,
            "toast_kind": "info",
            "mutated": False,
        }

    tx: dict[str, Any] | None = None
    spoken_reply = ""
    toast_kind = "success"
    toast_title = ""
    toast_detail = ""
    extra_flags: dict[str, Any] = {}
    mutated = False

    if intent == "ADD_CREDIT":
        cust = parsed.get("customer")
        created_auto = False
        if not cust and parsed.get("newCustomerName"):
            cust = db.create_customer(shop_id, str(parsed["newCustomerName"]))
            parsed["customer"] = cust
            created_auto = True

        amt = float(parsed["amount"])
        res = db.add_transaction(
            shop_id,
            {
                "type": "CREDIT",
                "mode": "UDHAAR",
                "customerId": cust["id"],
                "customerName": cust["name"],
                "items": parsed.get("items", []),
                "amount": amt,
                "rawTranscript": parsed.get("rawTranscript", ""),
            },
        )
        state = res["state"]
        tx = res["transaction"]
        mutated = True
        updated_cust = next((c for c in state["customers"] if c["id"] == cust["id"]), cust)
        items_str = ", ".join(
            f"{_format_qty(i['quantity'])} {i['unit']} {i['name']}" for i in parsed.get("items", [])
        )
        prefix = f"New customer {cust['name']} created · " if created_auto else ""
        toast_title = f"Added ₹{_format_qty(amt)} Udhaar to {cust['name']}"
        toast_detail = (
            f"{prefix}{items_str + ' · ' if items_str else ''}Updated balance: ₹{_format_qty(updated_cust['balance'])}"
        )
        spoken_reply = (
            f"Naye customer {cust['name']} ke khate mein {_format_qty(amt)} rupaye udhaar likh diye."
            if created_auto
            else f"{cust['name']} ke khate mein {_format_qty(amt)} rupaye udhaar likh diye."
        )

    elif intent == "RECORD_PAYMENT":
        cust = parsed["customer"]
        amt = float(parsed["amount"])
        mode = parsed.get("mode") or "UPI"
        res = db.add_transaction(
            shop_id,
            {
                "type": "PAYMENT",
                "mode": mode,
                "customerId": cust["id"],
                "customerName": cust["name"],
                "items": [],
                "amount": amt,
                "rawTranscript": parsed.get("rawTranscript", ""),
            },
        )
        state = res["state"]
        tx = res["transaction"]
        mutated = True
        updated_cust = next((c for c in state["customers"] if c["id"] == cust["id"]), cust)
        rem = max(0.0, float(updated_cust["balance"]))
        toast_title = f"Recorded ₹{_format_qty(amt)} {mode} from {cust['name']}"
        toast_detail = f"Remaining balance: ₹{_format_qty(rem)}"
        spoken_reply = f"{cust['name']} se {_format_qty(amt)} rupaye {mode} mila. Baki balance {_format_qty(rem)} rupaye."

    elif intent == "CASH_SALE":
        amt = float(parsed["amount"])
        mode = parsed.get("mode") or "CASH"
        cust = parsed.get("customer")
        res = db.add_transaction(
            shop_id,
            {
                "type": "SALE",
                "mode": mode,
                "customerId": cust["id"] if cust else None,
                "customerName": cust["name"] if cust else "Walk-in Customer",
                "items": parsed.get("items", []),
                "amount": amt,
                "rawTranscript": parsed.get("rawTranscript", ""),
            },
        )
        state = res["state"]
        tx = res["transaction"]
        mutated = True
        items_str = ", ".join(
            f"{_format_qty(i['quantity'])} {i['unit']} {i['name']}" for i in parsed.get("items", [])
        )
        toast_title = f"{mode} Sale Recorded: ₹{_format_qty(amt)}"
        toast_detail = items_str or (cust["name"] if cust else "Walk-in counter bill")
        spoken_reply = f"{mode} mein {_format_qty(amt)} rupaye ki sale darj ho gayi."

    elif intent == "CHECK_BALANCE":
        cust = parsed["customer"]
        live_cust = next((c for c in state["customers"] if c["id"] == cust["id"]), cust)
        bal = max(0.0, float(live_cust["balance"]))
        toast_kind = "info"
        toast_title = f"{live_cust['name']}: ₹{_format_qty(bal)} baki hai"
        toast_detail = f"Last entry: {live_cust['lastEntryLabel']}"
        spoken_reply = f"{live_cust['name']} ka {_format_qty(bal)} rupaye baki hai. Last entry {live_cust['lastEntryLabel']}."

    elif intent == "CHECK_STOCK":
        toast_kind = "info"
        items = parsed.get("items", [])
        if not state["inventory"]:
            toast_title = "Inventory is empty"
            toast_detail = "Say 'Stock mein 25 kilo basmati rice add karo' or click + Add Product."
            spoken_reply = "Abhi inventory mein koi product nahi hai. Pehle stock add karein."
        elif items and not parsed.get("checkAllLow"):
            lines = []
            for req_item in items:
                inv = next((i for i in state["inventory"] if i["id"] == req_item.get("inventoryId")), None)
                if inv:
                    low_note = " (LOW STOCK!)" if inv["stock"] < inv["lowStockThreshold"] else ""
                    lines.append(f"{inv['name']}: {_format_qty(inv['stock'])} {inv['unit']}{low_note}")
            summary = " · ".join(lines) or "Product stock checked."
            toast_title = summary
            fuzzy_notes = parsed.get("fuzzy_matches", [])
            toast_detail = (
                f"Fuzzy matched '{fuzzy_notes[0]['query']}' → {fuzzy_notes[0]['matched']} ({fuzzy_notes[0]['score']}%)"
                if fuzzy_notes
                else "Live SQLite inventory"
            )
            spoken_reply = f"{summary.replace(':', ' abhi')} bacha hai."
        else:
            low_items = [i for i in state["inventory"] if i["stock"] < i["lowStockThreshold"]]
            if low_items:
                low_str = ", ".join(f"{i['name']} ({_format_qty(i['stock'])} {i['unit']})" for i in low_items)
                toast_title = f"{len(low_items)} Low-Stock Product(s)"
                toast_detail = low_str
                spoken_reply = f"Low stock items hain: {low_str}."
            else:
                toast_title = "All products are well stocked"
                toast_detail = "Every product is above its low-stock threshold."
                spoken_reply = "Sabhi products ka stock theek hai."

    elif intent == "ADD_STOCK":
        items = parsed.get("items", [])
        state = db.add_stock(shop_id, items)
        mutated = True
        summary = ", ".join(f"+{_format_qty(i['quantity'])} {i['unit']} {i['name']}" for i in items)
        toast_title = f"Stock Updated: {summary}"
        toast_detail = "Saved to your shop's SQLite inventory."
        spoken_reply = f"Stock update ho gaya: {summary} add kiya."

    elif intent == "ADD_CUSTOMER":
        new_name = parsed.get("newCustomerName") or "New Customer"
        created_cust = db.create_customer(shop_id, new_name)
        amt = parsed.get("amount")
        mutated = True
        if amt is not None and float(amt) > 0:
            res = db.add_transaction(
                shop_id,
                {
                    "type": "CREDIT",
                    "mode": "UDHAAR",
                    "customerId": created_cust["id"],
                    "customerName": created_cust["name"],
                    "items": parsed.get("items", []),
                    "amount": float(amt),
                    "rawTranscript": parsed.get("rawTranscript", ""),
                },
            )
            state = res["state"]
            tx = res["transaction"]
            toast_title = f"Added {created_cust['name']} + ₹{_format_qty(float(amt))} Udhaar"
            toast_detail = "Customer created and ledger updated."
            spoken_reply = f"Naya customer {created_cust['name']} add ho gaya aur {_format_qty(float(amt))} rupaye udhaar likh diya."
        else:
            state = db.get_state(shop_id)
            toast_title = f"Customer Added: {created_cust['name']}"
            toast_detail = "Ready for voice khata entries."
            spoken_reply = f"Naya customer {created_cust['name']} khata mein add ho gaya."

    elif intent == "EDIT_AMOUNT":
        new_amt = float(parsed["amount"])
        try:
            res = db.edit_latest_amount(shop_id, new_amt)
            state = res["state"]
            tx = res["updated"]
            mutated = True
            toast_title = f"Updated latest amount: ₹{_format_qty(res['oldAmount'])} → ₹{_format_qty(tx['amount'])}"
            toast_detail = f"{tx['customerName']} ({tx['mode']})"
            spoken_reply = f"Amount badal kar {_format_qty(tx['amount'])} rupaye kar diya gaya hai."
        except ValueError:
            toast_kind = "error"
            toast_title = "No transaction to edit."
            spoken_reply = "Badalne ke liye koi entry nahi hai."

    elif intent == "UNDO":
        try:
            res = db.undo_latest(shop_id)
            state = res["state"]
            rev = res["reverted"]
            mutated = True
            toast_kind = "info"
            toast_title = f"Reverted: {rev['customerName']} (₹{_format_qty(rev['amount'])})"
            toast_detail = "Customer balance and inventory stock restored."
            spoken_reply = "Last entry wapas le li gayi hai."
        except ValueError:
            toast_kind = "error"
            toast_title = "Nothing left to undo."
            spoken_reply = "Undo karne ke liye koi entry nahi hai."

    elif intent == "CLOSING_SUMMARY":
        k = state["kpis"]
        toast_kind = "info"
        toast_title = "Aaj Ka Hisaab Ready"
        toast_detail = f"Cash ₹{_format_qty(k['cashToday'])} · UPI ₹{_format_qty(k['upiToday'])} · Udhaar +₹{_format_qty(k['newUdhaarToday'])}"
        spoken_reply = (
            f"Aaj Cash {_format_qty(k['cashToday'])} rupaye, UPI {_format_qty(k['upiToday'])} rupaye, "
            f"aur naya Udhaar {_format_qty(k['newUdhaarToday'])} rupaye hua. "
            f"{k['lowStockCount']} items low stock hain. Kya supplier ko WhatsApp restock message draft karoon?"
        )
        extra_flags["openClosingModal"] = True

    elif intent == "APPROVE_RESTOCK":
        low_count = state["kpis"]["lowStockCount"]
        toast_title = "Supplier WhatsApp restock message drafted"
        toast_detail = f"{low_count} low-stock item(s) included."
        spoken_reply = "Supplier ke liye WhatsApp restock message ready hai."
        extra_flags["triggerRestockWhatsApp"] = True

    vlog = db.log_voice_event(
        shop_id=shop_id,
        transcript=parsed.get("rawTranscript", ""),
        language=asr_lang,
        confidence=asr_conf,
        latency_ms=asr_lat,
        parsed_intent=str(intent),
        raw_entities={
            "customer": parsed.get("customer", {}).get("name")
            if parsed.get("customer")
            else parsed.get("newCustomerName"),
            "items": parsed.get("items", []),
            "amount": parsed.get("amount"),
            "mode": parsed.get("mode"),
            "fuzzy_matches": parsed.get("fuzzy_matches", []),
        },
        status="EXECUTED",
    )
    state["voiceLogs"] = [vlog, *state.get("voiceLogs", [])][:20]

    return {
        "nlu": parsed,
        "state": state,
        "spoken_reply": spoken_reply,
        "transaction": tx,
        "toast_kind": toast_kind,
        "toast_title": toast_title,
        "toast_detail": toast_detail,
        "mutated": mutated,
        **extra_flags,
    }


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if os.environ.get("WHISPER_SKIP_PRELOAD") != "1":
        threading.Thread(target=asr_service.load_model, daemon=True).start()
    yield


app = FastAPI(title="BolKhata Real-Time Multi-Tenant Voice AI", lifespan=lifespan)

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "asr": f"faster-whisper ({asr_service.model_size} {asr_service.compute_type} {asr_service.device})",
        "asr_loaded": asr_service.is_loaded(),
        "db": "sqlite-multi-tenant",
        "engine": "faster-whisper+rapidfuzz-zero-key",
        "optional_llm": bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("OPENAI_API_KEY")),
    }


# ── Authentication & Shop Account Routes ────────────────────────────────────────


@app.post("/api/auth/signup")
def auth_signup(req: SignupRequest, response: Response) -> dict[str, Any]:
    if len(req.password) < 4:
        raise HTTPException(status_code=400, detail="Password must be at least 4 characters")
    if not req.ownerName.strip() or not req.shopName.strip() or not req.identifier.strip():
        raise HTTPException(status_code=400, detail="Owner name, shop name, and phone/email are required")
    try:
        created = db.create_user_and_shop(
            owner_name=req.ownerName,
            shop_name=req.shopName,
            category=req.category or "Kirana / Grocery",
            identifier=req.identifier,
            password_hash=hash_password(req.password),
            default_language=req.defaultLanguage or "en-IN",
            is_guest=False,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    token = create_session_token(db, created["user"]["id"], created["shop"]["id"])
    _set_auth_cookie(response, token)
    return {
        "user": created["user"],
        "shop": created["shop"],
        "state": db.get_state(created["shop"]["id"]),
    }


@app.post("/api/auth/login")
def auth_login(req: LoginRequest, response: Response) -> dict[str, Any]:
    record = db.get_user_by_identifier(req.identifier)
    if not record or not verify_password(req.password, record["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid phone/email or password")
    token = create_session_token(db, record["user"]["id"], record["shop"]["id"])
    _set_auth_cookie(response, token)
    return {
        "user": record["user"],
        "shop": record["shop"],
        "state": db.get_state(record["shop"]["id"]),
    }


@app.post("/api/auth/guest")
def auth_guest(response: Response) -> dict[str, Any]:
    guest_slug = uuid.uuid4().hex[:6]
    created = db.create_user_and_shop(
        owner_name="Shopkeeper (Guest)",
        shop_name="My Shop Counter",
        category="Kirana / Grocery",
        identifier=f"guest-{guest_slug}@bolkhata.local",
        password_hash=hash_password(uuid.uuid4().hex, rounds=4),
        default_language="en-IN",
        is_guest=True,
    )
    token = create_session_token(db, created["user"]["id"], created["shop"]["id"])
    _set_auth_cookie(response, token)
    return {
        "user": created["user"],
        "shop": created["shop"],
        "state": db.get_state(created["shop"]["id"]),
    }


@app.post("/api/auth/logout")
def auth_logout(response: Response) -> dict[str, bool]:
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
    return {"ok": True}


@app.get("/api/auth/me")
def auth_me(session: dict[str, Any] = Depends(get_current_session)) -> dict[str, Any]:
    return {
        "user": session["user"],
        "shop": session["shop"],
        "state": db.get_state(session["shop"]["id"]),
    }


@app.patch("/api/shop/settings")
async def update_shop_settings(
    req: ShopSettingsRequest,
    session: dict[str, Any] = Depends(get_current_session),
) -> dict[str, Any]:
    shop_id = session["shop"]["id"]
    shop = db.update_shop_settings(
        shop_id=shop_id,
        shop_name=req.shopName,
        category=req.category,
        upi_id=req.upiId,
        supplier_phone=req.supplierPhone,
        default_language=req.defaultLanguage,
    )
    state = db.get_state(shop_id)
    await sync_hub.broadcast_state(shop_id, state, "shop_settings")
    return {"shop": shop, "state": state}


# ── Shop-Scoped Ledger, Inventory, Customers & Voice Routes ─────────────────────


@app.get("/api/state")
def get_state(session: dict[str, Any] = Depends(get_current_session)) -> dict[str, Any]:
    return db.get_state(session["shop"]["id"])


@app.post("/api/voice/command")
async def voice_command(
    req: VoiceCommandRequest,
    session: dict[str, Any] = Depends(get_current_session),
) -> dict[str, Any]:
    shop_id = session["shop"]["id"]
    state = db.get_state(shop_id)
    t0 = time.perf_counter()
    parsed = parse_command(
        req.transcript,
        state["customers"],
        state["inventory"],
        pending_action=req.pendingAction,
        awaiting_restock_approval=req.awaitingRestockApproval,
    )
    nlu_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    asr_meta = {
        "transcript": req.transcript,
        "language": req.language,
        "language_probability": 1.0,
        "avg_logprob": 0.0,
        "no_speech_prob": 0.0,
        "confidence": 1.0,
        "latency_ms": nlu_ms,
        "is_noise": False,
        "source": "text-command",
    }
    result = execute_nlu_action(shop_id, parsed, asr_meta=asr_meta, initial_state=state)
    result["asr"] = asr_meta
    if result.get("mutated"):
        await sync_hub.broadcast_state(shop_id, result["state"], "voice_command")
    return result


@app.post("/api/voice/transcribe")
async def voice_transcribe(
    file: UploadFile = File(...),
    language: str = Form("en-IN"),
    pending_action: str = Form(""),
    awaiting_restock: bool = Form(False),
    session: dict[str, Any] = Depends(get_current_session),
) -> dict[str, Any]:
    shop_id = session["shop"]["id"]
    audio_bytes = await file.read()
    state = db.get_state(shop_id)

    parsed_pending = None
    if pending_action.strip():
        try:
            parsed_pending = json.loads(pending_action)
        except json.JSONDecodeError:
            parsed_pending = None

    asr_meta = await asyncio.to_thread(
        asr_service.transcribe_bytes,
        audio_bytes,
        state["customers"],
        state["inventory"],
        file.filename or "audio.webm",
        language,
    )

    if asr_meta["is_noise"]:
        parsed = {
            "status": "NOISE",
            "items": [],
            "amount": None,
            "fuzzy_matches": [],
            "spokenPrompt": "Shoor zyada hai, phir se boliye.",
            "rawTranscript": asr_meta["transcript"],
        }
    else:
        parsed = parse_command(
            asr_meta["transcript"],
            state["customers"],
            state["inventory"],
            pending_action=parsed_pending,
            awaiting_restock_approval=awaiting_restock,
        )

    result = execute_nlu_action(shop_id, parsed, asr_meta=asr_meta, initial_state=state)
    result["asr"] = {**asr_meta, "source": "faster-whisper"}
    if result.get("mutated"):
        await sync_hub.broadcast_state(shop_id, result["state"], "voice_transcribe")
    return result


@app.websocket("/ws/voice")
async def ws_voice(websocket: WebSocket) -> None:
    token = websocket.cookies.get(SESSION_COOKIE_NAME)
    session = decode_session_token(db, token)
    if not session:
        await websocket.close(code=4401)
        return
    shop_id = session["shop"]["id"]
    await websocket.accept()

    audio_buffer = bytearray()
    mime_type = "audio/webm"
    language = session["shop"].get("defaultLanguage", "en-IN")
    pending_action: dict[str, Any] | None = None
    awaiting_restock = False
    speech_active = False
    silence_frames = 0

    async def flush_and_process() -> None:
        nonlocal audio_buffer, speech_active, silence_frames
        if len(audio_buffer) < 128:
            audio_buffer.clear()
            speech_active = False
            silence_frames = 0
            return

        payload = bytes(audio_buffer)
        audio_buffer.clear()
        speech_active = False
        silence_frames = 0
        await websocket.send_json({"type": "vad_state", "active": False, "rms_db": -60.0})

        ext = ".pcm" if "pcm" in mime_type else ".webm"
        state = db.get_state(shop_id)
        asr_meta = await asyncio.to_thread(
            asr_service.transcribe_bytes,
            payload,
            state["customers"],
            state["inventory"],
            f"stream{ext}",
            language,
        )
        await websocket.send_json(
            {
                "type": "transcript",
                "text": asr_meta["transcript"],
                "language": asr_meta["language"],
                "confidence": asr_meta["confidence"],
                "latency_ms": asr_meta["latency_ms"],
                "avg_logprob": asr_meta["avg_logprob"],
                "no_speech_prob": asr_meta["no_speech_prob"],
                "initial_prompt": asr_meta.get("initial_prompt", ""),
                "is_noise": asr_meta["is_noise"],
            }
        )

        if asr_meta["is_noise"]:
            parsed = {
                "status": "NOISE",
                "items": [],
                "amount": None,
                "fuzzy_matches": [],
                "spokenPrompt": "Shoor zyada hai, phir se boliye.",
                "rawTranscript": asr_meta["transcript"],
            }
        else:
            parsed = parse_command(
                asr_meta["transcript"],
                state["customers"],
                state["inventory"],
                pending_action=pending_action,
                awaiting_restock_approval=awaiting_restock,
            )

        res = execute_nlu_action(shop_id, parsed, asr_meta={**asr_meta, "source": "faster-whisper-ws"}, initial_state=state)
        await websocket.send_json(
            {
                "type": "nlu_result",
                "nlu": res["nlu"],
                "spoken_reply": res["spoken_reply"],
                "toast_kind": res["toast_kind"],
                "toast_title": res.get("toast_title", ""),
                "toast_detail": res.get("toast_detail", ""),
                "openClosingModal": res.get("openClosingModal", False),
                "triggerRestockWhatsApp": res.get("triggerRestockWhatsApp", False),
            }
        )
        await websocket.send_json(
            {
                "type": "state_update",
                "state": res["state"],
                "transaction": res["transaction"],
            }
        )
        if res.get("mutated"):
            await sync_hub.broadcast_state(shop_id, res["state"], "ws_voice")

    try:
        while True:
            msg = await websocket.receive()
            if msg.get("type") == "websocket.disconnect":
                break
            if "bytes" in msg and msg["bytes"] is not None:
                chunk = msg["bytes"]
                audio_buffer.extend(chunk)
                if "pcm" in mime_type:
                    rms_db = compute_pcm16_rms_db(chunk)
                    is_voice = rms_db > -42.0
                    if is_voice:
                        speech_active = True
                        silence_frames = 0
                    elif speech_active:
                        silence_frames += 1
                    await websocket.send_json(
                        {"type": "vad_state", "active": is_voice, "rms_db": round(rms_db, 1)}
                    )
                    if speech_active and silence_frames >= 6:
                        await flush_and_process()
                else:
                    await websocket.send_json(
                        {"type": "vad_state", "active": True, "rms_db": -18.0}
                    )
            elif "text" in msg and msg["text"] is not None:
                data = json.loads(msg["text"])
                mtype = data.get("type")
                if mtype == "config":
                    mime_type = str(data.get("mimeType") or "audio/webm")
                    language = str(data.get("language") or "en-IN")
                    pending_action = data.get("pendingAction")
                    awaiting_restock = bool(data.get("awaitingRestockApproval", False))
                    audio_buffer.clear()
                elif mtype == "end_speech":
                    await flush_and_process()
                elif mtype == "ping":
                    await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass


@app.websocket("/ws/sync/{shop_id}")
async def ws_sync(websocket: WebSocket, shop_id: str) -> None:
    token = websocket.cookies.get(SESSION_COOKIE_NAME)
    session = decode_session_token(db, token)
    if not session or session["shop"]["id"] != shop_id:
        await websocket.close(code=4403)
        return
    await websocket.accept()
    sync_hub.connect(shop_id, websocket)
    try:
        await websocket.send_json({"type": "state_sync", "event": "connected", "state": db.get_state(shop_id)})
        while True:
            text = await websocket.receive_text()
            if text == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        sync_hub.disconnect(shop_id, websocket)
    except Exception:
        sync_hub.disconnect(shop_id, websocket)


@app.post("/api/transactions", status_code=201)
async def create_transaction(
    req: CreateTransactionRequest,
    session: dict[str, Any] = Depends(get_current_session),
) -> dict[str, Any]:
    shop_id = session["shop"]["id"]
    try:
        res = db.add_transaction(shop_id, req.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await sync_hub.broadcast_state(shop_id, res["state"], "transaction_created")
    return res


@app.post("/api/undo")
async def undo_transaction(session: dict[str, Any] = Depends(get_current_session)) -> dict[str, Any]:
    shop_id = session["shop"]["id"]
    try:
        res = db.undo_latest(shop_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await sync_hub.broadcast_state(shop_id, res["state"], "undo")
    return res


@app.patch("/api/transactions/latest")
async def edit_latest_transaction(
    req: EditAmountRequest,
    session: dict[str, Any] = Depends(get_current_session),
) -> dict[str, Any]:
    shop_id = session["shop"]["id"]
    try:
        res = db.edit_latest_amount(shop_id, req.amount)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await sync_hub.broadcast_state(shop_id, res["state"], "edit_latest")
    return res


@app.post("/api/customers", status_code=201)
async def create_customer(
    req: CreateCustomerRequest,
    session: dict[str, Any] = Depends(get_current_session),
) -> dict[str, Any]:
    shop_id = session["shop"]["id"]
    try:
        customer = db.create_customer(shop_id, req.name, req.phone, req.tag, req.initialBalance)
        state = db.get_state(shop_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await sync_hub.broadcast_state(shop_id, state, "customer_created")
    return {"customer": customer, "state": state}


@app.post("/api/inventory", status_code=201)
async def create_inventory(
    req: CreateInventoryRequest,
    session: dict[str, Any] = Depends(get_current_session),
) -> dict[str, Any]:
    shop_id = session["shop"]["id"]
    try:
        item = db.create_inventory_item(
            shop_id=shop_id,
            name=req.name,
            unit=req.unit,
            stock=req.stock,
            price_per_unit=req.pricePerUnit,
            low_stock_threshold=req.lowStockThreshold,
            aliases=req.aliases,
        )
        state = db.get_state(shop_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await sync_hub.broadcast_state(shop_id, state, "inventory_created")
    return {"item": item, "state": state}


@app.patch("/api/inventory/{item_id}/adjust")
async def adjust_inventory(
    item_id: str,
    req: AdjustInventoryRequest,
    session: dict[str, Any] = Depends(get_current_session),
) -> dict[str, Any]:
    shop_id = session["shop"]["id"]
    try:
        state = db.adjust_inventory_stock(shop_id, item_id, req.delta)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    await sync_hub.broadcast_state(shop_id, state, "inventory_adjusted")
    return {"state": state}


@app.get("/api/export/csv")
def export_csv(session: dict[str, Any] = Depends(get_current_session)) -> Response:
    csv_text = db.export_csv(session["shop"]["id"])
    return PlainTextResponse(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="bolkhata-ledger.csv"'},
    )


# Preload built React frontend static assets into RAM with pre-computed gzip + ETag
_candidate_dist = [
    Path.cwd() / "frontend" / "dist",
    Path(__file__).resolve().parent.parent / "frontend" / "dist",
]
_static_dir = next((p for p in _candidate_dist if (p / "index.html").exists()), None)


def _load_static_cache(static_dir: Path) -> dict[str, dict[str, Any]]:
    cache: dict[str, dict[str, Any]] = {}
    for file_path in static_dir.rglob("*"):
        if not file_path.is_file():
            continue
        rel = "/" + file_path.relative_to(static_dir).as_posix()
        raw = file_path.read_bytes()
        gz = gzip.compress(raw, compresslevel=6)
        mime, _ = mimetypes.guess_type(str(file_path))
        if not mime:
            mime = "application/octet-stream"
        if mime.startswith("text/") or mime in ("application/javascript", "application/json"):
            mime = f"{mime}; charset=utf-8"
        etag = f'"{hashlib.sha1(raw).hexdigest()[:16]}"'
        cache[rel] = {
            "raw": raw,
            "gzip": gz,
            "mime": mime,
            "etag": etag,
            "immutable": rel.startswith("/assets/"),
        }
    return cache


if _static_dir is not None:
    _asset_cache = _load_static_cache(_static_dir)
    _index_asset = _asset_cache.get("/index.html")

    def _serve_cached_asset(request: Request, asset: dict[str, Any]) -> Response:
        if request.headers.get("if-none-match") == asset["etag"]:
            return Response(status_code=304)
        headers = {
            "ETag": asset["etag"],
            "Cache-Control": "public, max-age=31536000, immutable" if asset["immutable"] else "no-cache",
        }
        accept_enc = request.headers.get("accept-encoding", "")
        if "gzip" in accept_enc and len(asset["raw"]) > 256:
            headers["Content-Encoding"] = "gzip"
            headers["Vary"] = "Accept-Encoding"
            return Response(content=asset["gzip"], media_type=asset["mime"], headers=headers)
        return Response(content=asset["raw"], media_type=asset["mime"], headers=headers)

    @app.get("/{full_path:path}")
    def serve_spa(request: Request, full_path: str) -> Response:
        if full_path.startswith("api/") or full_path.startswith("ws/"):
            raise HTTPException(status_code=404, detail="Not found")
        key = f"/{full_path}"
        if full_path and key in _asset_cache:
            return _serve_cached_asset(request, _asset_cache[key])
        if _index_asset is not None:
            return _serve_cached_asset(request, _index_asset)
        raise HTTPException(status_code=404, detail="Not found")


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "3000"))
    host = os.environ.get("HOST", "0.0.0.0")
    uvicorn.run("backend.main:app", host=host, port=port, reload=False)
