from typing import Literal, TypedDict
from pydantic import BaseModel, Field, ConfigDict, model_validator
import re


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Frame(Strict):
    file: str = Field(max_length=500)
    name: str = Field(max_length=150)
    line: int = Field(ge=0)
    kind: str = Field(max_length=24)


class Capture(Strict):
    method: str = Field(max_length=12)
    status: int = Field(ge=0, le=599)
    route: str | None = Field(None, max_length=250, pattern=r"^[^?#]*$")
    handler: str | None = Field(None, max_length=250)
    caller: str = Field(default="", max_length=160)
    frames: list[Frame] = Field(default_factory=list, max_length=256)


class Trace(Strict):
    steps: list[tuple[str, str]] = Field(min_length=1, max_length=128)
    edges: list[tuple[int, int]] = Field(default_factory=list, max_length=512)
    parallel: bool = False
    input: dict | list = Field(default_factory=dict)


class MemoryScope(Strict):
    memory_id: str | None = Field(default=None,pattern=r"^[a-f0-9]{32}$")
    memory_base: str = Field(default="",max_length=500,pattern=r"^([^/\\:]+/)*$")


class Job(MemoryScope):
    repo_id: str = Field(min_length=1, max_length=200)
    task_prompt: str = Field(min_length=1, max_length=6000)
    mode: Literal["explain", "debug_and_patch", "eval"]
    files: dict[str, str] = Field(min_length=1, max_length=10000)
    focus: str = Field(max_length=600)
    links: list[tuple[str, str]] = Field(default_factory=list, max_length=30000)
    capture: Capture | None = None
    trace: Trace | None = None
    token_budget: int = Field(12000, ge=256, le=200000)
    differential: bool = True
    max_retries: int = Field(3, ge=0, le=3)

    @model_validator(mode="after")
    def validate_project(self):
        if sum(len(v.encode()) for v in self.files.values()) > 42000000:
            raise ValueError("Choose a smaller execution root")
        for p, text in self.files.items():
            if (not re.fullmatch(r'[^\\:\x00-\x1f]{1,500}', p)
                or any(part in {"", ".", ".."} for part in p.split("/"))
                or re.search(r"(^|/)(\.git|\.env[^/]*|\.ssh|\.npmrc|\.pypirc|node_modules|\.venv|credentials[^/]*|secrets?[^/]*|id_rsa|id_ed25519)(/|$)|\.(pem|key|pfx|p12)$", p, re.I)
                or "PRIVATE KEY-----" in text):
                raise ValueError("Protected or invalid file in project")
        if self.focus.split(":")[0] not in self.files:
            raise ValueError("Select an eligible file")
        return self


class Edit(Strict):
    path: str
    before: str = Field(min_length=1, max_length=16000)
    after: str = Field(max_length=32000)


class Patch(Strict):
    edits: list[Edit] = Field(min_length=1, max_length=12)


class VerificationResult(TypedDict):
    passed: bool
    tests_run: int
    tests_failed: int
    stderr_tail: str
    baseline_diff: dict
    sandbox_exit_code: int | None


class HarnessState(TypedDict, total=False):
    memory_id: str
    memory_base: str
    recalled: list[dict]
    repo_id: str
    task_prompt: str
    mode: str
    token_budget: int
    tokens_used: int
    max_retries: int
    retry_count: int
    hops: int
    evidence: dict
    baseline: dict
    calls: list[dict]
    filters: bool
    groups: list[dict]
    retained: dict[str, str]
    retained_cases: dict[str, str]
    suspects: list[str]
    diagnosis: str
    spans: list[dict]
    packed: str
    selected: list[str]
    plan: str
    proposed_diff: str
    changes: dict[str, str]
    hashes: list[str]
    failure_history: list[dict]
    signatures: list[str]
    verification: VerificationResult
    new_symbols: list[str]
    stop: str
    approval_status: str
    final_status: str
    report: dict
    answer: str
    model: str
