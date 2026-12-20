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
