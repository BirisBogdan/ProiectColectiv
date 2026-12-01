"""A fake FMI site on 127.0.0.1, so the download code runs for real but pytest never needs the
internet (TODO-26). The pages are the fixtures saved from the real site."""

import json
import threading
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

import pytest

from schedule_import.fetch import Fetcher

FIXTURES = Path(__file__).parent / "fixtures"
ISO = "ISO-8859-2"


def renamed(fixture: str, code: str) -> bytes:
    """A saved room page under another room code (the heading is where the code comes from)."""
    html = (FIXTURES / fixture).read_bytes()
    old = html.split(b"<h1>Orar: Sala ", 1)[1].split(b"</h1>", 1)[0]
    return html.replace(b"<h1>Orar: Sala " + old + b"</h1>", b"<h1>Orar: Sala " + code.encode() + b"</h1>")


@dataclass
class Page:
    body: bytes = b""
    status: int = 200
    content_type: str = "text/html"  # FMI sends no charset in the header; the page declares it


@dataclass
class FakeSite:
    base: str  # http://127.0.0.1:<port>/files/orar/2026-1/
    pages: dict[str, Page | list[Page]] = field(default_factory=dict)  # path -> page, or one page per request
    requests: list[tuple[str, str]] = field(default_factory=list)  # (path, User-Agent)
    posts: list[dict] = field(default_factory=list)  # {"path", "headers", "body"} of every POST

    def add(self, path: str, page: Page | list[Page]) -> None:
        self.pages["/files/orar/2026-1/" + path] = page

    def paths(self) -> list[str]:
        return [p.removeprefix("/files/orar/2026-1/") for p, _ in self.requests]


def fmi_semester(site: FakeSite) -> None:
    """The semester as on the real site: index, legend and the room pages it links to."""
    site.add("sali/index.html", Page((FIXTURES / "index-sample.html").read_bytes()))
    site.add("sali/legenda.html", Page((FIXTURES / "legenda-sample.html").read_bytes()))
    site.add("sali/C310.html", Page((FIXTURES / "C310.html").read_bytes()))
    site.add("sali/5-I.html", Page((FIXTURES / "5-I.html").read_bytes()))
    site.add("sali/Virtual.html", Page((FIXTURES / "Virtual.html").read_bytes()))
    site.add("sali/226 (5-2).html", Page(renamed("Virtual.html", "226 (5/2)")))
    site.add("sali/L404.html", Page(renamed("Virtual.html", "L404")))
    site.add("sali/DC401.html", Page(renamed("C310.html", "DC401")))
    site.add("sali/DC509.html", Page(renamed("5-I.html", "DC509")))


@pytest.fixture
def site(monkeypatch):
    # a proxy from the environment must not get between the tests and 127.0.0.1
    for var in ("http_proxy", "HTTP_PROXY", "https_proxy", "HTTPS_PROXY", "all_proxy", "ALL_PROXY"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("no_proxy", "127.0.0.1,localhost")

    state: dict = {}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):  # the name is fixed by http.server
            fake: FakeSite = state["site"]
            path = unquote(urlsplit(self.path).path)
            fake.requests.append((path, self.headers.get("User-Agent", "")))
            page = fake.pages.get(path, Page(b"<h1>Not Found</h1>", status=404))
            if isinstance(page, list):
                page = page.pop(0) if len(page) > 1 else page[0]
            self.send_response(page.status)
            self.send_header("Content-Type", page.content_type)
            self.send_header("Content-Length", str(len(page.body)))
            self.end_headers()
            self.wfile.write(page.body)

        def do_POST(self):  # the name is fixed by http.server
            fake: FakeSite = state["site"]
            path = unquote(urlsplit(self.path).path)
            body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            fake.posts.append({"path": path, "headers": {k.lower(): v for k, v in self.headers.items()}, "body": json.loads(body or b"null")})
            page = fake.pages.get(path, Page(b'{"message": "not found"}', status=404))
            if isinstance(page, list):
                page = page.pop(0) if len(page) > 1 else page[0]
            self.send_response(page.status)
            self.send_header("Content-Type", page.content_type)
            self.send_header("Content-Length", str(len(page.body)))
            self.end_headers()
            self.wfile.write(page.body)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    state["site"] = FakeSite(base=f"http://127.0.0.1:{server.server_port}/files/orar/2026-1/")
    thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
    thread.start()
    yield state["site"]
    server.shutdown()
    server.server_close()


@pytest.fixture
def fast_fetcher(monkeypatch):
    """A Fetcher that does not really wait: the pauses are recorded instead of slept."""
    pauses: list[float] = []
    monkeypatch.setattr(Fetcher, "min_interval", 0.0)

    def make(**kwargs) -> Fetcher:
        fetcher = Fetcher(sleep=pauses.append, **kwargs)
        fetcher.pauses = pauses
        return fetcher

    return make
