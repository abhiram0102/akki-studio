"""Bounded pytest observations. Evaluated in the sandbox child alongside SUITE."""
import ast


def scalar(x):
    return ((type(x) is int and x.bit_length() <= 128)
            or (type(x) is str and len(x) <= 128) or type(x) is float)


class Sites:
    def __init__(self, tree):
        self.filters = {}
        self.branches = {}
        self.reads = {}
        self.writes = {}
        for node in ast.walk(tree):
            # Only direct syntactic patterns. A zero in the input
            # is evidence of exposure, not proof a row reached the guard.
            if (isinstance(node, ast.comprehension) and isinstance(node.iter, ast.Name)
                    and isinstance(node.target, ast.Name)):
                for cond in node.ifs:
                    if (isinstance(cond, ast.Call) and isinstance(cond.func, ast.Attribute)
                            and cond.func.attr == "get" and isinstance(cond.func.value, ast.Name)
                            and cond.func.value.id == node.target.id and len(cond.args) == 1
                            and isinstance(cond.args[0], ast.Constant) and type(cond.args[0].value) is str):
                        self.filters.setdefault(node.iter.lineno, []).append((node.iter.id, cond.args[0].value))
            if isinstance(node, (ast.If, ast.While)) and node.body[0].lineno > node.lineno:
                self.branches[node.lineno] = node.body[0].lineno
            if isinstance(node, ast.Name):
                if isinstance(node.ctx, ast.Load):
                    self.reads.setdefault(node.lineno, set()).add(node.id)
                elif isinstance(node.ctx, ast.Store):
                    self.writes.setdefault(node.lineno, set()).add(node.id)


class Flow:
    """Track each frame independently. Only (line, observation kind) leaves this object."""
    def __init__(self):
        self.frames = {}
        self.prefixes = {}
        self.features = {}
        self.budget = 150000

    def record(self, path, line, kind):
        self.features.setdefault(path, set()).add((line, kind))

    def observe(self, frame, event, value, path, sites):
        key = id(frame)
        if event == "return":
            self.frames.pop(key, None)
        if self.budget <= 0 or event not in ("line", "return"):
            return
        self.budget -= 1
        line = frame.f_lineno
        if event == "return":
            if type(value) is bool:
                self.record(path, line, "true" if value else "false")
            if type(value) is list and 1 < len(value) <= 64 and all(map(scalar, value)):
                if len(set(value)) < len(value):
                    self.record(path, line, "duplicate-output")
            if type(value) is tuple and 1 < len(value) <= 8 and all(map(scalar, value)):
                # Composite keys whose first field collides require a tie break.
                seen = self.prefixes.setdefault((path, line), {})
                if value[0] in seen and seen[value[0]] != value:
                    self.record(path, line, "shared-prefix")
                if len(seen) < 64:
                    seen[value[0]] = value
            return

        previous, definitions = self.frames.get(key, (None, {}))
        if previous in sites.branches:
            self.record(path, previous, "body" if line == sites.branches[previous] else "bypass")
        # An executed store is a candidate definition. Confirm the local exists
        # at the subsequent read, and track zero/None separately from truth.
        if previous in sites.writes:
            for name in sites.writes[previous]:
                definitions[name] = previous
        self.frames[key] = (line, definitions)
        for name, field in sites.filters.get(line, ()):
            rows = frame.f_locals.get(name)
            if type(rows) in (list, tuple) and len(rows) <= 64:
                for row in rows:
                    if type(row) is dict and len(row) <= 32 and all(type(k) is str for k in row):
                        x = row.get(field)
                        if scalar(x) and x == 0:
                            self.record(path, line, "zero-filter-input")
                            break
        if line in sites.reads:
            local = frame.f_locals
            for name in sites.reads[line] & definitions.keys():
                if name in local:
                    x = local[name]
                    kind = ("missing" if x is None else "zero" if scalar(x) and x == 0 else "used")
                    self.record(path, definitions[name], kind)
                    if line in sites.branches:
                        self.record(path, line, "guard-" + kind)
