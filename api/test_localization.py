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
