import os
from routers import assistant, provider, benchmark, team, memory, workspace, relations
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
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


for router in (provider.router, assistant.router, benchmark.router, team.router, memory.router, workspace.router, relations.router):
    app.include_router(router, dependencies=[Depends(local_client)])


app.mount("/",StaticFiles(directory=os.getenv("STUDIO_PUBLIC") or os.path.join(os.path.dirname(__file__),"public"),html=True,check_dir=False))
