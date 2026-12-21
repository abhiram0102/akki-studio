"""Group distinct failing call sites in one Python module, without model calls."""
import ast
import re
import json
from difflib import SequenceMatcher

from .slices import definitions, failing_tests, references, targets
from .tools import combined_diff, test_file


def groups(job, path, failures):
    if not isinstance(failures,list) or any(not isinstance(f,str) for f in failures):
        return []
    if len(failures) < 2 or not path or test_file(path) or not path.endswith(".py"):
        return []
    try:
        names = definitions(job.files[path])
        by_test = list(failing_tests(job, dict.fromkeys(failures, "failed")))
    except (SyntaxError, RecursionError):
        return []
    if len(by_test) != len(failures):
        return []
    result = {}
    for case, (test, node) in zip(failures, by_test):
        matched = tuple(dict.fromkeys(name for name in targets(node)
                         if isinstance(names.get(name), (ast.FunctionDef, ast.AsyncFunctionDef))))
        if not matched or len(matched)>8:
            return []
        result.setdefault(matched, []).append(case)
    return [dict(symbols=list(k), tests=v) for k,v in result.items()] if 2 <= len(result) <= 8 else []


def packet(job, path, grouped, budget, base):
    """Each failure gets a test contract. Never truncate one contract to fit another."""
    source = base.get(path, job.files[path])
    try:
        names = definitions(source)
    except (SyntaxError, RecursionError):
        return None
    wanted = list(dict.fromkeys(n for g in grouped for n in g["symbols"]))
    if not all(name in names for name in wanted):
        return None
    lines = source.splitlines(keepends=True)
    parts = []
    for i, group in enumerate(grouped, 1):
        cases = dict.fromkeys(group["tests"], "failed")
        parts.append(f"Failure {i} -> {', '.join(group['symbols'])}")
        seen = set()
        for test, node in failing_tests(job, cases):
            if (test,node.lineno) in seen:
                continue
            seen.add((test,node.lineno))
            parts.append("".join(job.files[test].splitlines(True)[node.lineno-1:node.end_lineno]))
    deps = dict.fromkeys(k for name in wanted for k in references(names[name])
                        if isinstance(names.get(k), (ast.Assign, ast.AnnAssign)))
    parts.append("Implementation: "+path)
    loaded = {k for name in wanted for k in references(names[name])}
    for stmt in ast.parse(source).body:
        if isinstance(stmt,(ast.Import, ast.ImportFrom)) and any(
                (alias.asname or alias.name.split(".")[0]) in loaded for alias in stmt.names):
            parts.append(ast.get_source_segment(source, stmt))
    for key in [*deps, *wanted]:
        node = names[key]
        doc = None
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and ast.get_docstring(node):
            doc = node.body[0]
        parts.append("".join(lines[i-1] for i in range(node.lineno,node.end_lineno+1)
                             if not doc or not (node.lineno < doc.lineno <= i <= doc.end_lineno)))
    text = "\n".join(parts)
    return ([path], text) if len(text.encode()) <= budget else None


def advance(initial, result, grouped):
    """Require a strict reduction in failures and no regression or missing case."""
    if (initial.keys() != result.keys() or
            any(result[k] != "passed" for k in initial if initial[k] == "passed")):
        return grouped
    pending = []
    for group in grouped:
        tests = [t for t in group["tests"] if result.get(t) != "passed"]
        if tests:
            pending.append(dict(group, tests=tests))
    return pending or grouped


def rewrite(files, path, grouped, retained, raw):
    """Splice complete function bodies into the original module. Leave signatures and tests intact."""
    if test_file(path) or not path.endswith(".py") or path.endswith("conftest.py"):
        raise ValueError("Protected source")
    source = retained.get(path, files[path])
    allowed = {k for g in grouped for k in g["symbols"]}
    lines = source.splitlines(True)
    lines_out = raw.splitlines(True)
    try:
        original = definitions(source)
        parsed = ast.parse(raw)
        ranges = []
        used = set()
        existing = {ast.dump(n) for n in ast.parse(source).body
                    if isinstance(n, (ast.Import, ast.ImportFrom, ast.Assign, ast.AnnAssign))}
        for node in parsed.body:
            if ast.dump(node) in existing:
                continue
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) or node.name not in allowed:
                raise ValueError("Unexpected definition: "+type(node).__name__)
            old = original[node.name]
            # Type annotations are frequently omitted in generated bodies.
            # The original header is always retained.
            def params(fn):
                for arg in ast.walk(fn.args):
                    if isinstance(arg, ast.arg):
                        arg.annotation = None
                return ast.dump(fn.args)
            if (node.name in used or type(old) is not type(node) or node.decorator_list
                    or params(old) != params(node)):
                raise ValueError("Changed signature or duplicate")
            used.add(node.name)
            def first_statement(fn):
                return fn.body[1] if len(fn.body)>1 and ast.get_docstring(fn) is not None else fn.body[0]
            start = first_statement(node).lineno
            before = first_statement(old).lineno
            if start == node.lineno or before == old.lineno:
                raise ValueError("Expected multiline definition")
            body = "".join(lines_out[start-1:node.end_lineno]).rstrip("\r\n")+"\n"
            ranges.append((before, old.end_lineno, body))
        for start, stop, body in sorted(ranges, reverse=True):
            lines[start-1:stop] = [body]
        changed = "".join(lines)
        ast.parse(changed)
    except (SyntaxError, KeyError, RecursionError) as exc:
        raise ValueError("Invalid replacement: "+type(exc).__name__) from exc
    changes = {path:changed}
    return changes, combined_diff(files, changes)


def return_sites(source, grouped):
    names = definitions(source)
    result = {}
    for group in grouped:
        for key in group["symbols"]:
            node = names[key]
            last = node.body[-1]
            if not isinstance(last, ast.Return) or last.lineno == node.lineno:
                return {}
            result[key] = last
    return result


def _parse(text):
    try:
        return ast.parse(text)
    except (SyntaxError, RecursionError) as exc:
        raise ValueError("Invalid replacement syntax") from exc


def return_patch(files, path, grouped, retained, raw):
    if test_file(path) or not path.endswith(".py") or path.endswith("conftest.py"):
        raise ValueError("Protected source")
    source = retained.get(path, files[path])
    sites = return_sites(source, grouped)
    edits = json.loads(raw)
    if not sites or not isinstance(edits, dict) or not edits or not edits.keys() <= sites.keys():
        raise ValueError("Expected target function names")
    lines = source.splitlines(True)
    for key in sorted(edits, key=lambda k: sites[k].lineno, reverse=True):
        site = sites[key]
        block = edits[key]
        if not isinstance(block, str):
            raise ValueError("Expected replacement body")
        block = block.strip()
        if not block or not any(isinstance(n, ast.Return) for n in ast.walk(_parse(block))):
            raise ValueError("Missing return")
        prefix = lines[site.lineno-1][:site.col_offset]
        if prefix.strip():
            raise ValueError("Inline statement")
        lines[site.lineno-1:site.end_lineno] = [prefix + s + "\n" for s in block.splitlines()]
    changed = "".join(lines)
    _parse(changed)
    changes = {path:changed}
    return changes, combined_diff(files, changes)


def predicate_guidance(sites, context):
    """Match review questions to operations present at each actual output site."""
    cues = []
    text = context.lower()
    for key, node in sites.items():
        attrs = {a.attr for a in ast.walk(node) if isinstance(a, ast.Attribute)}
        if "items" in attrs and any(w in text for w in ("rare", "frequency", "frequent", "count", "rank")):
            cues.append(f"{key}: Compare relative support against a fraction of the strongest count. Allow multiple supported candidates. "
                        "Guard empty inputs (max(..., default=0)).")
        if "split" in attrs and any(w in text for w in ("prose", "word", "language", "sentence")):
            cues.append(f"{key}: Measure the proportion of whole alphabetic tokens (word.isalpha()) per item, not just "
                        "its length. Preserve valid mixed text and guard empty inputs.")
    return "\n".join(cues)


def threshold_variants(original, candidate):
    """Only adjust new fractional cutoffs on ratio comparisons, one site at a time."""
    old = original.splitlines(keepends=True)
    lines = candidate.splitlines(keepends=True)
    if len(original) > 200000 or len(candidate) > 200000:
        return
    changed = {n for op, _, _, start, end in SequenceMatcher(None, old, lines).get_opcodes()
               if op != "equal" for n in range(start, end)}
    existing = {ast.dump(n) for n in ast.walk(ast.parse(original)) if isinstance(n, ast.Compare)}
    for node in ast.walk(ast.parse(candidate)):
        if not isinstance(node, ast.Compare) or len(node.ops) != 1 or ast.dump(node) in existing:
            continue
        if not isinstance(node.ops[0], (ast.Gt, ast.GtE, ast.Lt, ast.LtE)):
            continue
        left, right = node.left, node.comparators[0]
        if isinstance(left, ast.Constant):
            left, right = right, left
        if not (isinstance(left, ast.BinOp) and isinstance(left.op, ast.Div)
                and isinstance(right, ast.Constant) and type(right.value) is float
                and 0 < right.value < 1 and right.lineno-1 in changed):
            continue
        index = right.lineno-1
        line = lines[index].encode()
        for value in dict.fromkeys([0.5, round(right.value/2, 3), round((1+right.value)/2, 3)]):
            if value == right.value or not 0 < value < 1:
                continue
            replacement = line[:right.col_offset]+str(value).encode()+line[right.end_col_offset:]
            yield "".join([*lines[:index], replacement.decode(), *lines[index+1:]])


def filter_sites(source, grouped):
    """Only optimize single-generator comprehensions with an existing guard."""
    sites = return_sites(source, grouped)
    if len(sites) < 2:
        return []
    result = []
    for site in sites.values():
        expr = site.value
        if not isinstance(expr, (ast.ListComp, ast.SetComp, ast.DictComp)):
            return []
        if len(expr.generators) != 1:
            return []
        gen = expr.generators[0]
        if gen.is_async or len(gen.ifs) != 1:
            return []
        result.append(expr)
    return result


def filter_packet(sites, issue):
    lines = []
    # An extra guard can remove false positives, never recover missing items.
    terms = set(re.findall(r"[a-z]+", issue.lower()))
    exclusion = terms.intersection({"exclude","omit","reject","skip","discard","remove"})
    for i, node in enumerate(sites):
        gen = node.generators[0]
        attrs = {n.attr for n in ast.walk(node) if isinstance(n, ast.Attribute)}
        if (isinstance(gen.iter, ast.Call) and isinstance(gen.iter.func, ast.Attribute)
                and gen.iter.func.attr == "items" and terms.intersection({"rare","frequent","rank","frequency"})):
            cue = "require support relative to max count (allow several winners)"
        elif "split" in attrs and terms.intersection({"prose","words","sentence","language"}):
            split = next((ast.unparse(n) for n in ast.walk(gen.ifs[0])
                          if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute)
                          and n.func.attr == "split"), None)
            if not split:
                return None
            cue = f"majority of tokens from {split} must satisfy token.isalpha()"
        elif exclusion:
            cue = f"keep if {ast.unparse(gen.ifs[0])} and what additional condition?"
        else:
            return None
        lines.append(f"{i}: for {ast.unparse(gen.target)} in {ast.unparse(gen.iter)}: {cue}")
    return "\n".join(lines)


def filter_patch(files, path, sites, raw):
    """Only append a condition. Original predicates, outputs and iteration stay intact."""
    if not sites or test_file(path) or path.endswith("conftest.py") or not path.endswith(".py"):
        raise ValueError("Protected source")
    edits = json.loads(raw)
    if not isinstance(edits, dict) or set(edits) != set(map(str, range(len(sites)))):
        raise ValueError("Expected a predicate per site")
    source = files[path].encode()
    offsets = [0]
    for line in source.splitlines(keepends=True):
        offsets.append(offsets[-1] + len(line))
    inserts = []
    for i, site in enumerate(sites):
        guard = site.generators[0].ifs[0]
        text = edits[str(i)]
        if not isinstance(text, str) or len(text) > 1200:
            raise ValueError("Expected a short predicate")
        try:
            predicate = ast.parse(text.strip(), mode="eval").body
        except (SyntaxError, RecursionError) as exc:
            raise ValueError("Invalid predicate") from exc
        if any(isinstance(n, (ast.NamedExpr, ast.Await, ast.Yield, ast.YieldFrom, ast.Lambda))
               for n in ast.walk(predicate)):
            raise ValueError("Unsupported predicate")
        gen = site.generators[0]
        available = {n.id for part in (gen.target, gen.iter, gen.ifs[0])
                     for n in ast.walk(part) if isinstance(n, ast.Name)}
        available.update({"max", "min", "sum", "len", "abs", "any", "all", "round", "int", "float"})
        available.update(n.id for n in ast.walk(predicate)
                         if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store))
        if any(isinstance(n, ast.Name) and n.id not in available for n in ast.walk(predicate)):
            raise ValueError("Unknown variable in generated predicate")
        start = offsets[guard.lineno-1] + guard.col_offset
        end = offsets[guard.end_lineno-1] + guard.end_col_offset
        inserts.append((start, end, ast.unparse(predicate).encode()))
    for start, end, condition in sorted(inserts, reverse=True):
        source = source[:start] + b"(" + source[start:end] + b") and (" + condition + b")" + source[end:]
    changed = source.decode()
    _parse(changed)
    changes = {path:changed}
    return changes, combined_diff(files, changes)
