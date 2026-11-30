from __future__ import annotations

import io
import math
import os
import struct
import threading
import time
from typing import Any

# Disable experimental hf_xet transport so huggingface-hub uses reliable standard HTTPS
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")

import av
import numpy as np

WHISPER_LANG_MAP = {
    "en-IN": None,  # Allow Whisper multilingual auto-detect for code-mixed Hinglish
    "hi-IN": "hi",
    "kn-IN": "kn",
    "ta-IN": "ta",
}


def decode_audio_to_float32(audio_bytes: bytes, filename: str = "audio.webm") -> np.ndarray:
    """Decode raw PCM16 or encoded audio bytes (WebM/Opus/WAV/OGG/MP4) into 16kHz mono float32."""
    if filename.lower().endswith(".pcm"):
        sample_count = len(audio_bytes) // 2
        if sample_count == 0:
            return np.zeros(0, dtype=np.float32)
        return (
            np.frombuffer(audio_bytes[: sample_count * 2], dtype=np.int16).astype(np.float32)
            / 32768.0
        )

    resampler = av.AudioResampler(format="flt", layout="mono", rate=16000)
    chunks: list[np.ndarray] = []
    with av.open(io.BytesIO(audio_bytes), mode="r") as container:
        for frame in container.decode(audio=0):
            for rframe in resampler.resample(frame):
                chunks.append(rframe.to_ndarray().reshape(-1))
    for rframe in resampler.resample(None):
        chunks.append(rframe.to_ndarray().reshape(-1))

    if not chunks:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(chunks).astype(np.float32)


def build_shop_initial_prompt(
    customers: list[dict[str, Any]],
    inventory: list[dict[str, Any]],
) -> str:
    """Build dynamic shop-vocabulary prompt strictly from the logged-in shop's SQLite rows."""
    customer_names = ", ".join(
        c["name"].replace("(", "").replace(")", "") for c in customers[:30]
    )
    item_terms: list[str] = []
    for item in inventory[:30]:
        item_terms.append(item["name"])
        for alias in item.get("aliases", [])[:3]:
            if alias.lower() not in item["name"].lower():
                item_terms.append(alias)

    items_str = ", ".join(dict.fromkeys(item_terms))
    parts = ["Indian shopkeeper voice ledger in Hinglish, Hindi, Kannada, Tamil, English."]
    if customer_names:
        parts.append(f"Customers: {customer_names}.")
    if items_str:
        parts.append(f"Products: {items_str}.")
    parts.append(
        "Terms: khata, udhaar, rupaye, UPI, cash, kilo, liter, packet, piece, box, strip, "
        "bacha hai, kitna baki hai, stock add karo, naya customer, hisaab, cancel karo."
    )
    return " ".join(parts)


def compute_pcm16_rms_db(pcm_bytes: bytes) -> float:
    """Compute RMS level in dBFS (-60 to 0) for raw 16-bit signed mono PCM."""
    sample_count = len(pcm_bytes) // 2
    if sample_count == 0:
        return -60.0
    samples = struct.unpack(f"<{sample_count}h", pcm_bytes[: sample_count * 2])
    mean_sq = sum(s * s for s in samples) / sample_count
    rms = math.sqrt(mean_sq) / 32768.0
    if rms <= 1e-6:
        return -60.0
    return max(-60.0, min(0.0, 20.0 * math.log10(rms)))


class WhisperASRService:
    """Local CPU int8 faster-whisper ASR service requiring zero external API keys."""

    def __init__(self) -> None:
        self.model_size = os.environ.get("WHISPER_MODEL", "small")
        self.compute_type = os.environ.get("WHISPER_COMPUTE_TYPE", "int8")
        self.device = os.environ.get("WHISPER_DEVICE", "cpu")
        self._model: Any = None
        self._lock = threading.Lock()

    def is_loaded(self) -> bool:
        return self._model is not None

    def load_model(self) -> Any:
        if self._model is not None:
            return self._model
        with self._lock:
            if self._model is None:
                from faster_whisper import WhisperModel

                cpu_threads = os.cpu_count() or 4
                self._model = WhisperModel(
                    self.model_size,
                    device=self.device,
                    compute_type=self.compute_type,
                    cpu_threads=cpu_threads,
                )
        return self._model

    def transcribe_bytes(
        self,
        audio_bytes: bytes,
        customers: list[dict[str, Any]],
        inventory: list[dict[str, Any]],
        filename: str = "audio.webm",
        language_hint: str | None = None,
    ) -> dict[str, Any]:
        if not audio_bytes or len(audio_bytes) < 64:
            return {
                "transcript": "",
                "language": "unknown",
                "language_probability": 0.0,
                "avg_logprob": -2.0,
                "no_speech_prob": 1.0,
                "confidence": 0.0,
                "latency_ms": 0.0,
                "is_noise": True,
                "initial_prompt": "",
            }

        model = self.load_model()
        initial_prompt = build_shop_initial_prompt(customers, inventory)
        whisper_lang = WHISPER_LANG_MAP.get(language_hint or "", None)

        t0 = time.perf_counter()
        try:
            audio_array = decode_audio_to_float32(audio_bytes, filename)
        except Exception:
            return {
                "transcript": "",
                "language": "unknown",
                "language_probability": 0.0,
                "avg_logprob": -2.0,
                "no_speech_prob": 1.0,
                "confidence": 0.0,
                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                "is_noise": True,
                "initial_prompt": initial_prompt,
            }

        if len(audio_array) < 1600:
            return {
                "transcript": "",
                "language": "unknown",
                "language_probability": 0.0,
                "avg_logprob": -2.0,
                "no_speech_prob": 1.0,
                "confidence": 0.0,
                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                "is_noise": True,
                "initial_prompt": initial_prompt,
            }

        # Instant 0.1ms energy pre-gate: reject dead silence before running Whisper encoder
        rms_energy = float(np.sqrt(np.mean(audio_array * audio_array)))
        if rms_energy < 0.003:
            return {
                "transcript": "",
                "language": "unknown",
                "language_probability": 0.0,
                "avg_logprob": -2.0,
                "no_speech_prob": 1.0,
                "confidence": 0.0,
                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                "is_noise": True,
                "initial_prompt": initial_prompt,
            }

        segments_iter, info = model.transcribe(
            audio_array,
            initial_prompt=initial_prompt,
            language=whisper_lang,
            vad_filter=False,
            without_timestamps=True,
            beam_size=1,
            best_of=1,
            max_new_tokens=64,
            condition_on_previous_text=False,
        )
        segments = list(segments_iter)

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        transcript = " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()

        if segments:
            avg_logprob = sum(seg.avg_logprob for seg in segments) / len(segments)
            no_speech_prob = sum(seg.no_speech_prob for seg in segments) / len(segments)
            confidence = max(0.0, min(1.0, math.exp(avg_logprob)))
        else:
            avg_logprob = -2.0
            no_speech_prob = 1.0
            confidence = 0.0

        is_noise = (not transcript) or (no_speech_prob > 0.7) or (avg_logprob < -1.1)

        return {
            "transcript": transcript,
            "language": getattr(info, "language", "unknown") or "unknown",
            "language_probability": round(float(getattr(info, "language_probability", 0.0) or 0.0), 3),
            "avg_logprob": round(float(avg_logprob), 3),
            "no_speech_prob": round(float(no_speech_prob), 3),
            "confidence": round(float(confidence), 3),
            "latency_ms": latency_ms,
            "is_noise": is_noise,
            "initial_prompt": initial_prompt,
        }


asr_service = WhisperASRService()
