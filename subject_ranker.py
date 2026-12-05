from collections import defaultdict
from .models import Candidate
from .text_utils import sentences, action_object, tokens

HINTS = {"assignment","report","invoice","payment","application","form","project","meeting","order","delivery","passport","license","poster","display","inventory","homework"}

def rank_subjects(text: str) -> list[Candidate]:
    rows = defaultdict(lambda: Candidate(subject=""))
    for sentence in sentences(text):
        found = set(tokens(sentence)) & HINTS
        obj = action_object(sentence)
        for subject in found | ({obj} if obj else set()):
            if not subject: continue
            row = rows[subject]
            row.subject = subject
            row.score += 5 if subject in found else 3
            row.mentions += 1
            reason = "domain_subject" if subject in found else "action_object"
            if reason not in row.reasons: row.reasons.append(reason)
    for row in rows.values():
        row.score += max(0, row.mentions - 1) * 2
    return sorted(rows.values(), key=lambda x: (-x.score, -x.mentions, x.subject))
