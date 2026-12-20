import tempfile
import unittest
from pathlib import Path
from uuid import uuid4

from harness import knowledge as kg
from harness.state import Job


class ProjectGraph(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        previous=kg.DB
        self.addCleanup(setattr,kg,"DB",previous)
        kg.DB=str(Path(folder.name)/"memory.db")
        self.space=uuid4().hex
        paths=["routers/assistant.py","harness/graph.py","harness/nodes.py","harness/tools.py"]
        self.job=Job(repo_id="studio",memory_id=self.space,focus=paths[0],mode="explain",
            task_prompt="Explain the supervisor",links=list(zip(paths,paths[1:])),
            files={p:(Path(__file__).parent/p).read_text("utf8") for p in paths})

    def test_scope_and_version(self):
        kg.record_job(self.job,"first",{})
        self.assertFalse(kg.recall(self.job,"first"))
        self.job.focus="harness/nodes.py"
        result=kg.recall(self.job,"second")
        self.assertEqual(result[0]["hops"],2)
        self.assertEqual(result[0]["kind"],"code")
        self.job.focus="harness/tools.py"
        self.assertFalse(kg.recall(self.job,"second"))
        self.job.focus="routers/assistant.py"
        self.job.files[self.job.focus]+="\n"
        self.assertFalse(kg.recall(self.job,"second"))
        self.assertEqual(kg.inspect(self.space)["links"],3)

    def test_equal_names_do_not_share_decisions(self):
        kg.decide(self.space,"Use local graph storage")
        other=self.job.model_copy(update={"memory_id":uuid4().hex})
        self.assertFalse(kg.recall(other,"next"))
        self.assertEqual(kg.recall(self.job,"next")[0]["kind"],"decision")
        kg.clear(self.space)
        self.assertEqual(kg.inspect(self.space),dict(files=0,links=0,facts=0,items=[]))

    def test_unapproved_changes_are_not_fixes(self):
        source=self.job.focus
        patch={source:self.job.files[source]+"\n"}
        state=dict(changes=patch,verification={"passed":True,"tests_run":1},proposed_diff="+change")
        kg.record_job(self.job,"pending",state)
        self.assertNotIn("fix",[r["kind"] for r in kg.inspect(self.space)["items"]])
        kg.record_approval("pending",dict(state,memory_id=self.space,memory_base="",final_status="fixed",
            task_prompt=self.job.task_prompt))
        self.assertNotIn("fix",[r["kind"] for r in kg.recall(self.job,"later")])
        self.job.files.update(patch)
        self.assertIn("fix",[r["kind"] for r in kg.recall(self.job,"later")])

    def test_context_is_bounded_and_role_specific(self):
        for i in range(4):
            kg.decide(self.space,str(i)+"x"*450)
        kg.record_job(self.job,"prior",{"baseline":{"passed":False}})
        items=kg.recall(self.job,"next")
        self.assertLessEqual(len(kg.context(items,"analyst",400)),400)
        self.assertNotIn("Failed baseline",kg.context(items,"intake",1300))
        self.assertIn("Failed baseline",kg.context(items,"repair",1300))
        self.assertNotIn("private-value",kg.clean("token=private-value"))
        self.assertNotIn("two words",kg.clean('{"token": "two words"}'))

    def test_subdirectory_coordinates(self):
        self.job.memory_base="api/"
        kg.record_job(self.job,"one",{})
        full=self.job.model_copy(update=dict(memory_base="",focus="api/routers/assistant.py",
            files={"api/"+k:v for k,v in self.job.files.items()},links=[]))
        self.assertEqual(kg.recall(full,"two")[0]["paths"],["api/routers/assistant.py"])
        self.job.memory_base="other/"
        self.assertFalse(kg.recall(self.job,"three"))
