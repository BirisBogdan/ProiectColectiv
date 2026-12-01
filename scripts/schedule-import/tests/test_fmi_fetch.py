"""FmiAdapter.fetch() against a fake FMI site on 127.0.0.1 (see conftest.py). No internet."""

from datetime import date

import pytest
from conftest import FIXTURES, Page, fmi_semester

from schedule_import.adapters.base import ParseError
from schedule_import.adapters.fmi import (
    FmiAdapter,
    default_semester_url,
    in_buildings,
    parse_room_page,
    room_links,
    room_locations,
)
from schedule_import.fetch import FetchError

INDEX_URL = "https://www.cs.ubbcluj.ro/files/orar/2026-1/sali/index.html"
ALL_ROOMS = ["226 (5-2).html", "5-I.html", "C310.html", "L404.html", "Virtual.html", "DC401.html", "DC509.html"]


def adapter(site, fetcher, **kwargs) -> FmiAdapter:
    return FmiAdapter(semester_url=site.base, fetcher=fetcher, **kwargs)


# --- the index ----------------------------------------------------------------------------------


def test_index_links_are_made_absolute_in_page_order():
    links = room_links((FIXTURES / "index-sample.html").read_bytes(), INDEX_URL)
    assert links == ["https://www.cs.ubbcluj.ro/files/orar/2026-1/sali/" + n for n in ALL_ROOMS]


def test_index_skips_the_legend_other_folders_and_duplicates():
    html = (
        b'<a href="legenda.html">Legenda</a><a href="../tabelar/I1.html">I1</a>'
        b'<a href="https://altundeva.ro/x.html">x</a><a href="C310.html">C310</a>'
        b'<a href="C310.html#top">C310</a><a href="style.css">css</a>'
    )
    assert room_links(html, INDEX_URL) == ["https://www.cs.ubbcluj.ro/files/orar/2026-1/sali/C310.html"]


def test_an_index_without_room_links_raises():
    with pytest.raises(ParseError, match="no links to room pages"):
        room_links(b"<html><body>Pagina in lucru</body></html>", INDEX_URL)


# --- the whole download -------------------------------------------------------------------------


def test_downloads_the_index_then_every_room_page(site, fast_fetcher):
    fmi_semester(site)
    fmi = adapter(site, fast_fetcher())
    pages = fmi.fetch()
    assert site.paths() == ["sali/index.html"] + ["sali/" + n for n in ALL_ROOMS]
    assert [p.name for p in pages] == [site.base + "sali/" + n for n in ALL_ROOMS]
    assert fmi.fetcher.pages == 1 + len(ALL_ROOMS)


def test_downloaded_pages_parse_exactly_like_the_saved_ones(site, fast_fetcher):
    fmi_semester(site)
    fmi = adapter(site, fast_fetcher())
    rows = fmi.parse(fmi.fetch())
    by_room: dict[str, int] = {}
    for r in rows:
        by_room[r.room_code] = by_room.get(r.room_code, 0) + 1
    assert by_room == {"226 (5/2)": 13, "5/I": 68, "C310": 59, "L404": 13, "Virtual": 13, "DC401": 59, "DC509": 68}
    c310 = [r for r in rows if r.room_code == "C310"]
    assert c310 == parse_room_page((FIXTURES / "C310.html").read_bytes())


def test_a_room_page_that_gives_404_stops_the_import(site, fast_fetcher):
    fmi_semester(site)
    del site.pages["/files/orar/2026-1/sali/DC401.html"]
    with pytest.raises(FetchError, match=r"DC401\.html: HTTP 404"):
        adapter(site, fast_fetcher()).fetch()


def test_a_semester_that_does_not_exist_is_a_clear_error(site, fast_fetcher):
    with pytest.raises(FetchError, match=r"sali/index\.html: HTTP 404"):
        adapter(site, fast_fetcher()).fetch()


def test_the_semester_address_may_come_without_the_final_slash(site, fast_fetcher):
    fmi_semester(site)
    fmi = FmiAdapter(semester_url=site.base.rstrip("/"), fetcher=fast_fetcher())
    assert len(fmi.fetch()) == len(ALL_ROOMS)


# --- only some buildings (--building) -----------------------------------------------------------


def test_the_legend_gives_each_room_its_location():
    locations = room_locations((FIXTURES / "legenda-sample.html").read_bytes(), INDEX_URL)
    base = "https://www.cs.ubbcluj.ro/files/orar/2026-1/sali/"
    assert locations[base + "226 (5-2).html"].startswith("Facultatea de Fizica")
    assert locations[base + "DC401.html"] == "Univ Dimitrie Cantemir, etaj 4 (str. Teodor Mihali nr. 56)"
    assert base + "DPPD-306.html" in locations  # a room the index does not link to is still read


def test_only_fsega_and_dimitrie_cantemir(site, fast_fetcher):
    fmi_semester(site)
    fmi = adapter(site, fast_fetcher(), buildings=["fsega", "dc"])
    rows = fmi.parse(fmi.fetch())
    assert site.paths() == [
        "sali/index.html",
        "sali/legenda.html",
        "sali/C310.html",
        "sali/L404.html",
        "sali/DC401.html",
        "sali/DC509.html",
    ]
    assert {r.room_code for r in rows} == {"C310", "L404", "DC401", "DC509"}


def test_only_one_building(site, fast_fetcher):
    fmi_semester(site)
    pages = adapter(site, fast_fetcher(), buildings=["dc"]).fetch()
    assert [p.name.rsplit("/", 1)[1] for p in pages] == ["DC401.html", "DC509.html"]


def test_a_building_missing_from_the_legend_raises_instead_of_importing_nothing():
    links = ["http://x/sali/C310.html"]
    with pytest.raises(ParseError, match="'dc'"):
        in_buildings(links, {"http://x/sali/C310.html": "Cladirea FSEGA, etaj 3"}, ["fsega", "dc"])


def test_a_room_missing_from_the_legend_is_left_out_of_a_building():
    links = ["http://x/sali/C310.html", "http://x/sali/NOU.html"]
    assert in_buildings(links, {"http://x/sali/C310.html": "Cladirea FSEGA"}, ["fsega"]) == links[:1]


def test_an_unknown_building_is_refused():
    with pytest.raises(ValueError, match="unknown buildings"):
        FmiAdapter(buildings=["mathematica"])


# --- charset ------------------------------------------------------------------------------------


def test_a_charset_sent_by_the_server_wins_over_the_page(site, fast_fetcher):
    # the page says ISO-8859-2 but the server sends UTF-8 bytes and says so in the header
    html = (
        '<html><head><META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=ISO-8859-2"></head>'
        "<body><h1>Orar: Sala DC401</h1><table><tr><th>Ziua</th><th>Orele</th><th>Frecventa</th>"
        "<th>Anul</th><th>Formatia</th><th>Tipul</th><th>Disciplina</th><th>Cadrul didactic</th></tr>"
        "<tr><td>Marți</td><td>8-10</td><td>&nbsp;</td><td>1</td><td>911</td><td>Curs</td>"
        "<td>Gândire computațională</td><td>X</td></tr></table></body></html>"
    )
    site.add("sali/index.html", Page(b'<a href="DC401.html">DC401</a>'))
    site.add("sali/DC401.html", Page(html.encode("utf-8"), content_type="text/html; charset=utf-8"))
    fmi = adapter(site, fast_fetcher())
    (row,) = fmi.parse(fmi.fetch())
    assert (row.day, row.subject) == (2, "Gândire computațională")


def test_the_iso_8859_2_of_the_fmi_pages_is_read_from_the_page(site, fast_fetcher):
    html = (
        '<html><head><META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=ISO-8859-2"></head>'
        "<body><h1>Orar: Sala C310</h1><table><tr><th>Ziua</th><th>Orele</th><th>Frecventa</th>"
        "<th>Anul</th><th>Formatia</th><th>Tipul</th><th>Disciplina</th><th>Cadrul didactic</th></tr>"
        "<tr><td>Luni</td><td>8-10</td><td>&nbsp;</td><td>1</td><td>911</td><td>Curs</td>"
        "<td>Bazele ştiinţei</td><td>X</td></tr></table></body></html>"
    )
    site.add("sali/index.html", Page(b'<a href="C310.html">C310</a>'))
    site.add("sali/C310.html", Page(html.encode("iso-8859-2")))  # no charset in the header, as on FMI
    fmi = adapter(site, fast_fetcher())
    (row,) = fmi.parse(fmi.fetch())
    assert row.subject == "Bazele ştiinţei"


# --- the semester address -----------------------------------------------------------------------


@pytest.mark.parametrize(
    "today, folder",
    [
        (date(2026, 9, 15), "2026-1"),
        (date(2026, 12, 1), "2026-1"),
        (date(2027, 1, 20), "2026-1"),
        (date(2027, 2, 1), "2026-2"),
        (date(2027, 6, 30), "2026-2"),
        (date(2027, 8, 31), "2026-2"),
    ],
)
def test_default_semester_url(today, folder):
    assert default_semester_url(today) == f"https://www.cs.ubbcluj.ro/files/orar/{folder}/"


def test_from_files_never_touches_the_network(fast_fetcher):
    fetcher = fast_fetcher()
    fmi = FmiAdapter(from_files=[FIXTURES / "C310.html"], fetcher=fetcher)
    assert len(fmi.parse(fmi.fetch())) == 59
    assert fetcher.requests == 0
