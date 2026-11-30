from __future__ import annotations

import csv
import io
import json
import os
import re
import sqlite3
import threading
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

IST = timezone(timedelta(hours=5, minutes=30))


def now_ist() -> datetime:
    return datetime.now(IST)


def format_ist_time(dt: datetime | None = None) -> str:
    target = dt or now_ist()
    return target.strftime("%I:%M %p")


def round2(value: float) -> float:
    return round(float(value), 2)


def slugify(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", text.strip().lower()).strip("-")
    return cleaned or uuid.uuid4().hex[:6]


class LedgerDatabase:
    """Thread-safe, multi-tenant SQLite store strictly scoped by shop_id (zero dummy data)."""

    def __init__(self, db_path: str | Path | None = None) -> None:
        resolved = (
            db_path
            or os.environ.get("BOLKHATA_DB_PATH")
            or Path(__file__).resolve().parent / "data" / "bolkhata.db"
        )
        self.db_path = Path(resolved)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL;")
        self._conn.execute("PRAGMA synchronous=NORMAL;")
        self._conn.execute("PRAGMA temp_store=MEMORY;")
        self._conn.execute("PRAGMA cache_size=-32000;")
        self._conn.execute("PRAGMA foreign_keys=ON;")
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        return self._conn

    def _init_schema(self) -> None:
        with self._lock, self._conn:
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS app_config (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    owner_name TEXT NOT NULL,
                    identifier TEXT UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL,
                    is_guest INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS shops (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    shop_name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    default_language TEXT NOT NULL DEFAULT 'en-IN',
                    upi_id TEXT NOT NULL DEFAULT '',
                    supplier_phone TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS customers (
                    id TEXT PRIMARY KEY,
                    shop_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    tag TEXT NOT NULL DEFAULT '',
                    phone TEXT NOT NULL DEFAULT '',
                    balance REAL NOT NULL DEFAULT 0,
                    last_entry_label TEXT NOT NULL,
                    last_entry_at TEXT NOT NULL,
                    FOREIGN KEY(shop_id) REFERENCES shops(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS inventory (
                    id TEXT PRIMARY KEY,
                    shop_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    unit TEXT NOT NULL,
                    stock REAL NOT NULL DEFAULT 0,
                    low_stock_threshold REAL NOT NULL DEFAULT 5,
                    aliases_json TEXT NOT NULL,
                    price_per_unit REAL NOT NULL DEFAULT 0,
                    FOREIGN KEY(shop_id) REFERENCES shops(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS transactions (
                    id TEXT PRIMARY KEY,
                    shop_id TEXT NOT NULL,
                    type TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    customer_id TEXT,
                    customer_name TEXT NOT NULL,
                    items_json TEXT NOT NULL,
                    amount REAL NOT NULL,
                    raw_transcript TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    display_time TEXT NOT NULL,
                    offline_queued INTEGER NOT NULL DEFAULT 0,
                    FOREIGN KEY(shop_id) REFERENCES shops(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS voice_logs (
                    id TEXT PRIMARY KEY,
                    shop_id TEXT NOT NULL,
                    transcript TEXT NOT NULL,
                    language TEXT NOT NULL,
                    confidence REAL NOT NULL,
                    latency_ms REAL NOT NULL,
                    parsed_intent TEXT NOT NULL,
                    raw_entities_json TEXT NOT NULL,
                    status TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(shop_id) REFERENCES shops(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_customers_shop ON customers(shop_id);
                CREATE INDEX IF NOT EXISTS idx_inventory_shop ON inventory(shop_id);
                CREATE INDEX IF NOT EXISTS idx_tx_shop_ts ON transactions(shop_id, timestamp DESC);
                CREATE INDEX IF NOT EXISTS idx_vlogs_shop_ts ON voice_logs(shop_id, created_at DESC);
                """
            )

    def get_or_create_config(self, key: str, generator: Any) -> str:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT value FROM app_config WHERE key = ?", (key,)).fetchone()
            if row:
                return str(row["value"])
            val = str(generator())
            conn.execute("INSERT INTO app_config (key, value) VALUES (?, ?)", (key, val))
            return val

    # ── User & Shop Auth Operations ─────────────────────────────────────────────

    def create_user_and_shop(
        self,
        owner_name: str,
        shop_name: str,
        category: str,
        identifier: str,
        password_hash: str,
        default_language: str = "en-IN",
        is_guest: bool = False,
    ) -> dict[str, Any]:
        clean_id = identifier.strip().lower()
        if not clean_id:
            raise ValueError("Phone or email is required")
        user_id = f"usr-{uuid.uuid4().hex[:12]}"
        shop_id = f"shop-{uuid.uuid4().hex[:12]}"
        created_at = now_ist().isoformat()

        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM users WHERE LOWER(identifier) = ?", (clean_id,)
            ).fetchone()
            if existing:
                raise ValueError("An account with this phone or email already exists")

            conn.execute(
                """
                INSERT INTO users (id, owner_name, identifier, password_hash, is_guest, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (user_id, owner_name.strip(), clean_id, password_hash, 1 if is_guest else 0, created_at),
            )
            conn.execute(
                """
                INSERT INTO shops (id, user_id, shop_name, category, default_language, upi_id, supplier_phone, created_at)
                VALUES (?, ?, ?, ?, ?, '', '', ?)
                """,
                (shop_id, user_id, shop_name.strip(), category.strip(), default_language, created_at),
            )

            user_row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            shop_row = conn.execute("SELECT * FROM shops WHERE id = ?", (shop_id,)).fetchone()
            return {
                "user": self._row_to_user(user_row),
                "shop": self._row_to_shop(shop_row),
            }

    def get_user_by_identifier(self, identifier: str) -> dict[str, Any] | None:
        clean_id = identifier.strip().lower()
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM users WHERE LOWER(identifier) = ?", (clean_id,)
            ).fetchone()
            if not row:
                return None
            shop_row = conn.execute(
                "SELECT * FROM shops WHERE user_id = ? LIMIT 1", (row["id"],)
            ).fetchone()
            if not shop_row:
                return None
            return {
                "user": self._row_to_user(row),
                "password_hash": row["password_hash"],
                "shop": self._row_to_shop(shop_row),
            }

    def get_session_entities(self, user_id: str, shop_id: str) -> dict[str, Any] | None:
        with self._lock, self._connect() as conn:
            u = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            s = conn.execute(
                "SELECT * FROM shops WHERE id = ? AND user_id = ?", (shop_id, user_id)
            ).fetchone()
            if not u or not s:
                return None
            return {"user": self._row_to_user(u), "shop": self._row_to_shop(s)}

    def update_shop_settings(
        self,
        shop_id: str,
        shop_name: str | None = None,
        category: str | None = None,
        upi_id: str | None = None,
        supplier_phone: str | None = None,
        default_language: str | None = None,
    ) -> dict[str, Any]:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM shops WHERE id = ?", (shop_id,)).fetchone()
            if not row:
                raise ValueError("Shop not found")
            conn.execute(
                """
                UPDATE shops
                SET shop_name = ?, category = ?, upi_id = ?, supplier_phone = ?, default_language = ?
                WHERE id = ?
                """,
                (
                    (shop_name if shop_name is not None and shop_name.strip() else row["shop_name"]).strip(),
                    (category if category is not None and category.strip() else row["category"]).strip(),
                    (upi_id if upi_id is not None else row["upi_id"]).strip(),
                    (supplier_phone if supplier_phone is not None else row["supplier_phone"]).strip(),
                    (default_language if default_language is not None else row["default_language"]).strip(),
                    shop_id,
                ),
            )
            updated = conn.execute("SELECT * FROM shops WHERE id = ?", (shop_id,)).fetchone()
            return self._row_to_shop(updated)

    # ── Row Mappers ─────────────────────────────────────────────────────────────

    def _row_to_user(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "ownerName": row["owner_name"],
            "identifier": row["identifier"],
            "isGuest": bool(row["is_guest"]),
            "createdAt": row["created_at"],
        }

    def _row_to_shop(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "userId": row["user_id"],
            "shopName": row["shop_name"],
            "category": row["category"],
            "defaultLanguage": row["default_language"],
            "upiId": row["upi_id"],
            "supplierPhone": row["supplier_phone"],
            "createdAt": row["created_at"],
        }

    def _row_to_customer(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "shopId": row["shop_id"],
            "name": row["name"],
            "tag": row["tag"],
            "phone": row["phone"],
            "balance": round2(row["balance"]),
            "lastEntryLabel": row["last_entry_label"],
            "lastEntryAt": row["last_entry_at"],
        }

    def _row_to_inventory(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "shopId": row["shop_id"],
            "name": row["name"],
            "unit": row["unit"],
            "stock": round2(row["stock"]),
            "lowStockThreshold": round2(row["low_stock_threshold"]),
            "aliases": json.loads(row["aliases_json"]),
            "pricePerUnit": round2(row["price_per_unit"]),
        }

    def _row_to_tx(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "shopId": row["shop_id"],
            "type": row["type"],
            "mode": row["mode"],
            "customerId": row["customer_id"],
            "customerName": row["customer_name"],
            "items": json.loads(row["items_json"]),
            "amount": round2(row["amount"]),
            "rawTranscript": row["raw_transcript"],
            "timestamp": row["timestamp"],
            "displayTime": row["display_time"],
            "offlineQueued": bool(row["offline_queued"]),
        }

    def _row_to_voice_log(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "shopId": row["shop_id"],
            "transcript": row["transcript"],
            "language": row["language"],
            "confidence": round2(row["confidence"]),
            "latencyMs": round2(row["latency_ms"]),
            "parsedIntent": row["parsed_intent"],
            "rawEntities": json.loads(row["raw_entities_json"]),
            "status": row["status"],
            "createdAt": row["created_at"],
        }

    # ── Multi-Tenant Shop State & CRUD ──────────────────────────────────────────

    def get_state(self, shop_id: str) -> dict[str, Any]:
        with self._lock, self._connect() as conn:
            shop_row = conn.execute("SELECT * FROM shops WHERE id = ?", (shop_id,)).fetchone()
            if not shop_row:
                raise ValueError("Shop not found")
            cust_rows = conn.execute(
                "SELECT * FROM customers WHERE shop_id = ? ORDER BY rowid DESC", (shop_id,)
            ).fetchall()
            inv_rows = conn.execute(
                "SELECT * FROM inventory WHERE shop_id = ? ORDER BY rowid DESC", (shop_id,)
            ).fetchall()
            tx_rows = conn.execute(
                "SELECT * FROM transactions WHERE shop_id = ? ORDER BY timestamp DESC, rowid DESC",
                (shop_id,),
            ).fetchall()
            log_rows = conn.execute(
                "SELECT * FROM voice_logs WHERE shop_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 20",
                (shop_id,),
            ).fetchall()

        shop = self._row_to_shop(shop_row)
        customers = [self._row_to_customer(r) for r in cust_rows]
        inventory = [self._row_to_inventory(r) for r in inv_rows]
        transactions = [self._row_to_tx(r) for r in tx_rows]
        voice_logs = [self._row_to_voice_log(r) for r in log_rows]

        today_str = now_ist().date().isoformat()
        cash_today = 0.0
        upi_today = 0.0
        new_udhaar_today = 0.0
        for tx in transactions:
            is_today = str(tx["timestamp"]).startswith(today_str)
            if not is_today:
                continue
            if tx["type"] in ("SALE", "PAYMENT"):
                if tx["mode"] == "CASH":
                    cash_today += tx["amount"]
                elif tx["mode"] == "UPI":
                    upi_today += tx["amount"]
            elif tx["type"] == "CREDIT":
                new_udhaar_today += tx["amount"]

        total_udhaar_due = sum(max(0.0, c["balance"]) for c in customers)
        low_stock_count = sum(1 for i in inventory if i["stock"] < i["lowStockThreshold"])

        return {
            "shopId": shop["id"],
            "shopName": shop["shopName"],
            "category": shop["category"],
            "defaultLanguage": shop["defaultLanguage"],
            "upiId": shop["upiId"],
            "supplierPhone": shop["supplierPhone"],
            "customers": customers,
            "inventory": inventory,
            "transactions": transactions,
            "voiceLogs": voice_logs,
            "kpis": {
                "cashToday": round2(cash_today),
                "upiToday": round2(upi_today),
                "newUdhaarToday": round2(new_udhaar_today),
                "totalUdhaarDue": round2(total_udhaar_due),
                "lowStockCount": low_stock_count,
            },
            "updatedAt": now_ist().isoformat(),
        }

    def create_customer(
        self,
        shop_id: str,
        name: str,
        phone: str = "",
        tag: str = "",
        initial_balance: float = 0.0,
    ) -> dict[str, Any]:
        clean_name = name.strip()
        clean_tag = tag.strip()
        if not clean_name:
            raise ValueError("Customer name is required")
        display_name = f"{clean_name} ({clean_tag})" if clean_tag and f"({clean_tag})" not in clean_name else clean_name

        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM customers WHERE shop_id = ? AND LOWER(name) = LOWER(?)",
                (shop_id, display_name),
            ).fetchone()
            if existing:
                return self._row_to_customer(existing)

            cust_id = f"cust-{slugify(display_name)}-{uuid.uuid4().hex[:5]}"
            ts = now_ist().isoformat()
            conn.execute(
                """
                INSERT INTO customers (id, shop_id, name, tag, phone, balance, last_entry_label, last_entry_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (cust_id, shop_id, display_name, clean_tag, phone.strip(), round2(initial_balance), "Just now", ts),
            )
            row = conn.execute("SELECT * FROM customers WHERE id = ?", (cust_id,)).fetchone()
            return self._row_to_customer(row)

    def create_inventory_item(
        self,
        shop_id: str,
        name: str,
        unit: str = "kg",
        stock: float = 0.0,
        price_per_unit: float = 0.0,
        low_stock_threshold: float = 5.0,
        aliases: list[str] | None = None,
    ) -> dict[str, Any]:
        clean_name = name.strip()
        if not clean_name:
            raise ValueError("Product name is required")
        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM inventory WHERE shop_id = ? AND LOWER(name) = LOWER(?)",
                (shop_id, clean_name),
            ).fetchone()
            if existing:
                return self._row_to_inventory(existing)

            item_id = f"inv-{slugify(clean_name)}-{uuid.uuid4().hex[:5]}"
            merged_aliases = sorted(
                {clean_name.lower(), *(a.strip().lower() for a in (aliases or []) if a.strip())}
            )
            conn.execute(
                """
                INSERT INTO inventory (
                    id, shop_id, name, unit, stock, low_stock_threshold, aliases_json, price_per_unit
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    item_id,
                    shop_id,
                    clean_name,
                    unit.strip() or "unit",
                    round2(max(0.0, stock)),
                    round2(max(0.0, low_stock_threshold)),
                    json.dumps(merged_aliases),
                    round2(max(0.0, price_per_unit)),
                ),
            )
            row = conn.execute("SELECT * FROM inventory WHERE id = ?", (item_id,)).fetchone()
            return self._row_to_inventory(row)

    def adjust_inventory_stock(self, shop_id: str, item_id: str, delta: float) -> dict[str, Any]:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM inventory WHERE id = ? AND shop_id = ?", (item_id, shop_id)
            ).fetchone()
            if not row:
                raise ValueError("Product not found")
            next_stock = max(0.0, round2(row["stock"] + delta))
            conn.execute(
                "UPDATE inventory SET stock = ? WHERE id = ? AND shop_id = ?",
                (next_stock, item_id, shop_id),
            )
        return self.get_state(shop_id)

    def add_stock(self, shop_id: str, items: list[dict[str, Any]]) -> dict[str, Any]:
        if not items:
            raise ValueError("At least one item is required to add stock")
        with self._lock, self._connect() as conn:
            for item in items:
                qty = float(item.get("quantity", 0))
                if qty <= 0:
                    continue
                inv_id = item.get("inventoryId")
                if inv_id:
                    res = conn.execute(
                        "UPDATE inventory SET stock = ROUND(stock + ?, 2) WHERE id = ? AND shop_id = ?",
                        (qty, inv_id, shop_id),
                    )
                    if res.rowcount > 0:
                        continue
                # Create or match by exact name within shop_id
                name = str(item.get("name") or "").strip()
                if not name:
                    continue
                existing = conn.execute(
                    "SELECT * FROM inventory WHERE shop_id = ? AND LOWER(name) = LOWER(?)",
                    (shop_id, name),
                ).fetchone()
                if existing:
                    conn.execute(
                        "UPDATE inventory SET stock = ROUND(stock + ?, 2) WHERE id = ? AND shop_id = ?",
                        (qty, existing["id"], shop_id),
                    )
                    item["inventoryId"] = existing["id"]
                    item["name"] = existing["name"]
                    item["unit"] = existing["unit"]
                else:
                    created = self.create_inventory_item(
                        shop_id=shop_id,
                        name=name,
                        unit=str(item.get("unit") or "unit"),
                        stock=qty,
                    )
                    item["inventoryId"] = created["id"]
                    item["isNew"] = True
        return self.get_state(shop_id)

    def add_transaction(self, shop_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        amount = float(payload.get("amount", 0))
        if amount <= 0:
            raise ValueError("Transaction amount must be greater than zero")

        tx_type = str(payload.get("type", "SALE"))
        mode = str(payload.get("mode", "CASH"))
        customer_id = payload.get("customerId")
        customer_name = str(payload.get("customerName") or "Walk-in Customer")
        items = list(payload.get("items") or [])
        raw_transcript = str(payload.get("rawTranscript") or "")
        tx_id = str(payload.get("id") or f"tx-{int(now_ist().timestamp() * 1000)}-{uuid.uuid4().hex[:5]}")
        ts = str(payload.get("timestamp") or now_ist().isoformat())
        display_time = str(payload.get("displayTime") or format_ist_time())

        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT * FROM transactions WHERE id = ? AND shop_id = ?", (tx_id, shop_id)
            ).fetchone()
            if existing:
                return {"state": self.get_state(shop_id), "transaction": self._row_to_tx(existing)}

            if customer_id:
                cust = conn.execute(
                    "SELECT * FROM customers WHERE id = ? AND shop_id = ?", (customer_id, shop_id)
                ).fetchone()
                if cust:
                    delta = amount if tx_type == "CREDIT" else (-amount if tx_type == "PAYMENT" else 0.0)
                    new_balance = round2(cust["balance"] + delta)
                    conn.execute(
                        """
                        UPDATE customers
                        SET balance = ?, last_entry_label = ?, last_entry_at = ?
                        WHERE id = ? AND shop_id = ?
                        """,
                        (new_balance, "Just now", ts, customer_id, shop_id),
                    )

            if tx_type != "PAYMENT":
                for item in items:
                    inv_id = item.get("inventoryId")
                    qty = float(item.get("quantity", 0))
                    if inv_id and qty > 0:
                        conn.execute(
                            """
                            UPDATE inventory
                            SET stock = MAX(0, ROUND(stock - ?, 2))
                            WHERE id = ? AND shop_id = ?
                            """,
                            (qty, inv_id, shop_id),
                        )

            conn.execute(
                """
                INSERT INTO transactions (
                    id, shop_id, type, mode, customer_id, customer_name, items_json, amount,
                    raw_transcript, timestamp, display_time, offline_queued
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
                """,
                (
                    tx_id,
                    shop_id,
                    tx_type,
                    mode,
                    customer_id,
                    customer_name,
                    json.dumps(items),
                    round2(amount),
                    raw_transcript,
                    ts,
                    display_time,
                ),
            )
            tx_row = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
            tx = self._row_to_tx(tx_row)

        return {"state": self.get_state(shop_id), "transaction": tx}

    def edit_latest_amount(self, shop_id: str, new_amount: float) -> dict[str, Any]:
        if new_amount <= 0:
            raise ValueError("New amount must be greater than zero")

        with self._lock, self._connect() as conn:
            latest = conn.execute(
                "SELECT * FROM transactions WHERE shop_id = ? ORDER BY timestamp DESC, rowid DESC LIMIT 1",
                (shop_id,),
            ).fetchone()
            if not latest:
                raise ValueError("No transaction available to edit")

            old_amount = round2(latest["amount"])
            rounded_new = round2(new_amount)
            delta = round2(rounded_new - old_amount)

            conn.execute(
                "UPDATE transactions SET amount = ? WHERE id = ? AND shop_id = ?",
                (rounded_new, latest["id"], shop_id),
            )
            if latest["customer_id"]:
                if latest["type"] == "CREDIT":
                    conn.execute(
                        "UPDATE customers SET balance = ROUND(balance + ?, 2) WHERE id = ? AND shop_id = ?",
                        (delta, latest["customer_id"], shop_id),
                    )
                elif latest["type"] == "PAYMENT":
                    conn.execute(
                        "UPDATE customers SET balance = ROUND(balance - ?, 2) WHERE id = ? AND shop_id = ?",
                        (delta, latest["customer_id"], shop_id),
                    )

            updated_row = conn.execute("SELECT * FROM transactions WHERE id = ?", (latest["id"],)).fetchone()
            updated = self._row_to_tx(updated_row)

        return {"state": self.get_state(shop_id), "updated": updated, "oldAmount": old_amount}

    def undo_latest(self, shop_id: str) -> dict[str, Any]:
        with self._lock, self._connect() as conn:
            latest = conn.execute(
                "SELECT * FROM transactions WHERE shop_id = ? ORDER BY timestamp DESC, rowid DESC LIMIT 1",
                (shop_id,),
            ).fetchone()
            if not latest:
                raise ValueError("No transaction available to undo")

            reverted = self._row_to_tx(latest)
            if reverted["customerId"]:
                if reverted["type"] == "CREDIT":
                    conn.execute(
                        "UPDATE customers SET balance = ROUND(balance - ?, 2) WHERE id = ? AND shop_id = ?",
                        (reverted["amount"], reverted["customerId"], shop_id),
                    )
                elif reverted["type"] == "PAYMENT":
                    conn.execute(
                        "UPDATE customers SET balance = ROUND(balance + ?, 2) WHERE id = ? AND shop_id = ?",
                        (reverted["amount"], reverted["customerId"], shop_id),
                    )

            if reverted["type"] != "PAYMENT":
                for item in reverted["items"]:
                    inv_id = item.get("inventoryId")
                    qty = float(item.get("quantity", 0))
                    if inv_id and qty > 0:
                        conn.execute(
                            "UPDATE inventory SET stock = ROUND(stock + ?, 2) WHERE id = ? AND shop_id = ?",
                            (qty, inv_id, shop_id),
                        )

            conn.execute("DELETE FROM transactions WHERE id = ? AND shop_id = ?", (reverted["id"], shop_id))

        return {"state": self.get_state(shop_id), "reverted": reverted}

    def log_voice_event(
        self,
        shop_id: str,
        transcript: str,
        language: str,
        confidence: float,
        latency_ms: float,
        parsed_intent: str,
        raw_entities: dict[str, Any],
        status: str,
    ) -> dict[str, Any]:
        log_id = f"vlog-{int(now_ist().timestamp() * 1000)}-{uuid.uuid4().hex[:5]}"
        created_at = now_ist().isoformat()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO voice_logs (
                    id, shop_id, transcript, language, confidence, latency_ms,
                    parsed_intent, raw_entities_json, status, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    log_id,
                    shop_id,
                    transcript,
                    language,
                    round2(confidence),
                    round2(latency_ms),
                    parsed_intent,
                    json.dumps(raw_entities),
                    status,
                    created_at,
                ),
            )
            row = conn.execute("SELECT * FROM voice_logs WHERE id = ?", (log_id,)).fetchone()
            return self._row_to_voice_log(row)

    def export_csv(self, shop_id: str) -> str:
        state = self.get_state(shop_id)
        output = io.StringIO()
        writer = csv.writer(output)

        writer.writerow(["SECTION", "DETAIL", "MODE", "CUSTOMER", "ITEMS", "AMOUNT_INR", "TIME"])
        for tx in state["transactions"]:
            item_text = "; ".join(
                f"{i['quantity']} {i['unit']} {i['name']}" for i in tx["items"]
            ) or "-"
            writer.writerow(
                ["TRANSACTION", tx["type"], tx["mode"], tx["customerName"], item_text, tx["amount"], tx["displayTime"]]
            )

        writer.writerow([])
        writer.writerow(["SECTION", "CUSTOMER", "TAG", "PHONE", "PENDING_BALANCE_INR", "LAST_ENTRY"])
        for cust in state["customers"]:
            writer.writerow(
                ["CUSTOMER", cust["name"], cust["tag"], cust["phone"], cust["balance"], cust["lastEntryLabel"]]
            )

        writer.writerow([])
        writer.writerow(["SECTION", "ITEM", "STOCK", "UNIT", "PRICE_INR", "STATUS"])
        for inv in state["inventory"]:
            status = "LOW_STOCK" if inv["stock"] < inv["lowStockThreshold"] else "OK"
            writer.writerow(["INVENTORY", inv["name"], inv["stock"], inv["unit"], inv["pricePerUnit"], status])

        return output.getvalue()
