import re

def prioritize(text: str, worthiness_score: float = 0) -> dict:
    score = worthiness_score
    reasons = []
    if re.search(r"\b(today|tonight|hari ini|malam ini|overdue|lewat)\b", text, re.I): score += 3; reasons.append("immediate_time_pressure")
    if re.search(r"\b(tomorrow|esok|deadline|due)\b", text, re.I): score += 2; reasons.append("near_deadline")
    if re.search(r"\b(penalty|blocked|cannot proceed|denda|terhalang)\b", text, re.I): score += 3; reasons.append("high_consequence")
    level = "Critical" if score >= 9 else "High" if score >= 6 else "Normal" if score >= 3 else "Low"
    return {"level": level, "score": score, "reasons": reasons}
