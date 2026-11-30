from __future__ import annotations

import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
import jwt

from backend.db import LedgerDatabase

SESSION_COOKIE_NAME = "bolkhata_session"
SESSION_TTL_DAYS = 14

_cached_jwt_secrets: dict[str, str] = {}


def hash_password(password: str, rounds: int = 10) -> str:
    salt = bcrypt.gensalt(rounds=rounds)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def get_jwt_secret(db: LedgerDatabase) -> str:
    env_secret = os.environ.get("BOLKHATA_JWT_SECRET", "").strip()
    if env_secret:
        return env_secret
    cache_key = str(db.db_path)
    if cache_key in _cached_jwt_secrets:
        return _cached_jwt_secrets[cache_key]
    secret = db.get_or_create_config("jwt_secret", lambda: secrets.token_hex(32))
    _cached_jwt_secrets[cache_key] = secret
    return secret


def create_session_token(db: LedgerDatabase, user_id: str, shop_id: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "shop_id": shop_id,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(days=SESSION_TTL_DAYS)).timestamp()),
    }
    return jwt.encode(payload, get_jwt_secret(db), algorithm="HS256")


def decode_session_token(db: LedgerDatabase, token: str | None) -> dict[str, Any] | None:
    if not token:
        return None
    try:
        payload = jwt.decode(token, get_jwt_secret(db), algorithms=["HS256"])
        user_id = str(payload.get("sub") or "")
        shop_id = str(payload.get("shop_id") or "")
        if not user_id or not shop_id:
            return None
        return db.get_session_entities(user_id, shop_id)
    except Exception:
        return None
