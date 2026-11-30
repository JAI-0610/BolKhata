from __future__ import annotations

import os
from unittest.mock import patch

from fastapi.testclient import TestClient

os.environ["WHISPER_SKIP_PRELOAD"] = "1"

import backend.main as main_module
from backend.db import LedgerDatabase


def _make_client(tmp_path):
    test_db = LedgerDatabase(tmp_path / "bolkhata_test.db")
    main_module.db = test_db
    return TestClient(main_module.app), test_db


def test_signup_login_empty_state_and_multi_tenant_isolation(tmp_path):
    client, _db = _make_client(tmp_path)

    # Unauthenticated state returns 401
    assert client.get("/api/state").status_code == 401

    # 1. Sign up Shop A
    signup_a = client.post(
        "/api/auth/signup",
        json={
            "ownerName": "Asha Devi",
            "shopName": "Asha Kirana",
            "category": "Kirana / Grocery",
            "identifier": "9845000001",
            "password": "secret123",
            "defaultLanguage": "en-IN",
        },
    )
    assert signup_a.status_code == 200
    body_a = signup_a.json()
    assert body_a["shop"]["shopName"] == "Asha Kirana"

    # Empty initial state (0 customers, 0 inventory, 0 transactions, ₹0 KPIs)
    state_a = body_a["state"]
    assert state_a["customers"] == []
    assert state_a["inventory"] == []
    assert state_a["transactions"] == []
    assert state_a["kpis"] == {
        "cashToday": 0.0,
        "upiToday": 0.0,
        "newUdhaarToday": 0.0,
        "totalUdhaarDue": 0.0,
        "lowStockCount": 0,
    }

    # Add a product in Shop A
    add_stock = client.post(
        "/api/voice/command",
        json={"transcript": "25 kilo basmati rice stock mein add karo"},
    )
    assert add_stock.status_code == 200
    assert add_stock.json()["state"]["inventory"][0]["name"] == "Basmati Rice"

    # Logout and Sign Up Shop B -> Shop B must see 0 records (multi-tenant isolation)
    client.post("/api/auth/logout")
    signup_b = client.post(
        "/api/auth/signup",
        json={
            "ownerName": "Mohan",
            "shopName": "Mohan Pharmacy",
            "category": "Pharmacy",
            "identifier": "9845000002",
            "password": "secret456",
            "defaultLanguage": "en-IN",
        },
    )
    assert signup_b.status_code == 200
    assert signup_b.json()["state"]["inventory"] == []
    assert signup_b.json()["state"]["customers"] == []

    # Logout and Login back into Shop A -> data persists
    client.post("/api/auth/logout")
    login_a = client.post(
        "/api/auth/login",
        json={"identifier": "9845000001", "password": "secret123"},
    )
    assert login_a.status_code == 200
    assert len(login_a.json()["state"]["inventory"]) == 1
    assert login_a.json()["state"]["inventory"][0]["name"] == "Basmati Rice"


def test_voice_add_stock_check_stock_add_credit_and_undo_e2e(tmp_path):
    client, _db = _make_client(tmp_path)

    # 1. Instant Guest Shop (empty clean start)
    guest = client.post("/api/auth/guest")
    assert guest.status_code == 200
    shop_id = guest.json()["shop"]["id"]
    assert guest.json()["state"]["customers"] == []
    assert guest.json()["state"]["inventory"] == []
    assert guest.json()["state"]["transactions"] == []

    # 2. Voice ADD_STOCK dynamically creates Basmati Rice (25 kg)
    s1 = client.post(
        "/api/voice/command",
        json={"transcript": "25 kilo basmati rice stock mein add karo"},
    ).json()
    assert s1["nlu"]["intent"] == "ADD_STOCK"
    assert s1["state"]["inventory"][0]["name"] == "Basmati Rice"
    assert s1["state"]["inventory"][0]["stock"] == 25.0

    # 3. Voice CHECK_STOCK returns 25 kg
    s2 = client.post(
        "/api/voice/command",
        json={"transcript": "Basmati rice kitna kilo bacha hai?"},
    ).json()
    assert s2["nlu"]["intent"] == "CHECK_STOCK"
    assert "25 kg" in s2["toast_title"]

    # 4. Voice ADD_CREDIT dynamically creates new customer Vikram + updates balance + deducts stock
    s3 = client.post(
        "/api/voice/command",
        json={"transcript": "Vikram ke khate mein 2 kilo basmati rice 180 rupaye likh do"},
    ).json()
    assert s3["nlu"]["intent"] == "ADD_CREDIT"
    assert s3["state"]["customers"][0]["name"] == "Vikram"
    assert s3["state"]["customers"][0]["balance"] == 180.0
    assert s3["state"]["inventory"][0]["stock"] == 23.0
    assert s3["state"]["kpis"]["newUdhaarToday"] == 180.0

    # 5. Voice UNDO reverts SQLite state cleanly (Vikram balance -> 0, Basmati Rice stock -> 25)
    s4 = client.post(
        "/api/voice/command",
        json={"transcript": "Last entry cancel karo"},
    ).json()
    assert s4["nlu"]["intent"] == "UNDO"
    assert s4["state"]["customers"][0]["balance"] == 0.0
    assert s4["state"]["inventory"][0]["stock"] == 25.0
    assert s4["state"]["transactions"] == []

    # 6. Multi-device WS /ws/sync/{shop_id} broadcasts live mutation
    with client.websocket_connect(f"/ws/sync/{shop_id}") as ws:
        initial_sync = ws.receive_json()
        assert initial_sync["type"] == "state_sync"
        assert initial_sync["event"] == "connected"

        # Create a customer via UI endpoint -> triggers sync broadcast
        cust_res = client.post(
            "/api/customers",
            json={"name": "Anitha", "tag": "Market", "phone": "919845099999"},
        )
        assert cust_res.status_code == 201
        sync_msg = ws.receive_json()
        assert sync_msg["type"] == "state_sync"
        assert any(c["name"] == "Anitha (Market)" for c in sync_msg["state"]["customers"])


def test_whisper_transcribe_endpoint_and_noise_guardrail(tmp_path):
    client, _db = _make_client(tmp_path)
    client.post("/api/auth/guest")

    mock_asr = {
        "transcript": "Stock mein 10 packet Maggi add karo",
        "language": "hi",
        "language_probability": 0.91,
        "avg_logprob": -0.25,
        "no_speech_prob": 0.03,
        "confidence": 0.779,
        "latency_ms": 140.0,
        "is_noise": False,
        "initial_prompt": "Indian shopkeeper voice ledger...",
    }
    with patch.object(main_module.asr_service, "transcribe_bytes", return_value=mock_asr):
        res = client.post(
            "/api/voice/transcribe",
            files={"file": ("voice.webm", b"WEBM_FAKE_BYTES" * 10, "audio/webm")},
            data={"language": "en-IN"},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["nlu"]["intent"] == "ADD_STOCK"
        assert body["state"]["inventory"][0]["name"] == "Maggi"
        assert body["state"]["inventory"][0]["stock"] == 10.0

    # Noise guardrail rejects cleanly without DB mutation
    noisy_asr = {
        "transcript": "noise",
        "language": "en",
        "language_probability": 0.3,
        "avg_logprob": -1.5,
        "no_speech_prob": 0.88,
        "confidence": 0.22,
        "latency_ms": 80.0,
        "is_noise": True,
        "initial_prompt": "...",
    }
    with patch.object(main_module.asr_service, "transcribe_bytes", return_value=noisy_asr):
        res_noise = client.post(
            "/api/voice/transcribe",
            files={"file": ("noise.webm", b"NOISE" * 20, "audio/webm")},
            data={"language": "en-IN"},
        )
        assert res_noise.status_code == 200
        assert res_noise.json()["nlu"]["status"] == "NOISE"
        assert len(res_noise.json()["state"]["inventory"]) == 1
