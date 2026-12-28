import os
import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

router = APIRouter()

# Transport budgets are in characters. Only a provider can report actual tokens.
PROMPT_LIMIT = min(262144, max(23500, int(os.getenv("MODEL_PROMPT_CHARS") or "23500")))
OUTPUT_LIMIT = min(65536, max(512, int(os.getenv("MODEL_OUTPUT_TOKENS") or "8192")))


@router.get("/api/protected/model-limits")
async def model_limits(request: Request):
    return {"characters": PROMPT_LIMIT, "output_tokens": None if os.getenv("MODEL_PROTOCOL") == "studio" else OUTPUT_LIMIT}


class Question(BaseModel):
    goal: str = Field(max_length=262144)
    action: bool = False


@router.post("/api/protected/assistant")
async def assistant(question: Question, request: Request):
    return await complete(question)


async def complete(question: Question, fast=False):
    if len(question.goal) > PROMPT_LIMIT:
        raise HTTPException(413, f"Configured provider limit is {PROMPT_LIMIT} prompt characters.")
    url=os.environ.get("MODEL_URL")
    model=os.environ.get("MODEL_NAME")
    alternate = fast and os.getenv("FAST_MODEL_URL") and os.getenv("FAST_MODEL_NAME")
    if alternate:
        url,model=os.environ["FAST_MODEL_URL"],os.environ["FAST_MODEL_NAME"]
    if not url or not model:
        raise HTTPException(503, "Set MODEL_URL and MODEL_NAME in Compose to enable the assistant.")
    token=os.environ.get("FAST_MODEL_KEY" if alternate else "MODEL_KEY")
    headers={"Authorization":"Bearer "+token} if token else {}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(230, connect=8),trust_env=False) as client:
            payload={
                "model":model,"messages":[{"role":"user","content":question.goal}],
                "stream":False,"max_tokens":OUTPUT_LIMIT}
            if question.action and os.getenv("MODEL_JSON") == "1":
                payload["response_format"] = {"type": "json_object"}
                payload["temperature"] = 0.1
            paired = not alternate and os.getenv("MODEL_PROTOCOL") == "studio"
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
            if r.status_code >= 500:
                raise HTTPException(502, f"Configured model server returned HTTP {r.status_code}. Check the inference service.")
            r.raise_for_status()
            data = r.json()
            if paired:
                if data.get("model") != model or not isinstance(data.get("answer"),str) or not data["answer"].strip():
                    raise HTTPException(502, "Expected model unavailable or returned no answer.")
                return {"model":model, "answer":data["answer"], "prompt_tokens":data.get("prompt_tokens"),"completion_tokens":data.get("completion_tokens")}
            usage = data.get("usage") or {}
            count = usage.get("prompt_tokens") if isinstance(usage, dict) else None
            answer = data["choices"][0]["message"]["content"]
            if not isinstance(answer,str) or not answer.strip() or data["choices"][0].get("finish_reason") == "length":
                raise HTTPException(502, "Model returned an empty or truncated answer. Try a smaller change.")
            return {"answer": answer, "model": model,
                    "completion_tokens":usage.get("completion_tokens") if isinstance(usage,dict) else None,
                    "prompt_tokens": count if type(count) is int and count >= 0 else None}
    except (httpx.ConnectError, httpx.ConnectTimeout):
        raise HTTPException(503, "Cannot reach the model server. Check its network, VPN and configured endpoint.")
    except (httpx.HTTPError,ValueError,KeyError,IndexError,TypeError,OSError):
        raise HTTPException(502,"Check the configured chat completions endpoint and model.")
