"""Request-local graph retrieval and evidence checks. Never execute indexed code."""
import ast
import re
from collections import defaultdict

from .knowledge import context, version

WORD = re.compile(r"[A-Za-z_]\w{2,}")
DECL = re.compile(r"(?m)^[ \t]*(?:(?:export|default|async|public|private|static)\s+)*(?:def|class|function|const|let|interface|type|func|fn|struct)\s+([A-Za-z_]\w*)")
CITE = re.compile(r"([\w./-]+\.\w+)(?::|#)L?(\d+)(?:-L?(\d+))?")


def govern(prompt, items, role, limit, paths=None, base=""):
    """Apply role permissions after restricting history to the current evidence."""
    scope = {base+p for p in paths} if paths is not None else set()
    eligible = []
    seen = set()
    for item in items or ():
        text = item["summary"].strip()
        if not text or text in seen or text in prompt:
            continue
        if item["kind"] != "decision":
            if not scope.intersection(item.get("paths", [])) or item["kind"] == "code":
                continue
        eligible.append(item)
        seen.add(text)
    history = context(eligible, role, limit-len(prompt)-1)
    if len(prompt) > limit:
        raise ValueError("Required evidence exceeds prompt budget")
    return (history+"\n"+prompt if history else prompt), len(history)


def check_answer(text, spans):
    if re.search(r"<(?:tool_call|function[=>])", text, re.I):
        return "Model requested an unavailable tool"
    if re.search(r"\b(?:tests?|suite|checks?)\s+(?:have\s+|all\s+)?pass(?:ed)?\b|\bI (?:ran|executed)\b", text, re.I):
        return "Ask has no test execution evidence"
    if not text.strip():
        return "Empty answer"
    if text.strip().lower().startswith("unknown"):
        return "Insufficient evidence"
    citations = CITE.findall(text)
    for path, start, end in citations:
        if not any(s["path"] == path and s["start"] <= int(start) <= int(end or start) <= s["end"]
                   for s in spans):
            return "Citation outside supplied source"
    if spans and not citations:
        return "No checkable source citation"
    return ""


def retrieve(job, seeds, hops, limit):
    """Rank exact declarations, then expand direct references and graph neighbors."""
    edges = defaultdict(set)
    for a, b in job.links:
        if a in job.files and b in job.files:
            edges[a].add(b)
            edges[b].add(a)
    dist = {p:0 for p in seeds if p in job.files}
    for depth in range(hops):
        for p in [k for k in dist if dist[k] == depth]:
            for q in sorted(edges[p]):
                dist.setdefault(q, depth+1)
    terms = set(WORD.findall(job.task_prompt))
    # Prefer identifier-shaped terms over words that also occur in boilerplate.
    specific = {t for t in terms if "_" in t or any(c.isupper() for c in t[1:])}
    quoted = set(re.findall(r"\x60(\w+)\x60", job.task_prompt))
    focus, _, symbol = job.focus.partition(":")
    wanted = symbol.split(".")[-1]
    definitions = defaultdict(list)
    hits = []
    for path, code in job.files.items():
        for m in DECL.finditer(code):
            name = m[1]
            definitions[name].append((path, m.start()))
            if name in terms or (path == focus and name == wanted):
                hits.append((name not in terms, name not in specific | quoted, path not in job.task_prompt, dist.get(path, 99),
                             path != focus, path, m.start(), name))
    if hits and any(h[-1] in specific | quoted for h in hits):
        hits = [h for h in hits if h[-1] in specific | quoted or h[-1] == wanted
                or h[-1] not in {"file","source","function","code","path","name","answer","test"}]
    queue = [(p, pos, name, "declaration") for *_, p, pos, name in sorted(hits)[:24]]
    parts, spans, lines, trees = [], [], {}, {}
    remaining = limit

    def add(path, start, stop, reason, name=""):
        nonlocal remaining
        if path not in lines:
            lines[path] = job.files[path].splitlines(keepends=True)
        rows = lines[path]
        if any(s["path"] == path and s["start"] <= start <= s["end"] for s in spans):
            return
        end, size = start-1, 0
        selected = []
        for i in range(start-1, min(stop, len(rows))):
            row = rows[i]
            if job.mode in ("Ask","explain"):
                row = f"{i+1}|"+row
            size += len(row.encode())
            if size + len(path.encode()) + 40 > remaining:
                break
            selected.append(row)
            end = i+1
        if end < start:
            return
        block = f"\n--- {path}:{start}-{end} ---\n"+"".join(selected)
        spans.append(dict(path=path, start=start, end=end, reason=reason, symbol=name,
                          partial=end < min(stop,len(rows)), sha256=version(job.files[path])))
        parts.append(block)
        remaining -= len(block.encode())

    for path, pos, name, reason in queue:
        if remaining < 64 or len(spans) >= 16:
            break
        code = job.files[path]
        start = code.count("\n", 0, pos)+1
        stop = start+39
        if path.endswith(".py"):
            if path not in trees:
                try:
                    trees[path] = {n.lineno:n for n in ast.walk(ast.parse(code))
                                   if isinstance(n,(ast.ClassDef,ast.FunctionDef,ast.AsyncFunctionDef))}
                except (SyntaxError, RecursionError, ValueError):
                    trees[path] = {}
            node = trees[path].get(start)
            if not node:
                continue
            stop = node.end_lineno
            start = min([start]+[d.lineno for d in node.decorator_list])
            if reason == "declaration":
                for call in ast.walk(node):
                    if isinstance(call, ast.Call) and isinstance(call.func, ast.Name):
                        ref = call.func.id
                        candidates = [(p,i) for p,i in definitions.get(ref,()) if p == path or p in edges[path]]
                        if len(candidates) == 1 and len(queue) < 48:
                            queue.append((*candidates[0],ref,"call candidate"))
        else:
            reason = "lexical match"
        add(path,start,stop,reason,name)
    if not spans:
        # No exact declaration. Prefer lines sharing distinctive task vocabulary.
        ranked = []
        for path in list(dist)[:128]:
            rows = job.files[path].splitlines()
            score, line = max(((len(terms.intersection(WORD.findall(row))),-i)
                               for i,row in enumerate(rows)),default=(0,0))
            ranked.append((-score,dist[path],path != focus,path,-line))
        for _, _, _, path, line in sorted(ranked)[:10]:
            add(path,max(1,line-10),line+55,"graph window")
    return dict(paths=list(dict.fromkeys(s["path"] for s in spans)),
                excerpt="".join(parts), spans=spans, hops=hops)

def cited_retry(response, span):
    """Only render a model-selected line from the exact span supplied on retry."""
    if not isinstance(response, dict):
        return None
    line, answer = response.get("line"), response.get("answer")
    if type(line) is not int or not span["start"] <= line <= span["end"]:
        return None
    if not isinstance(answer, str) or not answer.strip():
        return None
    text = f"{answer.strip()} [{span['path']}:{line}]"
    return None if check_answer(text, [span]) else text
