from dataclasses import dataclass, field, asdict
from typing import Any

@dataclass
class Candidate:
    subject: str
    score: float = 0.0
    mentions: int = 0
    reasons: list[str] = field(default_factory=list)

@dataclass
class Task:
    title: str
    subject: str
    outcome: str
    actions: list[str] = field(default_factory=list)
    constraints: list[str] = field(default_factory=list)
    dependencies: list[str] = field(default_factory=list)
    priority: str = "Normal"
    worthiness: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)
