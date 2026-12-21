import unittest
from fastapi import HTTPException
from routers.relations import verify


class RelationEvidence(unittest.TestCase):
    def test_only_supplied_ids_are_allowed(self):
        state = {"candidates": [{}, {}], "attempts": 1}
        for answer in ("[-1]", "[2]", "[true]", '["1"]', "not JSON", "{}"):
            state["response"] = {"answer": answer}
            self.assertEqual(verify(state), {})
            with self.assertRaises(HTTPException):
                verify({**state, "attempts": 2})
        state["response"] = {"answer": "[1, 1, 0]"}
        self.assertEqual(verify(state)["selected"], [1, 0])
        state["response"] = {"answer": "[]"}
        self.assertEqual(verify(state)["selected"], [])
