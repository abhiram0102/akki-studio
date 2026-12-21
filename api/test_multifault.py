import json
import unittest

from harness import multifault as m
from harness.state import Job


class MultiFault(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.source = """def lower(x):
    return x - 1

def upper(x):
    return x + 1
"""
        self.tests = """from bounds import lower, upper
def test_a(): assert lower(2)==2
def test_b(): assert upper(3)==3
def test_guard(): assert lower(1)<upper(2)
"""
        self.path = "bounds.py"
        self.job = Job(repo_id="bounds", focus="test_bounds.py", mode="eval", task_prompt="Respect inclusive endpoints",
                       files={self.path:self.source,"test_bounds.py":self.tests})
        self.ids = ["test_bounds.py::test_"+x for x in ("a","b","guard")]
        self.groups = m.groups(self.job,self.path,self.ids[:2])

    def test_selection_and_limits(self):
        self.assertEqual([g["symbols"] for g in self.groups],[["lower"],["upper"]])
        self.assertFalse(m.groups(self.job,self.path,self.ids[:1]))
        self.assertIsNone(m.packet(self.job,self.path,self.groups,20,{}))
        self.assertEqual(m.packet(self.job,self.path,self.groups,2048,{})[1].count("def lower"),1)

    def test_protected_and_unrelated_edits(self):
        for raw in ['{}','{"other":"return 1"}','{"lower":"pass"}','{"lower":"return ("}']:
            with self.assertRaises(ValueError):
                m.return_patch(self.job.files,self.path,self.groups,{},raw)
        with self.assertRaises(ValueError):
            m.rewrite(self.job.files,self.path,self.groups,{},"def extra(x):\n    return x")

    def test_variants_only_for_new_ratios(self):
        original = "def keep(a,b):\n    return a / b > 0.8\n"
        self.assertFalse(list(m.threshold_variants(original,original)))
        self.assertFalse(list(m.threshold_variants(original,original.replace("a / b","a"))))
        self.assertTrue(list(m.threshold_variants("pass",original)))

    async def test_retain_only_verified_progress(self):
        from harness.tools import run_trace_sandboxed
        old = (await run_trace_sandboxed(self.job,{}))["cases"]
        self.assertEqual(sum(status=="passed" for status in old.values()),1)
        partial,_ = m.return_patch(self.job.files,self.path,self.groups,{},json.dumps({"lower":"return x"}))
        updated = (await run_trace_sandboxed(self.job,partial))["cases"]
        pending = m.advance(old,updated,self.groups)
        self.assertEqual(pending,[self.groups[1]])
        regressed = dict(updated)
        regressed[self.ids[2]] = "incomplete"
        self.assertEqual(m.advance(old,regressed,self.groups),self.groups)
        del regressed[self.ids[2]]
        self.assertEqual(m.advance(old,regressed,self.groups),self.groups)
        merged,diff = m.return_patch(self.job.files,self.path,pending,partial,json.dumps({"upper":"return x"}))
        self.assertEqual(diff.count("+    return x"),2)
        self.assertTrue((await run_trace_sandboxed(self.job,merged))["passed"])

    async def test_local_threshold_reverification_updates_the_diff(self):
        from harness.nodes import nodes_for
        from harness.tools import run_trace_sandboxed
        self.job.files[self.path] = "def lower(x):\n    return x - 1\n\ndef upper(x):\n    return x + 1\n"
        self.job.files["test_bounds.py"] = """from bounds import lower, upper
def test_a(): assert lower(2)==2
def test_b(): assert upper(3)==3
def test_guard(): assert upper(2)==2
"""
        baseline = await run_trace_sandboxed(self.job,{},coverage=True)
        candidate = "def lower(x):\n    return x\n\ndef upper(x):\n    return x if x / 4 >= 0.7 else 0\n"
        result = await nodes_for(self.job)["sandbox_verify"]({
            "groups":self.groups, "baseline":baseline,"selected":[self.path],
            "changes":{self.path:candidate},"failure_history":[], "signatures":[], "proposed_diff":"initial"})
        self.assertTrue(result["verification"]["passed"])
        self.assertIn(">= 0.5",result["proposed_diff"])
        self.assertEqual(result["changes"][self.path],candidate.replace("0.7","0.5"))


    def test_filter_guard_scope_and_fallback(self):
        source = """def lower(rows):
    return [é for é in rows if é is not None]

def upper(rows):
    return {x for x in rows if x > 0}
"""
        sites = m.filter_sites(source,self.groups)
        self.assertIsNone(m.filter_packet(sites,"Include missing rows"))
        self.assertIn("for é in rows",m.filter_packet(sites,"Exclude duplicates"))
        path = self.path
        edits = json.dumps({"0":"é > 3","1":"x < 10"})
        changes,_ = m.filter_patch({path:source},path,sites,edits)
        self.assertIn("(é is not None) and (é > 3)",changes[path])
        self.assertIn("(x > 0) and (x < 10)",changes[path])
        for bad in ({"0":"True"}, {"0":"é > FAKE","1":"True"},
                    {"0":"(v := 1)","1":"True"}, {"0":"é\nreturn 2","1":"True"}):
            with self.assertRaises(ValueError):
                m.filter_patch({path:source},path,sites,json.dumps(bad))
        self.assertFalse(m.filter_sites(self.source,self.groups))

    def test_filter_packet_omits_test_and_function_bodies(self):
        source = """def lower(rows):
    return [label for label,n in rows.items() if n > 1]

def upper(texts):
    return [line for line in texts if len(line.split()) > 2]
"""
        sites = m.filter_sites(source,self.groups)
        packet = m.filter_packet(sites,"Skip rare labels and retain prose")
        self.assertIn("rows.items()",packet)
        self.assertIn("line.split()",packet)
        self.assertNotIn("def ",packet)
        self.assertNotIn("test_",packet)
