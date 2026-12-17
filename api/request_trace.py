"""Opt-in, metadata-only timing for same-origin development clients."""
from time import perf_counter
import re


def install_request_trace(app):
    @app.middleware("http")
    async def correlate(request, call_next):
        trace_id = request.headers.get("x-studio-trace", "")
        if not re.fullmatch(r"[a-f0-9-]{36}", trace_id):
            return await call_next(request)
        start = perf_counter()
        response = await call_next(request)
        route = request.scope.get("route")
        endpoint = request.scope.get("endpoint")
        if route and endpoint:
            response.headers["X-Studio-Trace"] = trace_id
            response.headers["X-Studio-Handler"] = (
                f"{endpoint.__module__}.{endpoint.__qualname__}"
            ).encode("ascii", "replace").decode()[:250]
            response.headers["X-Studio-Route"] = route.path.encode("ascii", "replace").decode()[:250]
            response.headers["X-Studio-Ms"] = f"{(perf_counter()-start)*1000:.2f}"
        return response
