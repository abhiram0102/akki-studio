"""Run with python -m unittest discover -s api from the project root."""
import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient
from request_trace import install_request_trace


async def generate():
    yield b"one"
    await asyncio.sleep(0.001)
    yield b"two"


def make_client():
    app = FastAPI()
    install_request_trace(app, root=Path(__file__).parent)

    @app.get("/api/data")
    async def data(secret: str):
        return StreamingResponse(generate())

    @app.post("/api/echo")
    async def echo(request: Request):
        return {"length": len(await request.body())}

    return TestClient(app, base_url="http://localhost")


class RequestTraceTest(unittest.TestCase):
    def test_stream_and_separate_worker(self):
        with tempfile.TemporaryDirectory() as base, patch("tempfile.gettempdir", return_value=base):
            with make_client() as a, make_client() as b:
                url = "/api/data?secret=private-input"
                self.assertNotIn("x-studio-report", a.get(url).headers)
                headers = {"x-studio-trace": str(uuid4()), "sec-fetch-site": "same-origin"}
                response = a.get(url, headers=headers)
                self.assertEqual(response.content, b"onetwo")
                key = {"x-studio-report": response.headers["x-studio-report"]}
                path = "/api/studio-runtime-report"
                report = b.get(path, headers=key)
                self.assertNotIn("private-input", report.text)
                self.assertNotIn("onetwo", report.text)
                obj = report.json()
                self.assertTrue(obj["complete"])
                self.assertEqual((obj["size"], obj["chunks"]), (6, 2))
                kinds = {e["kind"] for e in obj["events"] if e["name"] == "generate"}
                self.assertTrue({"call", "suspend", "resume", "return"} <= kinds)
                self.assertEqual(a.get(path, headers=key).status_code, 404)
                headers["sec-fetch-site"] = "cross-site"
                self.assertNotIn("x-studio-report", a.get(url, headers=headers).headers)

    def test_counts_only_consumed_bytes(self):
        with tempfile.TemporaryDirectory() as base, patch("tempfile.gettempdir", return_value=base):
            with make_client() as client:
                headers = {"x-studio-trace": str(uuid4()), "sec-fetch-site": "same-origin"}
                response = client.post("/api/echo", headers=headers, content=b"private-value")
                self.assertEqual(response.json(), {"length": 13})
                report = client.get("/api/studio-runtime-report", headers={
                    "x-studio-report": response.headers["x-studio-report"]})
                self.assertEqual(report.json()["received"], 13)
                self.assertNotIn("private-value", report.text)
