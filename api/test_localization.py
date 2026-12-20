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
