import unittest
from graphlib import CycleError
from harness.supervisor import Design, TeamJob, ordered, difference, validate_test


class Contracts(unittest.TestCase):
    def setUp(self):
        self.job=TeamJob(repo_id="studio",mode="Build",focus="service.py",
                         files={"service.py":"","test_existing.py":""},task_prompt="Validate input")
        self.plan=Design(approach="Check boundaries",checks=["pytest"],risks=[],files=[
            dict(owner="tests",purpose="exercise input",path="test_input.py",needs=["service.py"]),
            dict(owner="backend",purpose="parse input",path="service.py")])

    def test_dependency_order(self):
        self.assertEqual([f["path"] for f in ordered(self.plan,self.job)["files"]],
                         ["service.py","test_input.py"])

    def test_cycle(self):
        self.plan.files[1].needs=["test_input.py"]
        with self.assertRaises(CycleError):
            ordered(self.plan,self.job)

    def test_protected_files(self):
        for path in ["test_existing.py","../test_escape.py",".git/test_secret.py","test/input.py/../file.py"]:
            self.plan.files[0].path=path
            with self.assertRaises(ValueError):
                ordered(self.plan,self.job)

    def test_unresolved_dependency(self):
        self.plan.files[0].needs=["missing.py"]
        with self.assertRaises(ValueError):
            ordered(self.plan,self.job)

    def test_review_includes_additions(self):
        diff=difference(self.job.files,{"new.py":"import csv\n"})
        self.assertIn("+++ b/new.py",diff)
        self.assertIn("+import csv",diff)

    def test_duplicate_implementation(self):
        with self.assertRaisesRegex(ValueError,"redefines"):
            validate_test("test_ledger.py","def validate_csv(text): pass",{"main.py":"def validate_csv(text): pass"})
        validate_test("test_ledger.py","from main import validate_csv",{"main.py":"def validate_csv(text): pass"})

    def test_file_owner_cannot_replace_code_with_tests(self):
        from harness.supervisor import validate_owner
        source="def resolve(pairs): return sorted(pairs)"
        with self.assertRaisesRegex(ValueError,"Test definitions"):
            validate_owner("identity.py",source+"\ndef test_pairs(): assert resolve([])==[]",source)
        validate_owner("identity.py",source,source)

    def test_fenced_brief_extra_answer(self):
        from harness.agents import TaskBrief,CriticVerdict,parse
        brief=TaskBrief(goal="Explain this module",clarity_score=1,
                        success_criteria=["Cite source"],subtask_plan=["Inspect source"])
        fence=chr(96)*3
        raw=fence+"json\n"+brief.model_dump_json()+"\n"+fence+"\nUNKNOWN"
        self.assertEqual(parse(raw,TaskBrief),brief)
        with self.assertRaises(ValueError):
            parse(raw+raw,TaskBrief)
        verdict=CriticVerdict(verdict="block",critique="Needs tests")
        with self.assertRaises(ValueError):
            parse(fence+"json\n"+verdict.model_dump_json()+"\n"+fence+"\nUNKNOWN",CriticVerdict)
