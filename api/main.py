import os
import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel, Field
from request_trace import install_request_trace
from python_studio import install_python
from reference import install_reference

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
install_reference(app,local_client)


# Transport budgets are in characters. Only a provider can report actual tokens.
PROMPT_LIMIT = min(262144, max(23500, int(os.getenv("MODEL_PROMPT_CHARS") or "23500")))
OUTPUT_LIMIT = min(65536, max(512, int(os.getenv("MODEL_OUTPUT_TOKENS") or "8192")))


@app.get("/api/protected/model-limits")
async def model_limits(request: Request):
    await local_client(request)
    return {"characters": PROMPT_LIMIT, "output_tokens": None if os.getenv("MODEL_PROTOCOL") == "studio" else OUTPUT_LIMIT}


class Question(BaseModel):
    goal: str = Field(max_length=262144)
    action: bool = False


@app.post("/api/protected/assistant")
async def assistant(question: Question, request: Request):
    await local_client(request)
    if len(question.goal) > PROMPT_LIMIT:
        raise HTTPException(413, f"Configured provider limit is {PROMPT_LIMIT} prompt characters.")
    url=os.environ.get("MODEL_URL")
    model=os.environ.get("MODEL_NAME")
    if not url or not model:
        raise HTTPException(503, "Set MODEL_URL and MODEL_NAME in Compose to enable the assistant.")
    token=os.environ.get("MODEL_KEY")
    headers={"Authorization":"Bearer "+token} if token else {}
    try:
        async with httpx.AsyncClient(timeout=230,trust_env=False) as client:
            payload={
                "model":model,"messages":[{"role":"user","content":question.goal}],
                "stream":False,"max_tokens":OUTPUT_LIMIT}
            if question.action and os.getenv("MODEL_JSON") == "1":
                payload["response_format"] = {"type": "json_object"}
                payload["temperature"] = 0.1
            paired = os.getenv("MODEL_PROTOCOL") == "studio"
            if paired:
                payload = {"goal":question.goal}
                header_file = os.environ.get("MODEL_HEADERS_FILE")
                if header_file:
                    import json
                    with open(header_file, encoding="utf8") as f:
                        headers.update(json.load(f))
            r=await client.post(url,headers=headers,json=payload)
            if r.status_code in (413, 422):
                raise HTTPException(502, "Model rejected the request. Check its input limit and message format.")
            r.raise_for_status()
            data = r.json()
            if paired:
                if data.get("model") != model or not isinstance(data.get("answer"),str) or not data["answer"].strip():
                    raise HTTPException(502, "Expected model unavailable or returned no answer.")
                return {"model":model, "answer":data["answer"], "prompt_tokens":data.get("prompt_tokens")}
            usage = data.get("usage") or {}
            count = usage.get("prompt_tokens") if isinstance(usage, dict) else None
            answer = data["choices"][0]["message"]["content"]
            if not isinstance(answer,str) or not answer.strip() or data["choices"][0].get("finish_reason") == "length":
                raise HTTPException(502, "Model returned an empty or truncated answer. Try a smaller change.")
            return {"answer": answer, "model": model,
                    "prompt_tokens": count if type(count) is int and count >= 0 else None}
    except (httpx.HTTPError,ValueError,KeyError,IndexError,TypeError,OSError):
        raise HTTPException(502,"Check the configured chat completions endpoint and model.")


app.mount("/",StaticFiles(directory="public",html=True))
