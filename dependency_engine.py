import re

def detect(actions: list[str]) -> list[dict]:
    links = []
    for i, action in enumerate(actions):
        if re.search(r"\b(before|first|sebelum|terlebih dahulu)\b", action, re.I) and i + 1 < len(actions):
            links.append({"prerequisite": action, "blocks": actions[i+1]})
        if re.search(r"\b(after|then|selepas|kemudian)\b", action, re.I) and i > 0:
            links.append({"prerequisite": actions[i-1], "blocks": action})
    return links
