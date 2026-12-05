def outcome_for(subject: str, actions: list[str]) -> str:
    if not subject or subject == "general":
        return "The required work is completed and verified."
    verbs = " ".join(actions).lower()
    if "submit" in verbs or "hantar" in verbs:
        return f"The {subject} is successfully submitted and confirmed."
    if "pay" in verbs or "bayar" in verbs:
        return f"The {subject} is paid and confirmation is retained."
    return f"The {subject} is completed and verified."
