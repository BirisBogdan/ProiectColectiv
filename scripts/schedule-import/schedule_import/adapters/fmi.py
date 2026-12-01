"""FMI adapter. Everything specific to the FMI timetable format lives in this file.

Format (https://www.cs.ubbcluj.ro/files/orar/<semester>/sali/<room>.html), one page per room:
  <h1>Orar: Sala C310</h1>
  a table with the header: Ziua | Orele | Frecventa | Anul | Formatia | Tipul | Disciplina | Cadrul didactic
  - Ziua: "Luni", "Marti", "Miercuri", "Joi", "Vineri" (no diacritics)
  - Orele: "8-10", "19-20" (hours, no minutes)
  - Frecventa: empty (&nbsp;) = every week, "sapt. 1" / "sapt. 2" = alternating weeks
  - most cells hold a link; the text is inside the <a>

Download (TODO-26), from <semester>/sali/:
  - index.html: a table whose cells link to the room pages, relative and not URL-encoded
    ("C310.html", "5-I.html", "226 (5-2).html")
  - legenda.html: a two-column table, Sala (link to the room page) | Localizarea (building, floor,
    address). Used only to keep the rooms of some buildings (--building).
"""

import re
import unicodedata
from collections.abc import Sequence
from datetime import UTC, date, datetime
from pathlib import Path
from typing import TYPE_CHECKING
from urllib.parse import unquote, urljoin, urlsplit

from bs4 import BeautifulSoup

from ..models import Parity, ScheduleRow
from .base import Adapter, ParseError, RawPage

if TYPE_CHECKING:  # fetch.py imports adapters.base, so the real import waits until it is needed
    from ..fetch import Fetcher

DAYS = {"luni": 1, "marti": 2, "miercuri": 3, "joi": 4, "vineri": 5, "sambata": 6, "duminica": 7}

# header text (lowercase, no diacritics) -> field name. Found by name, not by position.
COLUMNS = {
    "ziua": "day",
    "orele": "hours",
    "frecventa": "frequency",
    "anul": "year",
    "formatia": "group",
    "tipul": "kind",
    "disciplina": "subject",
    "cadrul didactic": "teacher",
}

# The timetables of all semesters live under this address, one folder per semester ("2026-1").
TIMETABLE_ROOT = "https://www.cs.ubbcluj.ro/files/orar/"

# --building <key> -> text that the Localizarea column of legenda.html contains for that
# building (lowercase, no diacritics). The FMI rooms of the FSEGA building are FMI classes there,
# not the FSEGA timetable (that one is backlog #28).
BUILDINGS = {
    "fsega": "cladirea fsega",  # str. Teodor Mihali 58-60: C036, C310, ..., L439, S01
    "dc": "dimitrie cantemir",  # Univ. Dimitrie Cantemir, str. Teodor Mihali 56: DC401..DC509
}


def default_semester_url(today: date) -> str:
    """The folder of the current semester, worked out from the date, so the address is not a
    constant in the code. FMI names the folders <first year of the academic year>-<semester>:
    2026-1 is 2026/2027 semester I. From February on we point at semester II: its timetable is
    published before it starts, and the winter session has no classes. Override with --url."""
    if today.month >= 9:
        return f"{TIMETABLE_ROOT}{today.year}-1/"
    if today.month == 1:
        return f"{TIMETABLE_ROOT}{today.year - 1}-1/"
    return f"{TIMETABLE_ROOT}{today.year - 1}-2/"


def _ascii_lower(text: str) -> str:
    stripped = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))
    return stripped.lower()


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("\xa0", " ")).strip()


def parse_day(value: str) -> int:
    key = _ascii_lower(_clean(value))
    if key not in DAYS:
        raise ParseError(f"unknown day {value!r}")
    return DAYS[key]


def parse_hours(value: str) -> tuple[str, str]:
    """'8-10' -> ('08:00', '10:00'). Also accepts '8:30-10:00' and an en dash."""
    m = re.fullmatch(r"\s*(\d{1,2})(?::(\d{2}))?\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?\s*", value)
    if not m:
        raise ParseError(f"unknown hours {value!r}")
    h1, m1, h2, m2 = int(m[1]), int(m[2] or 0), int(m[3]), int(m[4] or 0)
    if m1 > 59 or m2 > 59 or not (h1 * 60 + m1 < h2 * 60 + m2 <= 24 * 60):
        raise ParseError(f"invalid hours {value!r}")
    return f"{h1:02d}:{m1:02d}", f"{h2:02d}:{m2:02d}"


def parse_parity(value: str) -> Parity:
    key = _ascii_lower(_clean(value))
    if not key:
        return "all"
    m = re.fullmatch(r"sapt\.?\s*([12])", key)
    if not m:
        raise ParseError(f"unknown frequency {value!r}")
    return "odd" if m[1] == "1" else "even"


def _room_code(soup: BeautifulSoup) -> str:
    h1 = soup.find("h1")
    m = re.fullmatch(r"Orar:\s*Sala\s+(.+)", _clean(h1.get_text())) if h1 else None
    if not m:
        raise ParseError('room code not found (expected a heading like "Orar: Sala C310")')
    return m[1].strip()


def _find_table(soup: BeautifulSoup):
    for table in soup.find_all("table"):
        for tr in table.find_all("tr"):
            names = [_ascii_lower(_clean(c.get_text())) for c in tr.find_all(["th", "td"])]
            if "ziua" in names and "orele" in names:
                missing = sorted(set(COLUMNS) - set(names))
                if missing:
                    raise ParseError(f"timetable header is missing the columns {missing}")
                return table, tr, {i: COLUMNS[n] for i, n in enumerate(names) if n in COLUMNS}
    raise ParseError("timetable table not found (no table with the columns Ziua and Orele)")


def _soup(content: bytes | str, encoding: str | None = None) -> BeautifulSoup:
    """Given bytes, BeautifulSoup reads the charset the page declares. A charset sent by the
    server wins over the page's own <meta>, as in a browser."""
    if encoding and isinstance(content, bytes):
        return BeautifulSoup(content, "html.parser", from_encoding=encoding)
    return BeautifulSoup(content, "html.parser")


def parse_room_page(content: bytes | str, source: str = "", encoding: str | None = None) -> list[ScheduleRow]:
    """Parse one room page. Any row that cannot be read raises: a half-read timetable is worse
    than a failed import, because a failed import keeps the last good one."""
    label = source or "page"
    try:
        soup = _soup(content, encoding)
        room = _room_code(soup)
        table, header, columns = _find_table(soup)
    except ParseError as exc:
        raise ParseError(f"{label}: {exc}") from None

    rows: list[ScheduleRow] = []
    after_header = False
    for tr in table.find_all("tr"):
        if tr is header:
            after_header = True
            continue
        cells = tr.find_all("td")
        if not after_header or not cells:
            continue
        if len(cells) <= max(columns):
            raise ParseError(f"{label} ({room}): a row has {len(cells)} cells, expected {len(columns)}")
        raw = {field: _clean(cells[i].get_text()) for i, field in columns.items()}
        try:
            start, end = parse_hours(raw["hours"])
            rows.append(
                ScheduleRow(
                    room_code=room,
                    day=parse_day(raw["day"]),
                    start=start,
                    end=end,
                    subject=raw["subject"],
                    group=raw["group"],
                    parity=parse_parity(raw["frequency"]),
                )
            )
        except ParseError as exc:
            raise ParseError(f"{label} ({room}): {exc} in the row {list(raw.values())}") from None
    return rows


def _same_folder(url: str, base: str) -> bool:
    folder = base.rsplit("/", 1)[0] + "/"
    return url.startswith(folder) and "/" not in url[len(folder) :]


def room_links(content: bytes | str, index_url: str, encoding: str | None = None) -> list[str]:
    """Absolute addresses of the room pages linked from sali/index.html, in page order."""
    soup = _soup(content, encoding)
    skip = {"index.html", "legenda.html"}
    links: list[str] = []
    for a in soup.find_all("a", href=True):
        # unquoted, so "226%20(5-2).html" and "226 (5-2).html" are the same room
        url = unquote(urljoin(index_url, a["href"].strip()).split("#", 1)[0])
        name = urlsplit(url).path.rsplit("/", 1)[-1]
        is_room = name.lower().endswith(".html") and name.lower() not in skip and _same_folder(url, index_url)
        if is_room and url not in links:
            links.append(url)
    if not links:
        raise ParseError(f"{index_url}: no links to room pages found (has the index format changed?)")
    return links


def room_locations(content: bytes | str, legend_url: str, encoding: str | None = None) -> dict[str, str]:
    """sali/legenda.html -> {absolute address of the room page: location text}."""
    soup = _soup(content, encoding)
    locations: dict[str, str] = {}
    for tr in soup.find_all("tr"):
        cells = tr.find_all("td")
        if len(cells) < 2:
            continue
        a = cells[0].find("a", href=True)
        if a:
            locations[unquote(urljoin(legend_url, a["href"].strip()))] = _clean(cells[1].get_text())
    if not locations:
        raise ParseError(f"{legend_url}: no rooms found in the legend (has its format changed?)")
    return locations


def in_buildings(links: list[str], locations: dict[str, str], buildings: Sequence[str]) -> list[str]:
    """Keep the room pages whose legend location names one of the buildings. A building with no
    room at all is an error: it means the legend changed, not that the building is empty."""
    kept: list[str] = []
    for key in buildings:
        needle = BUILDINGS[key]
        found = [u for u in links if needle in _ascii_lower(locations.get(u, ""))]
        if not found:
            raise ParseError(f"no room of the building {key!r} found in the legend (looked for {needle!r})")
        kept += [u for u in found if u not in kept]
    return [u for u in links if u in kept]  # keep the order of the index


class FmiAdapter(Adapter):
    faculty = "fmi"

    def __init__(
        self,
        from_files: Sequence[Path] = (),
        semester_url: str | None = None,
        buildings: Sequence[str] = (),
        fetcher: "Fetcher | None" = None,
        today: date | None = None,
    ):
        self.from_files = [Path(p) for p in from_files]
        unknown = sorted(set(buildings) - set(BUILDINGS))
        if unknown:
            raise ValueError(f"unknown buildings {unknown}, known: {sorted(BUILDINGS)}")
        self.buildings = list(buildings)
        url = semester_url or default_semester_url(today or datetime.now(UTC).date())  # month precision is enough
        self.semester_url = url if url.endswith("/") else url + "/"
        if fetcher is None:
            from ..fetch import Fetcher

            fetcher = Fetcher()
        self.fetcher = fetcher

    def fetch(self) -> list[RawPage]:
        if self.from_files:
            return [RawPage(str(p), p.read_bytes()) for p in self.from_files]

        index_url = urljoin(self.semester_url, "sali/index.html")
        index = self.fetcher.get(index_url)
        links = room_links(index.content, index_url, index.charset)
        if self.buildings:
            legend_url = urljoin(self.semester_url, "sali/legenda.html")
            legend = self.fetcher.get(legend_url)
            links = in_buildings(links, room_locations(legend.content, legend_url, legend.charset), self.buildings)

        pages: list[RawPage] = []
        for url in links:
            page = self.fetcher.get(url)  # a 404 raises FetchError: never a room without its timetable
            pages.append(RawPage(url, page.content, page.charset))
        return pages

    def parse(self, raw: list[RawPage]) -> list[ScheduleRow]:
        rows: list[ScheduleRow] = []
        for page in raw:
            rows += parse_room_page(page.content, source=page.name, encoding=page.encoding)
        return rows
