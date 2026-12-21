"""Integration tests. Requires the Compose sandbox. Model responses are controlled."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from main import app
from routers import assistant
from harness.tools import get_subgraph
from harness.state import Job


class HarnessTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.db = patch.object(assistant, "DB", str(Path(temp.name)/"runs.db"))
        self.db.start()
        self.addCleanup(self.db.stop)
        self.client = TestClient(app, base_url="http://localhost", headers={"X-Studio-Client":"1"})
        self.addCleanup(self.client.close)
        self.job = dict(repo_id="limits", focus="titles.py:valid",mode="debug_and_patch",
                        files={"titles.py":"def valid(name):\n    return len(name) <= 250\n",
                               "test_titles.py":"from titles import valid\ndef test_limit():\n    assert valid('a'*200)\n    assert not valid('a'*201)\n"},
                        trace={"steps":[["titles","valid"]],"input":["a"*201]},
                        links=[["titles.py","test_titles.py"]],task_prompt="Fix the 200 character limit.")
        self.edits = ["200"]
        self.provider = patch("harness.nodes.complete",self.answer)
        self.provider.start()
        self.addCleanup(self.provider.stop)

    async def answer(self, question):
        value = "Enforce the title length limit (titles.py:2)"
        if question.action:
            value = json.dumps({"edits":[{"path":"titles.py","before":"250","after":self.edits.pop(0)}]})
        return {"model":"test-fixture","answer":value}

    def request(self, path="stream", body=None):
        response = self.client.post("/api/protected/assistant/"+path,json=body or self.job)
        self.assertEqual(response.status_code,200)
        result = [(line.splitlines()[0][7:],json.loads(line.splitlines()[1][6:]))
                  for line in response.text.strip().split("\n\n")]
        self.assertNotEqual(result[-1][0],"error",result)
        self.key = result[0][1]["run_id"]
        return result

    def test_approve(self):
        events = self.request()
        kind, approval = events[-1]
        self.assertEqual(kind,"approval_required",events)
        self.assertNotIn("changes",approval)
        self.assertTrue(approval["verification"]["baseline_diff"]["return_changed"])
        self.assertEqual(approval["verification"]["sandbox_exit_code"],0)
        path = self.key + "/resume"
        decision = {"checkpoint":approval["checkpoint"],"approved":True}
        result = self.request(path,decision)[-1][1]
        self.assertEqual(result["status"],"fixed")
        self.assertIn("200",result["changes"]["titles.py"])
        url = "/api/protected/assistant/"+self.key
        self.assertIn("expired",self.client.post(url+"/resume",json=decision).text)
        self.assertGreater(len(self.client.get(url+"/history").json()),6)
        self.assertEqual(self.client.delete(url).status_code,200)
        self.assertEqual(self.client.get(url+"/history").status_code,404)

    def test_reject(self):
        pending = self.request()[-1][1]
        result = self.request(self.key+"/resume",{"checkpoint":pending["checkpoint"],"approved":False})[-1][1]
        self.assertEqual(result["status"],"escalated")
        self.assertNotIn("changes",result)

    def test_eval(self):
        self.job["mode"]="eval"
        events=self.request()
        self.assertEqual(events[-1][1]["status"],"fixed",events)
        self.assertNotIn("changes",events[-1][1])
        self.assertNotIn("approval_required",dict(events))

    def test_duplicate(self):
        self.edits=["249","249"]
        events=self.request()
        self.assertEqual(events[-1][1]["report"]["reason"],"Repeated patch",events)
        self.assertEqual(sum(k=="verify_result" for k,_ in events),1)

    def test_repeated_failure(self):
        self.edits=["249","248"]
        events=self.request()
        self.assertEqual(events[-1][1]["report"]["reason"],"Repeated failure signature")
        self.assertEqual(sum(k=="verify_result" for k,_ in events),2)

    def test_retry_then_success(self):
        self.edits=["249","200"]
        events=self.request()
        self.assertEqual(events[-1][0],"approval_required")
        self.assertEqual(events[-1][1]["retry"],1)

    def test_green_baseline(self):
        self.job["files"]["titles.py"]=self.job["files"]["titles.py"].replace("250","200")
        events=self.request()
        self.assertEqual(events[-1][1]["status"],"escalated")
        self.assertNotIn("plan_fix",[row.get("node") for _,row in events])

    def test_budget_and_explain(self):
        self.job["mode"]="explain"
        selected, source=get_subgraph(Job(**self.job),["titles.py"],1,120)
        self.assertLessEqual(len(source.encode()),120)
        events=self.request()
        self.assertEqual(events[-1][1]["status"],"explained")
        self.assertNotIn("verify_result",dict(events))
        self.assertEqual(self.client.post("/api/protected/assistant/stream",
                                         json={**self.job,"max_retries":4}).status_code,422)
