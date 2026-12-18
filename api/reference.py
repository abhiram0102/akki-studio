"""Bounded, read-only access to public reference material."""
from html.parser import HTMLParser
import re
from urllib.parse import urlsplit

from fastapi import HTTPException, Request
import httpx
from pydantic import BaseModel, Field

HOSTS = frozenset(("docs.python.org", "www.sqlite.org", "sqlite.org",
                   "developer.mozilla.org", "docs.pytest.org", "www.postgresql.org",
                   "docs.docker.com", "www.w3.org", "peps.python.org"))


class Lookup(BaseModel):
    url: str = Field(max_length=400)
    term: str = Field(default="", max_length=160)


class Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.hidden = False
        self.words = []

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.hidden = True

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.hidden = False

    def handle_data(self, data):
        if not self.hidden:
            self.words.append(data)


def public_reference(url):
    parts = urlsplit(url)
    if (parts.scheme != "https" or parts.netloc not in HOSTS or parts.query or
            not re.fullmatch(r"/[a-zA-Z0-9_./-]{0,310}", parts.path)):
        raise ValueError("Use an approved HTTPS documentation path without query strings")
    return "https://" + parts.netloc + parts.path


def install_reference(app, local_client):
    @app.post("/api/protected/reference")
    async def reference(body: Lookup, request: Request):
        await local_client(request)
        try:
            url = public_reference(body.url)
            async with httpx.AsyncClient(timeout=12, trust_env=False, follow_redirects=False) as client:
                async with client.stream("GET", url, headers={"Accept-Encoding": "identity"}) as page:
                    page.raise_for_status()
                    if "text/html" not in page.headers.get("content-type", ""):
                        raise ValueError()
                    buf = bytearray()
                    async for chunk in page.aiter_bytes(16384):
                        buf.extend(chunk)
                        if len(buf) >= 1500000:
                            break
            parser = Text()
            parser.feed(buf.decode("utf-8", "replace"))
            text = " ".join(" ".join(parser.words).split())
            hit = text.lower().find(body.term.lower())
            start = max(0, hit - 250)
            return {"url": url, "matched": hit >= 0, "excerpt": text[start:start+1800]}
        except (ValueError, httpx.HTTPError) as exc:
            raise HTTPException(422, "Unavailable or unsupported documentation URL. Use an approved HTTPS HTML page without redirects.") from exc
