from __future__ import annotations

import os
import re
from typing import Any

import httpx
from rapidfuzz import fuzz

NUMBER_WORDS: dict[str, float] = {
    "ek": 1,
    "one": 1,
    "ondu": 1,
    "onnu": 1,
    "do": 2,
    "two": 2,
    "eradu": 2,
    "rendu": 2,
    "teen": 3,
    "three": 3,
    "mooru": 3,
    "moonu": 3,
    "char": 4,
    "chaar": 4,
    "four": 4,
    "naalku": 4,
    "naalu": 4,
    "paanch": 5,
    "panch": 5,
    "five": 5,
    "aidu": 5,
    "anju": 5,
    "chhe": 6,
    "cheh": 6,
    "six": 6,
    "saat": 7,
    "seven": 7,
    "aath": 8,
    "eight": 8,
    "nau": 9,
    "nine": 9,
    "das": 10,
    "ten": 10,
    "pandrah": 15,
    "fifteen": 15,
    "bees": 20,
    "twenty": 20,
    "pachchees": 25,
    "pachis": 25,
    "twentyfive": 25,
    "tees": 30,
    "thirty": 30,
    "chalis": 40,
    "forty": 40,
    "pachas": 50,
    "fifty": 50,
    "sau": 100,
    "hundred": 100,
    "aadha": 0.5,
    "adha": 0.5,
    "half": 0.5,
    "ardha": 0.5,
    "arai": 0.5,
    "paav": 0.25,
    "dedh": 1.5,
    "dhai": 2.5,
}

HINDI_VERB_STEMS_BEFORE_DO = {
    "likh",
    "kar",
    "bhej",
    "de",
    "bata",
    "rakh",
    "daal",
    "dal",
    "chhod",
    "maaf",
    "clear",
    "jama",
    "add",
    "send",
    "hata",
    "cancel",
    "update",
    "change",
}

UNIT_TOKENS = {"kg", "L", "packet", "piece", "box", "strip", "bottle", "bag", "pcs", "sau", "rupaye", "rs", "rupees"}

DEVANAGARI_MAP: list[tuple[str, str]] = [
    (r"०", "0"),
    (r"१", "1"),
    (r"२", "2"),
    (r"३", "3"),
    (r"४", "4"),
    (r"५", "5"),
    (r"६", "6"),
    (r"७", "7"),
    (r"८", "8"),
    (r"९", "9"),
    (r"खाते\s*में", "khate mein"),
    (r"खाता", "khata"),
    (r"उधार", "udhaar"),
    (r"किलो", "kilo"),
    (r"लीटर", "liter"),
    (r"पैकेट", "packet"),
    (r"पीस", "piece"),
    (r"बॉक्स|डिब्बा", "box"),
    (r"स्ट्रिप|पत्ता", "strip"),
    (r"बोतल", "bottle"),
    (r"रुपये|रुपए|रूपये|रुपया", "rupaye"),
    (r"लिख\s*दो", "likh do"),
    (r"लिखो", "likho"),
    (r"यूपीआई", "upi"),
    (r"कैश", "cash"),
    (r"नकद", "nakad"),
    (r"भेजा", "bheja"),
    (r"दिया", "diya"),
    (r"दिए", "diye"),
    (r"बैलेंस", "balance"),
    (r"क्लियर", "clear"),
    (r"करो", "karo"),
    (r"कर\s*दो", "kar do"),
    (r"कितना", "kitna"),
    (r"कितने", "kitne"),
    (r"बचा\s*है", "bacha hai"),
    (r"बचा", "bacha"),
    (r"स्टॉक", "stock"),
    (r"बाकी", "baki"),
    (r"है", "hai"),
    (r"नहीं", "nahi"),
    (r"अमाउंट", "amount"),
    (r"लास्ट", "last"),
    (r"एंट्री", "entry"),
    (r"कैंसिल", "cancel"),
    (r"वापस", "wapas"),
    (r"लो", "lo"),
    (r"आज\s*का", "aaj ka"),
    (r"हिसाब", "hisaab"),
    (r"बताओ", "batao"),
    (r"हां|हाँ", "haan"),
    (r"भेज\s*दो", "bhej do"),
    (r"नया", "naya"),
    (r"कस्टमर", "customer"),
    (r"एक", "ek"),
    (r"दो", "do"),
    (r"तीन", "teen"),
    (r"चार", "char"),
    (r"पांच|पाँच", "paanch"),
    (r"आधा", "aadha"),
    (r"और", "aur"),
    (r"में", "mein"),
    (r"ने", "ne"),
    (r"का", "ka"),
    (r"के", "ke"),
]

UNIT_ALIASES: list[tuple[str, str]] = [
    (r"\b(?:kilograms?|kilogram|kilos?|kgs?)\b", "kg"),
    (r"\b(?:liters?|litres?|ltrs?|ltr)\b", "L"),
    (r"\b(?:packets?|pkts?|packs?|pouch(?:es)?)\b", "packet"),
    (r"\b(?:pieces?|pcs)\b", "piece"),
    (r"\b(?:boxes|box)\b", "box"),
    (r"\b(?:strips?)\b", "strip"),
    (r"\b(?:bottles?)\b", "bottle"),
    (r"\b(?:bags?)\b", "bag"),
]

NOISE_ONLY_WORDS = {
    "uh",
    "um",
    "uhh",
    "umm",
    "hmm",
    "hmmm",
    "erm",
    "ah",
    "oh",
    "hello",
    "hi",
    "hey",
    "test",
    "testing",
    "mic",
    "check",
    "a",
    "the",
    "ok",
    "okay",
    "noise",
}

STOP_WORDS_FOR_ENTITY_FUZZ = {
    "ke",
    "ka",
    "ki",
    "ko",
    "mein",
    "me",
    "ne",
    "se",
    "aur",
    "and",
    "khata",
    "khate",
    "udhaar",
    "udhar",
    "credit",
    "likh",
    "likho",
    "likhdo",
    "do",
    "karo",
    "kardo",
    "bheja",
    "bhejo",
    "diya",
    "diye",
    "paid",
    "gave",
    "upi",
    "cash",
    "nakad",
    "rupaye",
    "rupee",
    "rupees",
    "rs",
    "inr",
    "kilo",
    "kg",
    "liter",
    "litre",
    "packet",
    "piece",
    "box",
    "strip",
    "bottle",
    "bag",
    "pcs",
    "kitna",
    "kitne",
    "bacha",
    "bache",
    "baki",
    "baaki",
    "hai",
    "hain",
    "stock",
    "check",
    "add",
    "naya",
    "new",
    "customer",
    "balance",
    "clear",
    "amount",
    "nahi",
    "last",
    "entry",
    "cancel",
    "wapas",
    "lo",
    "aaj",
    "hisaab",
    "hisab",
    "batao",
    "haan",
    "yes",
    "low",
    "kya",
    "item",
    "items",
    "daal",
    "daldo",
    "bhej",
    "please",
    "the",
    "of",
    "in",
    "to",
    "on",
    "restock",
    "maal",
}


def phonetic_key(token: str) -> str:
    """Normalize Hinglish phonetic spellings (aa->a, th->t, dh->d, sh->s, ee/e->i, oo->u, silent h)."""
    t = token.lower().strip()
    t = re.sub(r"[^a-z0-9]", "", t)
    t = (
        t.replace("aa", "a")
        .replace("ee", "i")
        .replace("oo", "u")
        .replace("kh", "k")
        .replace("gh", "g")
        .replace("th", "t")
        .replace("dh", "d")
        .replace("ph", "f")
        .replace("bh", "b")
        .replace("sh", "s")
        .replace("ch", "c")
    )
    t = re.sub(r"([aeiou])h", r"\1", t)
    t = t.replace("e", "i")
    t = re.sub(r"(.)\1+", r"\1", t)
    return t


def normalize_speech_text(raw: str) -> str:
    text = raw.strip().lower()
    for pattern, repl in DEVANAGARI_MAP:
        text = re.sub(pattern, repl, text)
    text = text.replace("₹", " rs ").replace("/-", " rs ")
    text = re.sub(r"[,?!।|]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def replace_number_words(text: str) -> str:
    tokens = text.split()
    mapped: list[str] = []
    for idx, tok in enumerate(tokens):
        clean = re.sub(r"[^a-z0-9.]", "", tok)
        if clean == "do":
            prev_clean = re.sub(r"[^a-z0-9.]", "", tokens[idx - 1]) if idx > 0 else ""
            next_raw = re.sub(r"[^a-z0-9.]", "", tokens[idx + 1]) if idx + 1 < len(tokens) else ""
            next_unit = normalize_units(next_raw)
            if prev_clean in HINDI_VERB_STEMS_BEFORE_DO and next_unit not in UNIT_TOKENS:
                mapped.append(tok)
                continue
        if clean in NUMBER_WORDS:
            val = NUMBER_WORDS[clean]
            mapped.append(str(int(val)) if val == int(val) else str(val))
        else:
            mapped.append(tok)

    joined = " ".join(mapped)
    joined = re.sub(
        r"\b(\d+)\s+100(?:\s+(\d+))?\b",
        lambda m: str(int(m.group(1)) * 100 + (int(m.group(2)) if m.group(2) else 0)),
        joined,
    )
    return joined


def normalize_units(text: str) -> str:
    out = text
    for pat, unit in UNIT_ALIASES:
        out = re.sub(pat, unit, out, flags=re.IGNORECASE)
    out = re.sub(r"(\b\d+(?:\.\d+)?)\s+l\b", r"\1 L", out, flags=re.IGNORECASE)
    return out


def match_customer(
    normalized_text: str,
    customers: list[dict[str, Any]],
) -> dict[str, Any]:
    fuzzy_matches: list[dict[str, Any]] = []
    if not customers:
        return {"matched": None, "ambiguous": [], "fuzzy_matches": fuzzy_matches}

    # Exact / tag-aware matching against shop's live customers
    exact_matches: list[dict[str, Any]] = []
    for c in customers:
        clean_name = re.sub(r"\s+", " ", re.sub(r"[()]", " ", c["name"].lower())).strip()
        tag = str(c.get("tag") or "").strip().lower()
        if tag and re.search(rf"\b{re.escape(tag)}\b", normalized_text, re.I):
            return {"matched": c, "ambiguous": [], "fuzzy_matches": fuzzy_matches}
        if re.search(rf"\b{re.escape(clean_name)}\b", normalized_text, re.I):
            return {"matched": c, "ambiguous": [], "fuzzy_matches": fuzzy_matches}

        parts = [p for p in clean_name.split() if len(p) >= 2 and p != "ji"]
        if not parts:
            continue
        if re.search(rf"\b{re.escape(parts[0])}\b", normalized_text, re.I):
            exact_matches.append(c)
        elif len(parts) > 1 and len(parts[1]) >= 4 and re.search(rf"\b{re.escape(parts[1])}\b", normalized_text, re.I):
            exact_matches.append(c)

    if len(exact_matches) == 1:
        return {"matched": exact_matches[0], "ambiguous": [], "fuzzy_matches": fuzzy_matches}
    if len(exact_matches) > 1:
        return {"matched": None, "ambiguous": exact_matches, "fuzzy_matches": fuzzy_matches}

    # Fuzzy / phonetic matching against live shop customers
    tokens = [re.sub(r"[^a-z0-9]", "", t) for t in normalized_text.split()]
    candidate_tokens = [
        t for t in tokens if len(t) >= 3 and t not in STOP_WORDS_FOR_ENTITY_FUZZ and not t.isdigit()
    ]

    fuzzy_hits: list[tuple[float, dict[str, Any], str]] = []
    for tok in candidate_tokens:
        p_tok = phonetic_key(tok)
        for c in customers:
            clean_name = re.sub(r"\s+", " ", re.sub(r"[()]", " ", c["name"].lower())).strip()
            parts = [p for p in clean_name.split() if len(p) >= 3 and p != "ji"]
            best_score = 0.0
            for part in parts:
                s1 = fuzz.WRatio(tok, part)
                s2 = fuzz.WRatio(p_tok, phonetic_key(part))
                best_score = max(best_score, s1, s2)
            if best_score >= 78.0:
                fuzzy_hits.append((best_score, c, tok))

    if fuzzy_hits:
        best_score = max(h[0] for h in fuzzy_hits)
        top_customers: list[dict[str, Any]] = []
        seen_ids: set[str] = set()
        for score, cust, tok in sorted(fuzzy_hits, key=lambda x: -x[0]):
            if score >= best_score - 5 and cust["id"] not in seen_ids:
                seen_ids.add(cust["id"])
                top_customers.append(cust)
                fuzzy_matches.append(
                    {"kind": "customer", "query": tok, "matched": cust["name"], "score": round(score, 1)}
                )
        if len(top_customers) == 1:
            return {"matched": top_customers[0], "ambiguous": [], "fuzzy_matches": fuzzy_matches}
        if len(top_customers) > 1:
            return {"matched": None, "ambiguous": top_customers, "fuzzy_matches": fuzzy_matches}

    return {"matched": None, "ambiguous": [], "fuzzy_matches": fuzzy_matches}


def extract_items(
    normalized_text: str,
    inventory: list[dict[str, Any]],
    allow_dynamic_new: bool = False,
) -> dict[str, Any]:
    working = normalize_units(replace_number_words(normalized_text))
    items: list[dict[str, Any]] = []
    fuzzy_matches: list[dict[str, Any]] = []

    alias_entries: list[tuple[str, dict[str, Any]]] = []
    for inv in inventory:
        for alias in inv.get("aliases", []):
            alias_entries.append((alias.lower(), inv))
        alias_entries.append((inv["name"].lower(), inv))
    alias_entries.sort(key=lambda x: len(x[0]), reverse=True)

    seen_ids: set[str] = set()
    unit_group = r"(kg|L|packet|piece|box|strip|bottle|bag)"

    for alias, inv in alias_entries:
        if inv["id"] in seen_ids:
            continue
        esc = re.escape(alias)

        m1 = re.search(rf"\b(\d+(?:\.\d+)?)\s*{unit_group}?\s*(?:of\s+)?{esc}\b", working, re.I)
        if m1:
            qty = float(m1.group(1))
            unit = m1.group(2) or inv["unit"]
            if 0 < qty <= 5000:
                items.append({"inventoryId": inv["id"], "name": inv["name"], "quantity": qty, "unit": unit})
                seen_ids.add(inv["id"])
                working = re.sub(r"\s+", " ", working.replace(m1.group(0), " ", 1)).strip()
                continue

        m2 = re.search(rf"\b{esc}\s+(\d+(?:\.\d+)?)\s*{unit_group}?\b", working, re.I)
        if m2:
            qty = float(m2.group(1))
            unit = m2.group(2) or inv["unit"]
            if 0 < qty <= 5000:
                items.append({"inventoryId": inv["id"], "name": inv["name"], "quantity": qty, "unit": unit})
                seen_ids.add(inv["id"])
                working = re.sub(r"\s+", " ", working.replace(m2.group(0), " ", 1)).strip()
                continue

        if re.search(rf"\b{esc}\b", working, re.I):
            items.append({"inventoryId": inv["id"], "name": inv["name"], "quantity": 1, "unit": inv["unit"]})
            seen_ids.add(inv["id"])
            working = re.sub(rf"\b{esc}\b", " ", working, count=1, flags=re.I)
            working = re.sub(r"\s+", " ", working).strip()

    # Fuzzy + phonetic fallback against existing shop inventory
    if not items and inventory:
        tokens = [re.sub(r"[^a-z0-9]", "", t) for t in working.split()]
        content_tokens = [
            t for t in tokens if len(t) >= 3 and t not in STOP_WORDS_FOR_ENTITY_FUZZ and not t.isdigit()
        ]
        best_hit: tuple[float, dict[str, Any], str] | None = None
        for tok in content_tokens:
            p_tok = phonetic_key(tok)
            for alias, inv in alias_entries:
                if len(alias) < 3:
                    continue
                for alias_word in alias.split():
                    if len(alias_word) < 3:
                        continue
                    p_alias = phonetic_key(alias_word)
                    score = max(
                        fuzz.WRatio(tok, alias_word),
                        fuzz.WRatio(p_tok, p_alias),
                        82.0 if (len(p_alias) >= 3 and len(p_tok) >= 5 and p_alias in p_tok) else 0.0,
                    )
                    if score >= 80.0 and (best_hit is None or score > best_hit[0]):
                        best_hit = (score, inv, tok)

        if best_hit is not None:
            score, inv, tok = best_hit
            qty_match = re.search(
                rf"\b(\d+(?:\.\d+)?)\s*{unit_group}?\s*{re.escape(tok)}\b",
                working,
                re.I,
            )
            qty = float(qty_match.group(1)) if qty_match else 1.0
            unit = (qty_match.group(2) if qty_match and qty_match.group(2) else inv["unit"])
            items.append({"inventoryId": inv["id"], "name": inv["name"], "quantity": qty, "unit": unit})
            fuzzy_matches.append({"kind": "item", "query": tok, "matched": inv["name"], "score": round(score, 1)})
            target_span = qty_match.group(0) if qty_match else tok
            working = re.sub(rf"\b{re.escape(target_span)}\b", " ", working, count=1, flags=re.I)
            working = re.sub(r"\s+", " ", working).strip()

    # Dynamic brand-new product parsing (when adding stock or mentioning <qty> <unit> <new product name>)
    if allow_dynamic_new:
        dyn_pattern = re.compile(
            rf"\b(\d+(?:\.\d+)?)\s*{unit_group}\s+(?:of\s+)?([a-z][a-z0-9\s]{{1,35}}?)(?=\s+(?:aur|and|stock|mein|add|karo|daal|likh|cash|upi|rs|rupaye|rupees|ke|ka|\d)|$)",
            re.I,
        )
        for m in list(dyn_pattern.finditer(working)):
            qty = float(m.group(1))
            unit = m.group(2)
            raw_prod = m.group(3).strip()
            prod_words = [w for w in raw_prod.split() if w.lower() not in STOP_WORDS_FOR_ENTITY_FUZZ]
            if not prod_words or qty <= 0:
                continue
            prod_name = " ".join(w.capitalize() for w in prod_words)
            # Avoid duplicating an already-matched item
            if any(i["name"].lower() == prod_name.lower() for i in items):
                continue
            items.append({"name": prod_name, "quantity": qty, "unit": unit, "isNew": True})
            working = re.sub(r"\s+", " ", working.replace(m.group(0), " ", 1)).strip()

    return {"items": items, "remaining_text": working, "fuzzy_matches": fuzzy_matches}


def extract_rupee_amount(remaining_text: str) -> float | None:
    with_nums = replace_number_words(remaining_text)
    m_suf = re.search(r"\b(\d+(?:\.\d+)?)\s*(?:rupaye|rupee|rupees|rs\.?|inr)\b", with_nums, re.I)
    if m_suf:
        val = float(m_suf.group(1))
        return val if val > 0 else None

    m_pre = re.search(r"\b(?:rupaye|rupee|rupees|rs\.?|inr)\s*(\d+(?:\.\d+)?)\b", with_nums, re.I)
    if m_pre:
        val = float(m_pre.group(1))
        return val if val > 0 else None

    without_ordinals = re.sub(r"\b\d+(?:st|nd|rd|th)\b", " ", with_nums, flags=re.I)
    nums = [float(x) for x in re.findall(r"\b(\d+(?:\.\d+)?)\b", without_ordinals)]
    if not nums:
        return None
    candidate = nums[-1]
    return candidate if candidate > 0 else None


def extract_edit_amount(normalized_text: str) -> float | None:
    with_nums = replace_number_words(normalized_text)
    m_corr = re.search(
        r"\b\d+(?:\.\d+)?\s*(?:nahi|nahin|not|badle|instead)\s*(?:to|it|make|amount)?\s*(\d+(?:\.\d+)?)\b",
        with_nums,
        re.I,
    )
    if m_corr:
        val = float(m_corr.group(1))
        return val if val > 0 else None
    m_to = re.search(r"\b(?:to|karo|hai|it|amount)\s+(\d+(?:\.\d+)?)\b", with_nums, re.I)
    if m_to:
        val = float(m_to.group(1))
        return val if val > 0 else None
    return extract_rupee_amount(with_nums)


def extract_new_customer_name(normalized_text: str) -> str | None:
    m = re.search(
        r"\b(?:naya|new)\s+customer\s+([a-z][a-z\s]{1,28}?)(?:\s+(?:add|ko|ke|ka|ne|\d)|$)",
        normalized_text,
        re.I,
    )
    if m:
        words = [w for w in m.group(1).split() if w not in STOP_WORDS_FOR_ENTITY_FUZZ]
        if words:
            return " ".join(w.capitalize() for w in words)

    # Pattern: "<Name> ke khate mein ..." or "<Name> ne <amount> ..."
    m_khata = re.search(
        r"^([a-z][a-z\s]{1,25}?)\s+(?:ke|ka|ko|ne)\s+(?:khate|khata|udhaar|udhar|\d)",
        normalized_text,
        re.I,
    )
    if m_khata:
        words = [w for w in m_khata.group(1).split() if w not in STOP_WORDS_FOR_ENTITY_FUZZ]
        if words:
            return " ".join(w.capitalize() for w in words)
    return None


def _has_any_kw(text: str, keywords: list[str]) -> bool:
    return any(re.search(rf"\b{re.escape(kw)}\b", text, re.I) for kw in keywords)


def _format_candidates_speech(candidates: list[dict[str, Any]]) -> str:
    return " ya ".join(
        re.sub(r"\s+", " ", re.sub(r"[()]", "", c["name"])).strip() for c in candidates
    )


def _resolve_candidate_from_text(
    normalized_text: str,
    candidates: list[dict[str, Any]],
    all_customers: list[dict[str, Any]],
) -> dict[str, Any] | None:
    res = match_customer(normalized_text, candidates)
    if res["matched"]:
        return res["matched"]
    if re.search(r"\b(?:first|pehle|pehla|1st|one|ek)\b", normalized_text, re.I) and candidates:
        return candidates[0]
    if re.search(r"\b(?:second|doosra|dusra|2nd|two|do)\b", normalized_text, re.I) and len(candidates) > 1:
        return candidates[1]
    return match_customer(normalized_text, all_customers)["matched"]


def _optional_llm_refine(
    raw_transcript: str,
    customers: list[dict[str, Any]],
    inventory: list[dict[str, Any]],
) -> str | None:
    """Optional zero-key-safe Gemini sentence normalizer if GEMINI_API_KEY is present."""
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not gemini_key:
        return None
    try:
        cust_str = ", ".join(c["name"] for c in customers)
        inv_str = ", ".join(i["name"] for i in inventory)
        prompt = (
            "Rewrite this noisy Indian shopkeeper voice command into clean Hinglish with exact customer/item spelling. "
            f"Customers: {cust_str}. Items: {inv_str}. Input: {raw_transcript!r}. Return only the cleaned sentence."
        )
        resp = httpx.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={gemini_key}",
            json={"contents": [{"parts": [{"text": prompt}]}]},
            timeout=2.5,
        )
        if resp.status_code == 200:
            data = resp.json()
            text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
            return text or None
    except Exception:
        return None
    return None


def parse_command(
    raw_transcript: str,
    customers: list[dict[str, Any]],
    inventory: list[dict[str, Any]],
    pending_action: dict[str, Any] | None = None,
    awaiting_restock_approval: bool = False,
) -> dict[str, Any]:
    trimmed = raw_transcript.strip()
    if not trimmed:
        return {
            "status": "NOISE",
            "items": [],
            "amount": None,
            "fuzzy_matches": [],
            "spokenPrompt": "Shoor zyada hai, phir se boliye.",
            "rawTranscript": raw_transcript,
        }

    normalized = normalize_speech_text(trimmed)
    if not normalized:
        return {
            "status": "NOISE",
            "items": [],
            "amount": None,
            "fuzzy_matches": [],
            "spokenPrompt": "Shoor zyada hai, phir se boliye.",
            "rawTranscript": raw_transcript,
        }

    # 1. Restock approval while Aaj Ka Hisaab modal is open
    if awaiting_restock_approval and _has_any_kw(
        normalized,
        ["haan", "han", "yes", "bhej", "bhejo", "send", "draft", "kar do", "karo", "ok", "okay"],
    ):
        return {
            "status": "OK",
            "intent": "APPROVE_RESTOCK",
            "items": [],
            "amount": None,
            "fuzzy_matches": [],
            "rawTranscript": raw_transcript,
        }

    # 2. Undo check
    is_edit_intent = bool(
        re.search(r"\b(?:amount|edit|change|update|make it)\b", normalized, re.I)
        or re.search(r"\b\d+\s*(?:nahi|nahin|not)\s*\d+", replace_number_words(normalized), re.I)
    )
    if not is_edit_intent and re.search(
        r"\b(?:undo|wapas|vapas|revert|last entry cancel|cancel last|entry cancel|hatao|galti se)\b",
        normalized,
        re.I,
    ):
        return {
            "status": "OK",
            "intent": "UNDO",
            "items": [],
            "amount": None,
            "fuzzy_matches": [],
            "rawTranscript": raw_transcript,
        }

    # 3. Pending action completion (customer disambiguation, missing amount, missing customer)
    if pending_action:
        p_intent = pending_action.get("intent")
        if not pending_action.get("customerId") and p_intent != "CASH_SALE":
            q = pending_action.get("customerQuery")
            pool = [c for c in customers if q and q.lower() in c["name"].lower()] if q else customers
            resolved = _resolve_candidate_from_text(normalized, pool or customers, customers)
            if resolved:
                extra_amt = pending_action.get("amount") or extract_rupee_amount(normalized)
                if p_intent == "CHECK_BALANCE":
                    return {
                        "status": "OK",
                        "intent": "CHECK_BALANCE",
                        "customer": resolved,
                        "items": [],
                        "amount": None,
                        "fuzzy_matches": [],
                        "rawTranscript": raw_transcript,
                    }
                if extra_amt is None:
                    return {
                        "status": "MISSING_AMOUNT",
                        "intent": p_intent,
                        "mode": pending_action.get("mode"),
                        "customer": resolved,
                        "items": pending_action.get("items", []),
                        "amount": None,
                        "fuzzy_matches": [],
                        "spokenPrompt": f"{resolved['name']} ke liye kitne rupaye likhne hain?",
                        "pendingAction": {
                            **pending_action,
                            "customerId": resolved["id"],
                            "customerName": resolved["name"],
                        },
                        "rawTranscript": raw_transcript,
                    }
                return {
                    "status": "OK",
                    "intent": p_intent,
                    "mode": pending_action.get("mode"),
                    "customer": resolved,
                    "items": pending_action.get("items", []),
                    "amount": extra_amt,
                    "fuzzy_matches": [],
                    "rawTranscript": raw_transcript,
                }

        if pending_action.get("amount") is None and p_intent not in ("CHECK_BALANCE", "CHECK_STOCK"):
            amt = extract_rupee_amount(normalized)
            if amt is not None:
                cust = next((c for c in customers if c["id"] == pending_action.get("customerId")), None)
                return {
                    "status": "OK",
                    "intent": p_intent,
                    "mode": pending_action.get("mode"),
                    "customer": cust,
                    "newCustomerName": pending_action.get("newCustomerName"),
                    "autoCreateCustomer": bool(pending_action.get("newCustomerName") and not cust),
                    "items": pending_action.get("items", []),
                    "amount": amt,
                    "fuzzy_matches": [],
                    "rawTranscript": raw_transcript,
                }

    # 4. Pure filler / noise check
    words = normalized.split()
    if all(w in NOISE_ONLY_WORDS for w in words):
        return {
            "status": "NOISE",
            "items": [],
            "amount": None,
            "fuzzy_matches": [],
            "spokenPrompt": "Shoor zyada hai, phir se boliye.",
            "rawTranscript": raw_transcript,
        }

    # 5. CLOSING_SUMMARY
    if re.search(
        r"\b(?:aaj ka hisaab|aaj ka hisab|hisaab batao|hisab batao|closing summary|today summary|today's summary|todays summary|din ka hisaab|aaj ka total)\b",
        normalized,
        re.I,
    ):
        return {
            "status": "OK",
            "intent": "CLOSING_SUMMARY",
            "items": [],
            "amount": None,
            "fuzzy_matches": [],
            "rawTranscript": raw_transcript,
        }

    # 6. EDIT_AMOUNT
    if is_edit_intent:
        new_amt = extract_edit_amount(normalized)
        if new_amt is not None:
            return {
                "status": "OK",
                "intent": "EDIT_AMOUNT",
                "items": [],
                "amount": new_amt,
                "fuzzy_matches": [],
                "rawTranscript": raw_transcript,
            }
        return {
            "status": "NOISE",
            "items": [],
            "amount": None,
            "fuzzy_matches": [],
            "spokenPrompt": "Naya amount samajh nahi aaya, phir se boliye.",
            "rawTranscript": raw_transcript,
        }

    # Detect stock/customer intents before entity extraction so allow_dynamic_new activates properly
    has_add_stock_cue = bool(
        re.search(r"\b(?:stock mein|stock add|add stock|restock|maal aaya|stock badhao|stock daal)\b", normalized, re.I)
        or (_has_any_kw(normalized, ["stock"]) and _has_any_kw(normalized, ["add", "daal", "badhao", "aaya", "plus"]))
    )
    has_check_stock_cue = bool(
        re.search(r"\b(?:bacha hai|bache hain|stock check|check stock|low stock|kitna stock|stock kitna)\b", normalized, re.I)
        or re.search(r"\b(?:kitna|kitne)\s+(?:kg|kilo|liter|litre|packet|piece|box|strip)?\s*bacha\b", normalized, re.I)
    )
    has_new_customer_cue = bool(re.search(r"\b(?:naya|new)\s+customer\b", normalized, re.I))

    cust_match = match_customer(normalized, customers)
    item_extract = extract_items(normalized, inventory, allow_dynamic_new=has_add_stock_cue)
    items = item_extract["items"]
    remaining_text = item_extract["remaining_text"]
    fuzzy_matches = [*cust_match["fuzzy_matches"], *item_extract["fuzzy_matches"]]
    amount = extract_rupee_amount(remaining_text)

    # 7. ADD_CUSTOMER ("Naya customer Suresh add karo [150 rupaye udhaar]")
    if has_new_customer_cue:
        new_name = extract_new_customer_name(normalized)
        if not new_name:
            return {
                "status": "MISSING_CUSTOMER",
                "intent": "ADD_CUSTOMER",
                "items": items,
                "amount": amount,
                "fuzzy_matches": fuzzy_matches,
                "spokenPrompt": "Naye customer ka naam kya likhna hai?",
                "rawTranscript": raw_transcript,
            }
        return {
            "status": "OK",
            "intent": "ADD_CUSTOMER",
            "newCustomerName": new_name,
            "mode": "UDHAAR",
            "items": items,
            "amount": amount,
            "fuzzy_matches": fuzzy_matches,
            "rawTranscript": raw_transcript,
        }

    # 8. ADD_STOCK (creates brand-new product dynamically or increments existing SKU)
    if has_add_stock_cue:
        if not items:
            return {
                "status": "NOISE",
                "items": [],
                "amount": None,
                "fuzzy_matches": fuzzy_matches,
                "spokenPrompt": "Kaunsa product aur kitna stock add karna hai?",
                "rawTranscript": raw_transcript,
            }
        return {
            "status": "OK",
            "intent": "ADD_STOCK",
            "items": items,
            "amount": None,
            "fuzzy_matches": fuzzy_matches,
            "rawTranscript": raw_transcript,
        }

    # 9. CHECK_STOCK (live SQLite inventory query)
    if has_check_stock_cue:
        check_low = bool(re.search(r"\b(?:low stock|kya kya|kam hai|khatam)\b", normalized, re.I))
        return {
            "status": "OK",
            "intent": "CHECK_STOCK",
            "items": items,
            "checkAllLow": check_low or (not items),
            "amount": None,
            "fuzzy_matches": fuzzy_matches,
            "rawTranscript": raw_transcript,
        }

    has_payment_verb = _has_any_kw(
        normalized,
        ["bheja", "bheji", "diya", "diye", "paid", "gave", "received", "clear", "settle", "settled", "jama", "vasool"],
    )
    has_balance_cue = _has_any_kw(
        normalized, ["baki", "baaki", "bakaya", "balance", "due", "owe", "owes", "pending", "hisaab", "hisab"]
    )
    has_credit_cue = _has_any_kw(
        normalized, ["khate", "khata", "udhaar", "udhar", "credit", "likh", "likho", "likhna"]
    )
    has_cash_cue = _has_any_kw(normalized, ["cash", "nakad", "walk-in", "walkin"])
    has_upi_cue = _has_any_kw(normalized, ["upi", "gpay", "phonepe", "paytm", "online"])

    # 10. CHECK_BALANCE
    if has_balance_cue and not has_payment_verb and not has_credit_cue and not items:
        if len(cust_match["ambiguous"]) > 1:
            names = _format_candidates_speech(cust_match["ambiguous"])
            first_word = cust_match["ambiguous"][0]["name"].split()[0].lower()
            return {
                "status": "DISAMBIGUATE_CUSTOMER",
                "intent": "CHECK_BALANCE",
                "candidates": cust_match["ambiguous"],
                "items": [],
                "amount": None,
                "fuzzy_matches": fuzzy_matches,
                "spokenPrompt": f"Do customers mile: {names}?",
                "pendingAction": {
                    "intent": "CHECK_BALANCE",
                    "customerQuery": first_word,
                    "items": [],
                    "amount": None,
                    "rawTranscript": raw_transcript,
                },
                "rawTranscript": raw_transcript,
            }
        if cust_match["matched"]:
            return {
                "status": "OK",
                "intent": "CHECK_BALANCE",
                "customer": cust_match["matched"],
                "items": [],
                "amount": None,
                "fuzzy_matches": fuzzy_matches,
                "rawTranscript": raw_transcript,
            }
        return {
            "status": "MISSING_CUSTOMER",
            "intent": "CHECK_BALANCE",
            "items": [],
            "amount": None,
            "fuzzy_matches": fuzzy_matches,
            "spokenPrompt": "Kis customer ka balance check karna hai?",
            "pendingAction": {
                "intent": "CHECK_BALANCE",
                "items": [],
                "amount": None,
                "rawTranscript": raw_transcript,
            },
            "rawTranscript": raw_transcript,
        }

    # 11. RECORD_PAYMENT
    if has_payment_verb or (
        not has_credit_cue
        and not items
        and (cust_match["matched"] or cust_match["ambiguous"])
        and has_upi_cue
    ):
        mode = "CASH" if (has_cash_cue and not has_upi_cue) else "UPI"
        if len(cust_match["ambiguous"]) > 1:
            names = _format_candidates_speech(cust_match["ambiguous"])
            first_word = cust_match["ambiguous"][0]["name"].split()[0].lower()
            return {
                "status": "DISAMBIGUATE_CUSTOMER",
                "intent": "RECORD_PAYMENT",
                "mode": mode,
                "candidates": cust_match["ambiguous"],
                "items": [],
                "amount": amount,
                "fuzzy_matches": fuzzy_matches,
                "spokenPrompt": f"Do customers mile: {names}?",
                "pendingAction": {
                    "intent": "RECORD_PAYMENT",
                    "mode": mode,
                    "customerQuery": first_word,
                    "items": [],
                    "amount": amount,
                    "rawTranscript": raw_transcript,
                },
                "rawTranscript": raw_transcript,
            }
        if not cust_match["matched"]:
            return {
                "status": "MISSING_CUSTOMER",
                "intent": "RECORD_PAYMENT",
                "mode": mode,
                "items": [],
                "amount": amount,
                "fuzzy_matches": fuzzy_matches,
                "spokenPrompt": "Kis customer ne payment bheja hai?",
                "pendingAction": {
                    "intent": "RECORD_PAYMENT",
                    "mode": mode,
                    "items": [],
                    "amount": amount,
                    "rawTranscript": raw_transcript,
                },
                "rawTranscript": raw_transcript,
            }
        if amount is None:
            return {
                "status": "MISSING_AMOUNT",
                "intent": "RECORD_PAYMENT",
                "mode": mode,
                "customer": cust_match["matched"],
                "items": [],
                "amount": None,
                "fuzzy_matches": fuzzy_matches,
                "spokenPrompt": f"{cust_match['matched']['name']} ne kitne rupaye bheje?",
                "pendingAction": {
                    "intent": "RECORD_PAYMENT",
                    "mode": mode,
                    "customerId": cust_match["matched"]["id"],
                    "customerName": cust_match["matched"]["name"],
                    "items": [],
                    "amount": None,
                    "rawTranscript": raw_transcript,
                },
                "rawTranscript": raw_transcript,
            }
        return {
            "status": "OK",
            "intent": "RECORD_PAYMENT",
            "mode": mode,
            "customer": cust_match["matched"],
            "items": [],
            "amount": amount,
            "fuzzy_matches": fuzzy_matches,
            "rawTranscript": raw_transcript,
        }

    # 12. CASH_SALE / UPI_SALE (walk-in or named counter sale)
    if (has_cash_cue or has_upi_cue) and not has_credit_cue:
        mode = "UPI" if (has_upi_cue and not has_cash_cue) else "CASH"
        if amount is None:
            if not items:
                return {
                    "status": "NOISE",
                    "items": [],
                    "amount": None,
                    "fuzzy_matches": fuzzy_matches,
                    "spokenPrompt": "Shoor zyada hai, phir se boliye.",
                    "rawTranscript": raw_transcript,
                }
            return {
                "status": "MISSING_AMOUNT",
                "intent": "CASH_SALE",
                "mode": mode,
                "customer": cust_match["matched"],
                "items": items,
                "amount": None,
                "fuzzy_matches": fuzzy_matches,
                "spokenPrompt": "Kitne rupaye ka bill hai?",
                "pendingAction": {
                    "intent": "CASH_SALE",
                    "mode": mode,
                    "customerId": cust_match["matched"]["id"] if cust_match["matched"] else None,
                    "customerName": cust_match["matched"]["name"] if cust_match["matched"] else "Walk-in Customer",
                    "items": items,
                    "amount": None,
                    "rawTranscript": raw_transcript,
                },
                "rawTranscript": raw_transcript,
            }
        return {
            "status": "OK",
            "intent": "CASH_SALE",
            "mode": mode,
            "customer": cust_match["matched"],
            "items": items,
            "amount": amount,
            "fuzzy_matches": fuzzy_matches,
            "rawTranscript": raw_transcript,
        }

    # 13. ADD_CREDIT (auto-creates new customer in SQLite if name isn't in DB yet!)
    looks_like_credit = bool(
        has_credit_cue
        or cust_match["matched"] is not None
        or len(cust_match["ambiguous"]) > 0
        or (items and amount is not None)
    )
    if looks_like_credit:
        if len(cust_match["ambiguous"]) > 1:
            names = _format_candidates_speech(cust_match["ambiguous"])
            first_word = cust_match["ambiguous"][0]["name"].split()[0].lower()
            return {
                "status": "DISAMBIGUATE_CUSTOMER",
                "intent": "ADD_CREDIT",
                "mode": "UDHAAR",
                "candidates": cust_match["ambiguous"],
                "items": items,
                "amount": amount,
                "fuzzy_matches": fuzzy_matches,
                "spokenPrompt": f"Do customers mile: {names}?",
                "pendingAction": {
                    "intent": "ADD_CREDIT",
                    "mode": "UDHAAR",
                    "customerQuery": first_word,
                    "items": items,
                    "amount": amount,
                    "rawTranscript": raw_transcript,
                },
                "rawTranscript": raw_transcript,
            }

        if not cust_match["matched"]:
            unknown_name = extract_new_customer_name(normalized)
            if unknown_name and amount is not None:
                return {
                    "status": "OK",
                    "intent": "ADD_CREDIT",
                    "mode": "UDHAAR",
                    "newCustomerName": unknown_name,
                    "autoCreateCustomer": True,
                    "items": items,
                    "amount": amount,
                    "fuzzy_matches": fuzzy_matches,
                    "rawTranscript": raw_transcript,
                }
            if unknown_name and amount is None:
                return {
                    "status": "MISSING_AMOUNT",
                    "intent": "ADD_CREDIT",
                    "mode": "UDHAAR",
                    "newCustomerName": unknown_name,
                    "items": items,
                    "amount": None,
                    "fuzzy_matches": fuzzy_matches,
                    "spokenPrompt": f"{unknown_name} ke khate mein kitne rupaye likhne hain?",
                    "pendingAction": {
                        "intent": "ADD_CREDIT",
                        "mode": "UDHAAR",
                        "newCustomerName": unknown_name,
                        "items": items,
                        "amount": None,
                        "rawTranscript": raw_transcript,
                    },
                    "rawTranscript": raw_transcript,
                }
            return {
                "status": "MISSING_CUSTOMER",
                "intent": "ADD_CREDIT",
                "mode": "UDHAAR",
                "items": items,
                "amount": amount,
                "fuzzy_matches": fuzzy_matches,
                "spokenPrompt": "Kis customer ke khate mein likhna hai?",
                "pendingAction": {
                    "intent": "ADD_CREDIT",
                    "mode": "UDHAAR",
                    "items": items,
                    "amount": amount,
                    "rawTranscript": raw_transcript,
                },
                "rawTranscript": raw_transcript,
            }

        if amount is None:
            return {
                "status": "MISSING_AMOUNT",
                "intent": "ADD_CREDIT",
                "mode": "UDHAAR",
                "customer": cust_match["matched"],
                "items": items,
                "amount": None,
                "fuzzy_matches": fuzzy_matches,
                "spokenPrompt": f"{cust_match['matched']['name']} ke khate mein kitne rupaye likhne hain?",
                "pendingAction": {
                    "intent": "ADD_CREDIT",
                    "mode": "UDHAAR",
                    "customerId": cust_match["matched"]["id"],
                    "customerName": cust_match["matched"]["name"],
                    "items": items,
                    "amount": None,
                    "rawTranscript": raw_transcript,
                },
                "rawTranscript": raw_transcript,
            }

        return {
            "status": "OK",
            "intent": "ADD_CREDIT",
            "mode": "UDHAAR",
            "customer": cust_match["matched"],
            "items": items,
            "amount": amount,
            "fuzzy_matches": fuzzy_matches,
            "rawTranscript": raw_transcript,
        }

    # Optional zero-key-safe LLM boost if GEMINI_API_KEY is present
    llm_refined = _optional_llm_refine(raw_transcript, customers, inventory)
    if llm_refined and llm_refined.lower() != raw_transcript.lower():
        return parse_command(llm_refined, customers, inventory, pending_action, awaiting_restock_approval)

    return {
        "status": "NOISE",
        "items": [],
        "amount": None,
        "fuzzy_matches": fuzzy_matches,
        "spokenPrompt": "Shoor zyada hai, phir se boliye.",
        "rawTranscript": raw_transcript,
    }
