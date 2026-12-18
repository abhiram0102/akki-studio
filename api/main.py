import os
import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel, Field
from request_trace import install_request_trace
from python_studio import install_python

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
install_request_trace(app, root=os.path.dirname(os.path.abspath(__file__)))
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost","127.0.0.1"])


async def local_client(request: Request):
    if request.headers.get("x-studio-client") != "1":
        raise HTTPException(403, "Open the local Studio UI.")
    origin=request.headers.get("origin")
    if origin and origin != "http://"+request.headers.get("host",""):
        raise HTTPException(403, "Same-origin requests only.")


install_python(app,local_client)


class Question(BaseModel):
    goal: str = Field(max_length=12000)


@app.post("/api/protected/assistant")
async def assistant(question: Question, request: Request):
    await local_client(request)
    url=os.environ.get("MODEL_URL")
    model=os.environ.get("MODEL_NAME")
    if not url or not model:
        raise HTTPException(503, "Set MODEL_URL and MODEL_NAME in Compose to enable the assistant.")
    token=os.environ.get("MODEL_KEY")
    headers={"Authorization":"Bearer "+token} if token else {}
    try:
        async with httpx.AsyncClient(timeout=100,trust_env=False) as client:
            r=await client.post(url,headers=headers,json={
                "model":model,"messages":[{"role":"user","content":question.goal}],
                "stream":False,"max_tokens":1500})
            r.raise_for_status()
            data = r.json()
            usage = data.get("usage") or {}
            count = usage.get("prompt_tokens") if isinstance(usage, dict) else None
            return {"answer": data["choices"][0]["message"]["content"],
                    "prompt_tokens": count if type(count) is int and count >= 0 else None}
    except (httpx.HTTPError,ValueError,KeyError,IndexError,TypeError):
        raise HTTPException(502,"Check the configured chat completions endpoint and model.")


app.mount("/",StaticFiles(directory="public",html=True))
