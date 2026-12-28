import unittest
from pathlib import Path

from harness.evidence import check_answer, cited_retry, govern, retrieve
from harness.knowledge import version
from harness.state import Job


class EvidenceTests(unittest.TestCase):
    def setUp(self):
        root = Path(__file__).parent
        self.files = {p.name:p.read_text(encoding="utf8") for p in (root/"harness").glob("*.py") if p.name in {"evidence.py","investigation.py","nodes.py"}}
        self.job = Job(repo_id="studio",mode="explain",task_prompt="Where is check_answer defined?",
                       files=self.files,focus="nodes.py",links=[("nodes.py","evidence.py")])

    def test_exact_source_and_hash(self):
        result = retrieve(self.job, [self.job.focus], 1, 1800)
        self.assertLessEqual(len(result["excerpt"].encode()),1800)
        first = result["spans"][0]
        self.assertEqual(first["path"],"evidence.py")
        body = self.files[first["path"]]
        self.assertEqual(first["sha256"],version(body))
        self.assertIn("def check_answer",body.splitlines()[first["start"]-1])
        self.assertFalse(check_answer("evidence.py:"+str(first["start"]),result["spans"]))

    def test_governor(self):
        spans = retrieve(self.job,[self.job.focus],1,1600)["spans"]
        for answer in ["<tool_call>","Tests passed","unknown", "evidence.py:999999",
                       "missing.py:12","no citations here", "evidence.py:20-1"]:
            self.assertTrue(check_answer(answer,spans),answer)

    def test_history_scope(self):
        item = dict(id="12345678",kind="failure",paths=["src/evidence.py"],summary="Historical failure")
        self.assertEqual(govern("task",[item],"repair",900,["nodes.py"],"src/"),("task",0))
        text, size = govern("task",[item,item],"repair",900,["evidence.py"],"src/")
        self.assertEqual(text.count(item["summary"]),1)
        self.assertGreater(size,0)
        with self.assertRaises(ValueError):
            govern("mandatory",[],"tests",4)

    def test_tight_budget_never_claims_unseen_lines(self):
        result = retrieve(self.job,[self.job.focus],1,256)
        first = result["spans"][0]
        self.assertTrue(first["partial"])
        self.assertTrue(check_answer(f'evidence.py:{first["end"]+1}',result["spans"]))

class CitationRetryTests(unittest.TestCase):
    def test_only_accept_checked_model_selected_lines(self):
        span = {"path":"module.py", "start":4, "end":6}
        self.assertEqual(cited_retry({"answer":"Returns a timestamp", "line":5}, span),
                         "Returns a timestamp [module.py:5]")
        for value in ({}, {"line":9}, {"line":True}, {"answer":"Tests passed","line":5},
                      {"answer":"Unknown","line":5},{"answer":"See other.py:5","line":5}):
            self.assertIsNone(cited_retry({"answer":"Claim", **value}, span))
