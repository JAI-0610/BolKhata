# BolKhata — Multi-User Real-Time Voice AI Counter Ledger & Inventory

**BolKhata** is a real, multi-tenant, voice-first counter ledger (`Khata`) and live inventory web application for Indian neighborhood kirana, pharmacy, and hardware shopkeepers. Every customer, product, and transaction is created in real time by the signed-in shopkeeper—either by live voice or via the UI—and persisted in SQLite with **zero pre-seeded dummy data** and **zero required secret keys**.

---

## 1. Key Capabilities

- **Real Multi-User Auth & Shop Isolation (`backend/auth.py`, `backend/db.py`):**
  - Sign Up (`Owner Name`, `Shop Name`, `Category`, `Phone/Email`, `Password`, `Default Voice Language`), Sign In, and 1-click **"Start Fresh Shop (Instant Guest Account)"**.
  - Passwords hashed with `bcrypt`; HTTP-only JWT session cookies (`bolkhata_session`) signed with an auto-generated local secret stored in SQLite (zero `.env` required).
  - Every SQLite query (`customers`, `inventory`, `transactions`, `voice_logs`) is strictly scoped to `shop_id`.
- **100% Dynamic Real-Time Voice Creation (`backend/asr.py`, `backend/nlu.py`):**
  - **Local Multilingual ASR (`faster-whisper` `small` `int8` CPU):** Injects the signed-in shop's live `customers` and `inventory` from SQLite into Whisper's `initial_prompt` on every request.
  - **Dynamic Products & Customers:** Speak *"Stock mein 25 kilo basmati rice add karo"* or *"10 packet Maggi stock add karo"* to create brand-new SKUs dynamically; speak *"Vikram ke khate mein 350 rupaye likh do"* to auto-create a new customer and log Udhaar in one step.
  - **Fuzzy & Phonetic NLU (`rapidfuzz`):** Matches live shop inventory and customers even with ASR misspellings, handles duplicate-name disambiguation, and rejects background noise (`no_speech_prob > 0.7` / `avg_logprob < -1.1`).
- **Real-Time Audio UX & Multi-Device Sync:**
  - Live `<canvas>` microphone waveform + dBFS noise-floor meter + VAD indicator + `WS /ws/voice` / `POST /api/voice/transcribe`.
  - Collapsible **Live Voice AI Pipeline** inspector showing transcript, detected language, confidence %, latency (ms), fuzzy match scores, and extracted JSON entities.
  - Real-time **Multi-Device Sync (`WS /ws/sync/{shop_id}`)** so Counter PC and Mobile Phone stay synchronized instantly.
  - Full CRUD modals (`+ Add Customer`, Customer Ledger & Payment Modal, `+ Add Product`, inline `+/-` stock controls, searchable/filterable Transactions Feed, Shop Settings, and CSV export).

---

## 2. One-Command Startup

### Docker (Zero Secret Keys)
```bash
docker compose up --build
```
Open **[http://localhost:3000](http://localhost:3000)**.

### Local Python + Node
```bash
npm install
pip install -r backend/requirements.txt
npm run build
npm test
npm start
```
Open **[http://localhost:3000](http://localhost:3000)**.

---

## 3. Verification

- `npm test` runs both **Vitest** (`tests/`) and **pytest** (`backend/tests/test_nlu.py`, `backend/tests/test_api.py`).
- `npm run build` compiles TypeScript (`tsc -b`) and builds `frontend/dist`.
