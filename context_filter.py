import re
from .text_utils import ACTIONS, tokens

CONTEXT = re.compile(r"\b(remember that|note that|fyi|closes at|opens at|ingat bahawa|untuk makluman|tutup pukul|buka pukul)\b", re.I)

def classify(sentence: str) -> str:
    has_action = bool(set(tokens(sentence)) & ACTIONS)
    if CONTEXT.search(sentence) and not has_action:
        return "context"
    return "action" if has_action else "information"
