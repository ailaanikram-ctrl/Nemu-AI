from .text_utils import sentences
from .subject_ranker import rank_subjects
from .context_filter import classify
from .worthiness_engine import evaluate
from .priority_engine import prioritize
from .outcome_reasoner import outcome_for
from .models import Task

def analyze(text: str) -> dict:
    candidates = rank_subjects(text)
    subject = candidates[0].subject if candidates else "general"
    analyzed = [{"text": s, "type": classify(s), "worthiness": evaluate(s)} for s in sentences(text)]
    actions = [x["text"] for x in analyzed if x["worthiness"]["decision"] == "CREATE"]
    context = [x["text"] for x in analyzed if x["type"] != "action"]
    if not actions:
        return {"majorSubject": subject, "tasks": [], "analysis": analyzed}
    worth = max(x["worthiness"]["score"] for x in analyzed)
    task = Task(title=f"Complete {subject}", subject=subject, outcome=outcome_for(subject, actions), actions=actions, constraints=context, priority=prioritize(text, worth)["level"], worthiness={"decision":"CREATE","score":worth})
    return {"majorSubject": subject, "subjectCandidates": [c.__dict__ for c in candidates], "tasks": [task.to_dict()], "analysis": analyzed}
