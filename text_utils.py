import re

ACTIONS = {
    "submit", "send", "prepare", "print", "check", "review", "pay", "book",
    "call", "email", "update", "complete", "finish", "renew", "upload",
    "hantar", "sediakan", "cetak", "semak", "bayar", "tempah", "hubungi",
    "kemas", "siapkan", "perbaharui", "muat"
}
STOP = {"the","a","an","my","our","your","all","this","that","to","of","for","by","at","in","on","and","then","tomorrow","tonight","today"}

def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", str(text))).strip()

def sentences(text: str) -> list[str]:
    return [x.strip() for x in re.split(r"(?<=[.!?])\s+|\n+", normalize(text)) if x.strip()]

def tokens(text: str) -> list[str]:
    return re.findall(r"[a-zA-Z0-9-]+", text.lower())

def action_object(sentence: str) -> str | None:
    words = tokens(sentence)
    for i, word in enumerate(words):
        if word in ACTIONS:
            tail = [x for x in words[i+1:i+8] if x not in STOP and x not in ACTIONS]
            return " ".join(tail[-4:]) if tail else None
    return None
