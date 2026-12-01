"""The one place that talks to the network. Every adapter downloads through `Fetcher.get`.

Rules (TODO-26):
  - a generic User-Agent with the project name, no emails and no people's names;
  - at most one request per second, a 20 s timeout, 3 attempts with a growing pause;
  - the charset comes from the server or the page (FMI uses ISO-8859-2), never assumed to be UTF-8.
"""

import http.client
import json
import re
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit, urlunsplit

from .adapters.base import ImporterError

USER_AGENT = "StudyRoomFinder-schedule-import/0.2 (student project, UBB Cluj)"


class FetchError(ImporterError):
    """A page could not be downloaded. Never turned into an empty page or an empty timetable."""


@dataclass(frozen=True)
class Response:
    url: str
    content: bytes  # the bytes exactly as the server sent them
    charset: str | None  # from the Content-Type header, else from <meta>, else None (unknown)


_META_CHARSET = re.compile(rb"""<meta[^>]+charset\s*=\s*["']?\s*([A-Za-z0-9._:-]+)""", re.IGNORECASE)


def charset_from_header(content_type: str | None) -> str | None:
    m = re.search(r"charset\s*=\s*[\"']?([A-Za-z0-9._:-]+)", content_type or "", re.IGNORECASE)
    return m[1].lower() if m else None


def charset_from_meta(content: bytes) -> str | None:
    """Looks at the start of the page only, like a browser does."""
    m = _META_CHARSET.search(content[:4096])
    return m[1].decode("ascii").lower() if m else None


def to_uri(url: str) -> str:
    """FMI links have spaces and brackets ("226 (5-2).html"). Quote the path, keep what is
    already quoted."""
    parts = urlsplit(url)
    return urlunsplit(parts._replace(path=quote(parts.path, safe="/%:@!$&'()*+,;=-._~")))


def file_name(url: str) -> str:
    """The name a downloaded page is saved under with --save-raw: the last part of the path."""
    name = unquote(urlsplit(url).path.rsplit("/", 1)[-1]) or "index.html"
    return name.replace("\\", "_")


def post_json(url: str, payload: object, headers: dict[str, str], timeout: float = 20.0) -> object:
    """One JSON POST, for writing (e.g. the Supabase RPC of the room catalog). Not retried: a
    write that may have half-happened is reported, not repeated. The headers (they may hold a
    key) never appear in an error message."""
    request = urllib.request.Request(
        to_uri(url),
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={"User-Agent": USER_AGENT, "Content-Type": "application/json", "Accept": "application/json", **headers},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as resp:
            body = resp.read()
    except urllib.error.HTTPError as exc:
        detail = exc.read()[:500].decode("utf-8", "replace")
        raise FetchError(f"{url}: HTTP {exc.code}: {detail}") from None
    except (OSError, http.client.HTTPException) as exc:
        raise FetchError(f"{url}: {getattr(exc, 'reason', exc)}") from None
    return json.loads(body) if body.strip() else None


class Fetcher:
    min_interval = 1.0  # seconds between two requests: at most one request per second
    timeout = 20.0  # seconds
    attempts = 3
    backoff = 1.0  # pause after a failed attempt: 1 s, then 2 s

    def __init__(
        self,
        save_dir: Path | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ):
        self.save_dir = Path(save_dir) if save_dir else None
        self.sleep = sleep
        self.clock = clock
        self.requests = 0  # every HTTP request, retries included
        self.pages = 0  # pages downloaded successfully
        self._last: float | None = None

    def _wait_turn(self) -> None:
        if self._last is not None:
            left = self.min_interval - (self.clock() - self._last)
            if left > 0:
                self.sleep(left)
        self._last = self.clock()

    def _request(self, url: str) -> Response:
        self._wait_turn()
        self.requests += 1
        request = urllib.request.Request(to_uri(url), headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(request, timeout=self.timeout) as resp:
            content = resp.read()
            charset = charset_from_header(resp.headers.get("Content-Type")) or charset_from_meta(content)
            return Response(url=url, content=content, charset=charset)

    def get(self, url: str) -> Response:
        last_error = ""
        for attempt in range(1, self.attempts + 1):
            try:
                response = self._request(url)
                break
            except urllib.error.HTTPError as exc:
                last_error = f"HTTP {exc.code}"
                # 404, 403...: trying again will not help. 429 and 5xx may pass.
                if exc.code != 429 and exc.code < 500:
                    raise FetchError(f"{url}: {last_error}") from None
            except (OSError, http.client.HTTPException) as exc:  # timeouts, resets, DNS, cut-off bodies
                last_error = str(getattr(exc, "reason", exc))
            if attempt < self.attempts:
                self.sleep(self.backoff * 2 ** (attempt - 1))
        else:
            raise FetchError(f"{url}: failed after {self.attempts} attempts ({last_error})")

        self.pages += 1
        if self.save_dir:
            self.save_dir.mkdir(parents=True, exist_ok=True)
            (self.save_dir / file_name(url)).write_bytes(response.content)
        return response
