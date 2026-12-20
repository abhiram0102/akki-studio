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
