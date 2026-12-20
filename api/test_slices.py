"""Exercise graph retrieval against Studio's own Python sources."""
import unittest
from pathlib import Path

from harness.slices import symbol_slice, failure_excerpt
from harness.state import Job


class TestSlices(unittest.TestCase):
    def setUp(self):
        root=Path(__file__).parent
        self.job=Job(mode="eval",repo_id="studio",task_prompt="Check retrieval",
            files={p:(root/p).read_text("utf8") for p in ("harness/slices.py","test_slices.py")},
            focus="harness/slices.py:symbol_slice")
        self.cases={"test_slices.py::TestSlices::test_bound":"failed"}

    def test_bound(self):
        self.assertIsNone(symbol_slice(self.job,self.cases,20))
        paths,packet=symbol_slice(self.job,{},6200)
        self.assertLessEqual(len(packet.encode()),6200)
        self.assertEqual(paths,["harness/slices.py"])
        self.assertIn("def references(",packet)
        self.assertIn("def definitions(",packet)
        self.assertNotIn("def failure_excerpt(",packet)

    def test_unsupported(self):
        for focus in ("harness/slices.py","harness/slices.py:unknown"):
            self.job.focus=focus
            self.assertIsNone(symbol_slice(self.job,{},6000))

    def test_diagnostics(self):
        self.assertEqual(failure_excerpt("pytest header\nE   assert 3 == 4\nsummary"),"E   assert 3 == 4")
        self.assertEqual(failure_excerpt("worker timed out"),"worker timed out")

    def test_top_level_case(self):
        self.job.files["test_other.py"]=Path(__file__).read_text("utf8").split("class TestSlices")[0]+"\ndef test_contract():\n    assert callable(symbol_slice)\n"
        paths,text=symbol_slice(self.job,{"test_other.py::test_contract":"failed"},6500)
        self.assertIn("test_other.py",paths)
        self.assertEqual(text.count("def test_contract()"),1)
        self.assertIn("def references(",text)

    def test_symbol_renamed(self):
        self.job.focus="harness/slices.py:old_name"
        paths,packet=symbol_slice(self.job,{"test_slices.py::TestSlices::test_bound[10]":"failed"},6500)
        self.assertIn("def symbol_slice(",packet)
        self.assertIn("def test_bound(",packet)
        self.assertNotIn("def test_unsupported(",packet)
        self.assertIn("test_slices.py",paths)
