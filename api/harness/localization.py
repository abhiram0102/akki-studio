"""Rank implementations when the user's focus is a failing test."""
import math
import re
from collections import Counter
from .tools import test_file


def terms(text):
    return Counter(re.findall(r"[a-z]{3,}",text.lower()))


def rank(job,baseline):
    """Lexical retrieval with optional runtime and import evidence. No gold labels."""
    query=terms(job.task_prompt)
    paths=sorted(p for p in job.files if p.endswith(".py") and not test_file(p))
    counts={p:terms(p+"\n"+job.files[p]) for p in paths}
    df=Counter(word for words in counts.values() for word in words.keys() & query.keys())
    executed={f.get("path") for f in baseline.get("frames",[]) if f.get("kind")=="call"}
    errors={f.get("path") for f in baseline.get("frames",[]) if f.get("kind")=="error"}
    linked={b for a,b in job.links if a in executed}

    def score(p):
        words=counts[p]
        lexical=sum(math.log((1+len(paths))/(1+df[w]))*min(words[w],2)
                    for w in sorted(query.keys() & words.keys()))
        return lexical+2*(p in executed)+0.5*(p in linked)+3*(p in errors)
    return sorted(paths,key=score,reverse=True)


def trace_rank(job, baseline, k1=1.2, b=0.75):
    """BM25 on implementation bodies. Normalize before adding trace evidence."""
    query = set(terms(job.task_prompt))
    docs = {}
    for path, source in job.files.items():
        if path.endswith(".py") and not test_file(path):
            body = re.sub(r"(?m)^(?:from|import)\s+.*$", "", source)
            docs[path] = terms(path + "\n" + body)
    if not docs:
        return []
    n = len(docs)
    df = Counter(t for d in docs.values() for t in query.intersection(d))
    avg = sum(d.total() for d in docs.values()) / n or 1

    def score(doc):
        norm = k1 * (1 - b + b * doc.total() / avg)
        return sum(math.log1p((n - df[t] + .5) / (df[t] + .5))
                   * doc[t] * (k1 + 1) / (norm + doc[t]) for t in sorted(query.intersection(doc)))

    scores = {p: score(d) for p, d in docs.items()}
    scale = max(scores.values()) or 1
    calls = {f["path"] for f in baseline["frames"] if f["kind"] == "call"}
    errors = {f["path"] for f in baseline["frames"] if f["kind"] == "error"}
    linked = {dst for src, dst in job.links if src in calls}
    return sorted(docs, key=lambda p: (-(scores[p] / scale + (p in calls)
                         + .25 * (p in linked) + (p in errors)), p))


def brief(baseline):
    """Retain ordered distinct calls, exceptions and assertion evidence once."""
    calls = dict.fromkeys(f"{f['path']}:{f['name']}" for f in baseline["frames"]
                          if f["kind"] == "call")
    lines = [line.strip() for line in baseline["tail"].splitlines()
             if line.startswith(("E ", "> "))]
    return "Calls: " + " ".join(calls)[:450] + "\n" + (
        "\n".join(lines)[:500] or baseline["tail"][-400:])


def differential(job, baseline):
    """Max line/predicate Ochiai per file. Require both kinds of completed tests."""
    cases = baseline.get("cases", {})
    rows = baseline.get("spectra", {})
    failures = baseline.get("failures", [])
    if not isinstance(rows, dict) or not isinstance(failures, list):
        return {}
    failed = {t for t in failures if isinstance(t, str) and cases.get(t) == "incomplete"}
    passed = {t for t, status in cases.items() if status == "passed" and
              t.split("::")[0].endswith(".py")}
    if not failed or not passed or not (failed | passed) <= rows.keys():
        return {}
    flow = baseline.get("flow", {})
    if not isinstance(flow, dict) or not (failed | passed) <= flow.keys():
        flow = {}
    counts = [Counter(), Counter()]
    for test in failed | passed:
        if not isinstance(rows[test], dict):
            return {}
        for path, lines in rows[test].items():
            if path not in job.files or not path.endswith(".py") or test_file(path):
                continue
            if not isinstance(lines, list) or any(type(n) != int or not n for n in lines):
                return {}
            counts[test in failed].update((path, n) for n in set(lines))
        extra = flow.get(test, {})
        if isinstance(extra, dict):
            for path, features in extra.items():
                if path not in rows[test] or path not in job.files or test_file(path) or not isinstance(features, list):
                    continue
                seen = set()
                for pair in features:
                    if (isinstance(pair, list) and len(pair) == 2 and type(pair[0]) is int
                            and pair[0] > 0 and isinstance(pair[1], str)):
                        seen.add((path, pair[0], pair[1]))
                counts[test in failed].update(seen)
    peaks = {}
    for key, hits in counts[1].items():
        path, line = key[:2]
        score = hits / math.sqrt(len(failed) * (hits + counts[0][key]))
        # Prefer explicit boundary observations, then earlier lines, on ties.
        peaks[path] = max(peaks.get(path, (0, False, 0)), (score, line < 0, -abs(line)))
    return {p: (score, -line) for p, (score, _, line) in peaks.items()}


def rerank(paths, peaks):
    # Stable ordering preserves lexical + replay evidence for tied spectra.
    return sorted(paths, key=lambda p: -peaks.get(p, (0, 0))[0])
