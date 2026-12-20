import os
import hashlib
import json
import re
from difflib import unified_diff

import httpx

from .state import Patch


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def test_file(path):
    return bool(re.search(r"(^|/)(test_[^/]+\.py|[^/]+_test\.py|test/.*|test\.[cm]?[jt]s|.*\.(test|spec)\.[cm]?[jt]s)$", path))


def apply_patch(files, selected, patch: Patch):
    changes = {}
    for edit in patch.edits:
        path = edit.path
        if path not in selected or path.split("/")[-1]=="conftest.py" or test_file(path) or not re.search(r"\.(py|[cm]?[jt]sx?)$", path):
            raise ValueError("Only selected implementation sources may change")
        source = changes.get(path, files[path])
        if source.count(edit.before) != 1:
            raise ValueError("Expected one exact match in " + path)
        changes[path] = source.replace(edit.before, edit.after, 1)
    return changes, combined_diff(files, changes)


def combined_diff(files, changes):
    lines = (line for p in sorted(changes) for line in unified_diff(
        files[p].splitlines(True), changes[p].splitlines(True), "a/"+p, "b/"+p))
    diff = "".join(line if line.endswith("\n") else line+"\n\\ No newline at end of file\n" for line in lines)
    if not diff or len(diff) > 64000:
        raise ValueError("Empty or oversized diff")
    return diff


def get_subgraph(job, seeds, hops, budget):
    # UTF-8 byte count conservatively bounds byte-level BPE input tokens.
    neighbors = {}
    for a, b in job.links:
        if a in job.files and b in job.files:
            neighbors.setdefault(a, set()).add(b)
            neighbors.setdefault(b, set()).add(a)
    distances = dict.fromkeys(seeds, 0)
    frontier = list(distances)
    for depth in range(hops):
        upcoming = []
        for path in frontier:
            for other in sorted(neighbors.get(path, ())):
                if other not in distances:
                    distances[other] = depth+1
                    upcoming.append(other)
        frontier = upcoming
    selected, parts = [], []
    for path, distance in distances.items():
        if path not in job.files or budget < 100:
            continue
        code = job.files[path]
        header = f"\n--- {path} (hop {distance}) ---\n"
        room = min(budget-len(header.encode()), max(1000, budget//2) if len(distances)>1 else budget)
        if room < 50:
            continue
        symbol = job.focus.partition(":")[2].split(".")[-1]
        pos = code.find(symbol) if path == job.focus.partition(":")[0] and symbol else 0
        if symbol and path == job.focus.partition(":")[0] and "def "+symbol in code:
            pos = code.index("def "+symbol)
        start = max(0, pos-room//4)
        block = header + code[start:].encode()[:room].decode(errors="ignore")
        budget -= len(block.encode())
        selected.append(path)
        parts.append(block)
    return selected, "".join(parts)


async def run_trace_sandboxed(job, changes, *, coverage=False):
    spectra, failures, flow = {}, [], {}
    files = {**job.files, **changes}
    modes = set()
    for path in files:
        if test_file(path):
            if path.endswith(".py"):
                modes.add("suite")
            elif re.search(r"\.[cm]?[jt]s$", path):
                modes.add("node-suite")
    if not modes:
        modes.add("suite")
    cases, logs, codes, frames = {}, [], [], []
    elapsed = 0
    passed = True
    async with httpx.AsyncClient(timeout=35, trust_env=False) as client:
        for mode in sorted(modes) + (["trace"] if job.trace else []):
            data = job.trace.model_dump() if mode == "trace" else {"input": {}}
            if coverage and mode == "suite":
                data["input"] = {"coverage": True}
            response = await client.post(os.getenv("STUDIO_WORKER_URL", "http://python-studio:8080/run"), json={**data,"files":files,"mode":mode})
            response.raise_for_status()
            if mode == "trace":
                events = [json.loads(line) for line in response.text.splitlines() if line]
                result = events[-1]
                frames = [{k:e.get(k) for k in ("path","name","kind","line")} for e in events if e.get("kind") in ("call","return","error")][:128]
                outputs = [e.get("value") for e in events if e.get("kind") == "return" and e.get("parent") is None]
                if result.get("kind") != "done" or not outputs:
                    passed = False
            else:
                result = response.json()
                tests = result.get("tests") or {}
                rows = tests.get("cases") or {}
                cases.update(rows)
                if coverage and mode == "suite":
                    flow = tests.get("flow", {})
                    spectra = tests.get("spectra", {})
                    failures = tests.get("failures", [])
                if not rows or tests.get("excluded") or any(v != "passed" for v in rows.values()):
                    passed = False
            passed &= result.get("ok") is True
            if mode != "trace" or not result.get("ok"):
                logs.append(result.get("log", ""))
            elapsed += result.get("ms",0)
            codes.append(result.get("exit_code"))
    log = "\n".join(logs)
    return dict(flow=flow, spectra=spectra, failures=failures, elapsed_ms=elapsed,passed=passed, cases=cases, frames=frames, tail="\n".join(log.splitlines()[-40:])[-4000:],
                code=next((v for v in codes if v), codes[-1]),
                exception=next(iter(re.findall(r"(?m)\b(\w+(?:Error|Exception))\b", log)), None),
                output=digest(json.dumps(outputs,sort_keys=True)) if job.trace else None)
