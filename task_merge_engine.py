from .subject_ranker import rank_subjects

def merge(items: list[dict]) -> list[dict]:
    groups: dict[str, dict] = {}
    for item in items:
        subject = item.get("subject") or "general"
        group = groups.setdefault(subject, {"subject": subject, "actions": [], "context": []})
        target = "context" if item.get("type") == "context" else "actions"
        group[target].append(item["text"])
    return list(groups.values())
