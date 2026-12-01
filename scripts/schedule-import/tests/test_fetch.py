"""schedule_import/fetch.py against a fake site on 127.0.0.1 (see conftest.py). No internet."""

import pytest
from conftest import FIXTURES, Page

from schedule_import.fetch import (
    USER_AGENT,
    Fetcher,
    FetchError,
    charset_from_header,
    charset_from_meta,
    file_name,
    to_uri,
)

# --- the rules from TODO-26 -----------------------------------------------------------------


def test_the_user_agent_is_generic_and_names_the_project(site, fast_fetcher):
    site.add("a.html", Page(b"ok"))
    fast_fetcher().get(site.base + "a.html")
    ((_, agent),) = site.requests
    assert agent == USER_AGENT
    assert "StudyRoomFinder" in agent
    assert "@" not in agent  # no emails


def test_limits_are_one_request_per_second_20_s_timeout_3_attempts():
    assert (Fetcher.min_interval, Fetcher.timeout, Fetcher.attempts) == (1.0, 20.0, 3)


def test_requests_are_spaced_one_second_apart():
    now = [100.0]
    pauses: list[float] = []

    def sleep(s: float) -> None:
        pauses.append(s)
        now[0] += s

    fetcher = Fetcher(sleep=sleep, clock=lambda: now[0])
    fetcher._request = lambda url: (fetcher._wait_turn(), None)[1]  # no network: only the pacing
    fetcher._request("a")
    now[0] += 0.25  # the first answer took 0.25 s
    fetcher._request("b")
    fetcher._request("c")
    assert pauses == [pytest.approx(0.75), pytest.approx(1.0)]


# --- errors ---------------------------------------------------------------------------------


def test_a_404_is_a_clear_error_and_is_not_retried(site, fast_fetcher):
    fetcher = fast_fetcher()
    with pytest.raises(FetchError, match=r"nu-exista\.html: HTTP 404"):
        fetcher.get(site.base + "nu-exista.html")
    assert len(site.requests) == 1
    assert fetcher.pauses == []


def test_a_server_error_is_retried_with_a_growing_pause(site, fast_fetcher):
    site.add("a.html", [Page(status=503), Page(status=500), Page(b"ok")])
    fetcher = fast_fetcher()
    assert fetcher.get(site.base + "a.html").content == b"ok"
    assert len(site.requests) == 3
    assert fetcher.pauses == [1.0, 2.0]


def test_after_three_failed_attempts_it_gives_up_with_a_clear_error(site, fast_fetcher):
    site.add("a.html", Page(status=500))
    fetcher = fast_fetcher()
    with pytest.raises(FetchError, match=r"a\.html: failed after 3 attempts \(HTTP 500\)"):
        fetcher.get(site.base + "a.html")
    assert len(site.requests) == 3
    assert fetcher.pauses == [1.0, 2.0]  # no pause after the last attempt


def test_a_server_that_cannot_be_reached_is_a_clear_error(fast_fetcher):
    fetcher = fast_fetcher()
    with pytest.raises(FetchError, match="failed after 3 attempts"):
        fetcher.get("http://127.0.0.1:9/nimic.html")  # port 9: nothing listens there


# --- charset ----------------------------------------------------------------------------------


def test_the_charset_comes_from_the_header_first(site, fast_fetcher):
    body = b'<meta http-equiv="Content-Type" content="text/html; charset=ISO-8859-2">x'
    site.add("a.html", Page(body, content_type="text/html; charset=UTF-8"))
    assert fast_fetcher().get(site.base + "a.html").charset == "utf-8"


def test_without_a_header_the_charset_comes_from_the_page(site, fast_fetcher):
    saved = (FIXTURES / "C310.html").read_bytes()
    site.add("C310.html", Page(saved))
    response = fast_fetcher().get(site.base + "C310.html")
    assert response.charset == "iso-8859-2"
    assert response.content == saved  # the bytes are not touched


def test_with_no_charset_anywhere_it_does_not_guess_utf_8(site, fast_fetcher):
    site.add("a.html", Page(b"<html>x</html>"))
    assert fast_fetcher().get(site.base + "a.html").charset is None


@pytest.mark.parametrize(
    "header, expected",
    [
        ("text/html; charset=ISO-8859-2", "iso-8859-2"),
        ('text/html; charset="windows-1250"', "windows-1250"),
        ("text/html", None),
        (None, None),
    ],
)
def test_charset_from_header(header, expected):
    assert charset_from_header(header) == expected


@pytest.mark.parametrize(
    "html, expected",
    [
        (b'<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=ISO-8859-2">', "iso-8859-2"),
        (b'<meta charset="utf-8">', "utf-8"),
        (b"<html><body>nimic</body></html>", None),
    ],
)
def test_charset_from_meta(html, expected):
    assert charset_from_meta(html) == expected


# --- addresses and --save-raw -----------------------------------------------------------------


def test_addresses_with_spaces_and_brackets_are_quoted(site, fast_fetcher):
    site.add("sali/226 (5-2).html", Page(b"ok"))
    assert fast_fetcher().get(site.base + "sali/226 (5-2).html").content == b"ok"
    assert to_uri("http://x/sali/226 (5-2).html") == "http://x/sali/226%20(5-2).html"
    assert to_uri("http://x/sali/226%20(5-2).html") == "http://x/sali/226%20(5-2).html"  # not quoted twice


def test_save_raw_keeps_the_bytes_unchanged(site, fast_fetcher, tmp_path):
    body = "Băile Ştiinţei".encode("iso-8859-2")
    site.add("sali/226 (5-2).html", Page(body))
    fast_fetcher(save_dir=tmp_path / "raw").get(site.base + "sali/226 (5-2).html")
    assert (tmp_path / "raw" / "226 (5-2).html").read_bytes() == body


def test_file_name():
    assert file_name("http://x/orar/2026-1/sali/226%20(5-2).html") == "226 (5-2).html"
    assert file_name("http://x/orar/2026-1/") == "index.html"
