import unittest

from harness.localization import brief, trace_rank
from harness.state import Job


class Localization(unittest.TestCase):
    def test_trace_and_imports(self):
        job = Job(repo_id="lib", mode="eval", task_prompt="parse",
                  focus="test_app.py", links=[("app.py", "parser.py")],
                  files={"test_app.py": "def test_parse(): pass",
                         "app.py": "from parser import parse",
                         "parser.py": "def parse(): pass",
                         "unused.py": "def parse(): pass"})
        baseline = {"frames": [{"path": path, "kind": "call"}
                               for path in ("app.py", "parser.py")]}
        self.assertEqual(trace_rank(job, baseline), ["parser.py", "app.py", "unused.py"])
        job.task_prompt = "unmatched"
        self.assertEqual(trace_rank(job, baseline)[0], "parser.py")
        job.files = {"test_app.py": ""}
        self.assertEqual(trace_rank(job, baseline), [])

    def test_compress_trace(self):
        frame = dict(kind="call", path="src.py", name="convert")
        baseline = {"frames": [frame, frame, dict(frame, kind="return")],
                    "tail": "pytest details\n> assert output\nE AssertionError\nfooter"}
        self.assertEqual(brief(baseline), "Calls: src.py:convert\n> assert output\nE AssertionError")
        baseline["tail"] = "x" * 5000
        self.assertLess(len(brief(baseline)), 900)


class Differential(unittest.IsolatedAsyncioTestCase):
    def test_spectra(self):
        from harness.localization import differential, rerank
        job = Job(repo_id="lib", mode="eval", task_prompt="select",
                  focus="test_app.py", files=dict.fromkeys(["app.py","lib.py","test_app.py"], "pass"))
        a, b, c = ["test_app.py::"+t for t in ("a","b","c")]
        baseline = dict(cases={a:"incomplete", b:"passed", c:"incomplete"},
                        failures=[a], spectra={a:{"app.py":[2], "lib.py":[1,1,-1]},
                                             b:{"app.py":[2], "lib.py":[1]},
                                             c:{"app.py":[3]}})
        scores = differential(job, baseline)
        self.assertEqual(scores["lib.py"], (1.0, 1))
        self.assertAlmostEqual(scores["app.py"][0], 2**-0.5)
        self.assertEqual(rerank(["app.py","lib.py"], scores)[0], "lib.py")
        self.assertFalse(differential(job, dict(baseline, failures=[])))
        del baseline["spectra"][b]
        self.assertFalse(differential(job, baseline))

    async def test_worker_boundary_and_skips(self):
        from harness.tools import run_trace_sandboxed
        from harness.localization import differential
        job = Job(repo_id="lib", mode="eval", task_prompt="expiry",
                  focus="test_app.py", files={
                      "lib.py":"def valid(now, limit):\n    return now <= limit",
                      "test_app.py":"""import pytest
from lib import valid
def test_expired(): assert not valid(1, 1)
def test_active(): assert valid(1, 2)
def test_skip(): pytest.skip()
"""})
        baseline = await run_trace_sandboxed(job, {}, coverage=True)
        self.assertEqual(baseline["failures"], ["test_app.py::test_expired"])
        self.assertEqual(differential(job, baseline), {"lib.py": (1., 2)})
        plain = await run_trace_sandboxed(job, {})
        self.assertEqual(plain["cases"], baseline["cases"])
        self.assertFalse(plain["spectra"])


    async def test_worker_flow_is_abstract_and_test_local(self):
        from harness.tools import run_trace_sandboxed
        from harness.localization import differential
        job = Job(repo_id="flow", mode="eval", task_prompt="group", focus="test_app.py",
                  files={"lib.py":"""def group(items):
    first = items[0][0]
    if first:
        items = list(items)
    pairs = sorted(items, key=lambda x: (x[0], x[1]))
    return [x[0] for x in pairs]
""", "test_app.py":"""from lib import group
def test_fail(): assert group([(0, "private1"), (0, "private2")]) == [0]
def test_pass(): assert group([(1, "private3"), (2, "private4")]) == [1, 2]
"""})
        base = await run_trace_sandboxed(job, {}, coverage=True)
        rows = base["flow"]
        self.assertNotIn("private", str(rows))
        pos = rows["test_app.py::test_fail"]["lib.py"]
        self.assertIn([2, "zero"], pos)
        self.assertIn([3, "bypass"], pos)
        self.assertIn([5, "shared-prefix"], pos)
        self.assertIn([6, "duplicate-output"], pos)
        self.assertIn([3, "body"], rows["test_app.py::test_pass"]["lib.py"])
        self.assertEqual(differential(job, base)["lib.py"][0], 1)
        self.assertEqual(base["cases"], (await run_trace_sandboxed(job, {}))["cases"])

    def test_method_context_keeps_caller_and_budget(self):
        from harness.slices import flow_slice
        job = Job(repo_id="flow", mode="eval", task_prompt="convert", focus="test_app.py",
                  files={"lib.py":"""class Failure:
    def __init__(self, reason):
        self.reason = reason

def check():
    return Failure("reason")
""","test_app.py":"def test_error(): assert False"})
        self.assertIsNone(flow_slice(job, "lib.py", 3, {}, 15))
        paths, text = flow_slice(job, "lib.py", 3, {"test_app.py::test_error":"incomplete"}, 512)
        self.assertEqual(paths, ["lib.py", "test_app.py"])
        self.assertIn("def check", text)
        self.assertIn("def __init__", text)
        self.assertLessEqual(len(text.encode()), 512)

    def test_flow_slice_deduplicates_and_prioritizes_direct_calls(self):
        from harness.slices import flow_slice
        job = Job(repo_id="slice", mode="eval", task_prompt="normalize", focus="test_x.py",
                  files={"lib.py":"""def normalize(value):
    return value.lower()

def unrelated():
    return normalize("unused")

def convert(raw):
    return normalize(raw)
""","test_x.py":"def test_change(): assert convert('A') == 'a'"})
        _, text = flow_slice(job, "lib.py", 2, {"test_x.py::test_change":"incomplete"}, 512)
        self.assertEqual(text.count("def normalize"), 1)
        self.assertIn("def convert", text)
        self.assertNotIn("def unrelated", text)
        self.assertIn("def test_change", text)
