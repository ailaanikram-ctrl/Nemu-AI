import re
from .context_filter import classify

COMMITMENT = re.compile(r"\b(must|need to|have to|required|should|mesti|perlu|kena|wajib)\b", re.I)
DEADLINE = re.compile(r"\b(today|tonight|tomorrow|before|by \d|hari ini|malam ini|esok|sebelum)\b", re.I)
CONSEQUENCE = re.compile(r"\b(delay|late|penalty|miss|expire|risk|lewat|denda|terlepas|risiko)\b", re.I)

def evaluate(sentence: str) -> dict:
    reasons, score = [], 0
    kind = classify(sentence)
    if kind == "action": score += 3; reasons.append("explicit_action")
    if COMMITMENT.search(sentence): score += 2; reasons.append("commitment")
    if DEADLINE.search(sentence): score += 2; reasons.append("deadline")
    if CONSEQUENCE.search(sentence): score += 2; reasons.append("consequence")
    if kind == "context": score -= 5; reasons.append("context_not_task")
    decision = "CREATE" if score >= 3 else "CLARIFY" if score >= 1 else "IGNORE"
    return {"decision": decision, "score": score, "reasons": reasons}
