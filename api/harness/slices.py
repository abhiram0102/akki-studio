"""Bounded Python definition graph. Keep source spelling intact for exact edits."""
import ast
import re


def failure_excerpt(log):
    lines=[line for line in log.splitlines() if re.match(r"^(E\s+|>\s+|.*\.py:\d+:)",line)]
    return "\n".join(lines or log.splitlines())[-700:]


def definitions(text):
    tree=ast.parse(text)
    names={}
    for node in tree.body:
        if isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef,ast.ClassDef)):
            names[node.name]=node
        elif isinstance(node,ast.Assign):
            for target in node.targets:
                if isinstance(target,ast.Name):
                    names[target.id]=node
        elif isinstance(node,ast.AnnAssign) and isinstance(node.target,ast.Name):
            names[node.target.id]=node
    return names


def references(node):
    return list(dict.fromkeys(n.id for n in ast.walk(node)
                              if isinstance(n,ast.Name) and isinstance(n.ctx,ast.Load)))


def failing_tests(job,cases):
    """Resolve pytest IDs, including parameterized methods and class scopes."""
    trees={}
    for case,status in cases.items():
        if status=="passed" or "::" not in case:
            continue
        test,*parts=case.split("[",1)[0].split("::")
        if test not in job.files or not test.endswith(".py"):
            continue
        if test not in trees:
            try:
                tree=ast.parse(job.files[test])
            except SyntaxError:
                continue
            trees[test]=tree
        scope=trees[test]
        for name in parts:
            scope=next((n for n in getattr(scope,"body",[]) if getattr(n,"name",None)==name),None)
        if isinstance(scope,(ast.FunctionDef,ast.AsyncFunctionDef)):
            yield test,scope


def targets(node):
    for call in ast.walk(node):
        if isinstance(call,ast.Call):
            if isinstance(call.func,ast.Attribute):
                yield call.func.attr
            elif isinstance(call.func,ast.Name):
                yield call.func.id


def symbol_slice(job,cases,budget):
    path,_,symbol=job.focus.partition(":")
    if not path.endswith(".py"):
        return None
    symbol=symbol.split(".")[0]
    try:
        names=definitions(job.files[path])
    except SyntaxError:
        return None
    failures=list(failing_tests(job,cases))
    nearby=list(dict.fromkeys(key for _,node in failures for key in targets(node) if key in names))
    if symbol not in names:
        if len(nearby)!=1:
            return None
        symbol=nearby[0]
    lines=job.files[path].splitlines(keepends=True)
    remaining=min(budget,6800)
    parts=[]
    paths=[]
    last=None
    def include(p,node,src):
        nonlocal remaining,last
        start=min([node.lineno]+[d.lineno for d in getattr(node,"decorator_list",[])])
        header="" if last==p else "\n--- "+p+" ---\n"
        block=header+"".join(src[start-1:node.end_lineno])+"\n"
        size=len(block.encode())
        if size>remaining:
            return False
        remaining-=size
        last=p
        parts.append(block)
        if p not in paths:
            paths.append(p)
        return True

    if not include(path,names[symbol],lines):
        return None
    # Anchor on the actual failing test ID, never the first test in a file.
    for test,node in failures:
        include(test,node,job.files[test].splitlines(keepends=True))
    queue=[*references(names[symbol]),*nearby]
    seen={symbol}
    while queue:
        key=queue.pop(0)
        if key in seen or key not in names:
            continue
        seen.add(key)
        if include(path,names[key],lines):
            queue.extend(references(names[key]))
    # Caller names and exact call sites are sufficient for orientation.
    # Loading whole callers recursively brought unrelated implementation into context.
    for name,node in names.items():
        if name in seen or symbol not in references(node):
            continue
        for call in ast.walk(node):
            if isinstance(call,ast.Call) and isinstance(call.func,ast.Name) and call.func.id==symbol:
                hint=f"\nCaller {name} (read-only) L{call.lineno}: {lines[call.lineno-1].strip()}\n"
                if len(hint.encode())<=remaining:
                    parts.append(hint)
                    remaining-=len(hint.encode())
    return paths,"".join(parts)
