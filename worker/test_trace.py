"""Independent instrumentation checks on temporary, synthetic source."""
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from trace_job import Recorder, execute


class TraceTests(unittest.TestCase):
    def test_branches(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryFile() as events:
            Path(tmp,'sample.py').write_text("""
def start(data):
    return data['n']
def left(n):
    return n+1
def right(n):
    return n*2
def join(a,b):
    return a-b
def choose(n):
    return left(n) if n>0 else right(n)
def rendezvous(n):
    gate.wait(timeout=3)
    return n
from threading import Barrier
gate=Barrier(2)
""")
            old=os.getcwd()
            os.chdir(tmp)
            sys.path.insert(0,tmp)
            try:
                rec=Recorder(events.fileno())
                execute([('sample',x) for x in ('start','left','right','join')],
                        [(0,1),(0,2),(2,3),(1,3)],{'n':6},rec)
                execute([('sample','choose')],[],[4],rec)
                events.seek(0)
                rows=[json.loads(line) for line in events]
                self.assertEqual([r['name'] for r in rows if r['kind']=='call'],
                                 ['start','left','right','join','choose','left'])
                self.assertEqual(rows[6]['args'],{'a':12,'b':7})
                self.assertEqual(rows[7]['value'],5)
                self.assertEqual(rows[9]['parent'],rows[8]['id'])
                self.assertEqual(rows[-1]['value'],5)
                self.assertTrue(rows[-1]['lines'])
                execute([('sample','rendezvous')]*2+[('sample','join')],
                        [(0,2),(1,2)],[5],rec,True)
                events.seek(0)
                parallel=[json.loads(line) for line in events][len(rows):]
                self.assertEqual(len({r['worker'] for r in parallel[:2]}),2)
                self.assertEqual(parallel[-1]['value'],0)
            finally:
                os.chdir(old)
                sys.path.pop(0)
                sys.modules.pop('sample',None)


if __name__=='__main__':
    unittest.main()
