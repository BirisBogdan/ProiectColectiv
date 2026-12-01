import json
import subprocess
import sys
from pathlib import Path

from conftest import fmi_semester

from schedule_import.__main__ import main

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "tests" / "fixtures"


def run(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, "-m", "schedule_import", *args],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )


# --- downloading (TODO-26), against the fake site from conftest.py --------------------------------


def test_without_from_file_it_downloads_and_prints_the_same_summary(site, fast_fetcher, capsys):
    fmi_semester(site)
    code = main(["--faculty", "fmi", "--dry-run", "--url", site.base, "--building", "fsega", "--building", "dc"])
    out, err = capsys.readouterr()
    assert code == 0
    rows = json.loads(out)
    assert len(rows) == 59 + 13 + 59 + 68  # C310, L404, DC401, DC509
    assert {r["room_code"] for r in rows} == {"C310", "L404", "DC401", "DC509"}
    assert f"downloaded: 6 pages from {site.base} in " in err  # index, legend, 4 rooms
    assert "rows: 199" in err
    assert "room codes: C310, DC401, DC509, L404" in err


def test_without_building_every_room_of_the_index_is_downloaded(site, fast_fetcher, capsys):
    fmi_semester(site)
    assert main(["--faculty", "fmi", "--dry-run", "--url", site.base]) == 0
    err = capsys.readouterr().err
    assert "downloaded: 8 pages" in err
    assert "room codes: 226 (5/2), 5/I, C310, DC401, DC509, L404" in err  # Virtual is not a room (TODO-28)
    assert "ignored (not rooms): Virtual 13" in err


def test_save_raw_keeps_every_downloaded_page(site, fast_fetcher, capsys, tmp_path):
    fmi_semester(site)
    raw = tmp_path / "raw"
    assert main(["--faculty", "fmi", "--dry-run", "--url", site.base, "--building", "fsega", "--save-raw", str(raw)]) == 0
    assert sorted(p.name for p in raw.iterdir()) == ["C310.html", "L404.html", "index.html", "legenda.html"]
    assert (raw / "C310.html").read_bytes() == (FIXTURES / "C310.html").read_bytes()
    assert f"raw pages saved in: {raw}" in capsys.readouterr().err


def test_a_page_that_gives_404_fails_with_a_clear_message_and_prints_no_rows(site, fast_fetcher, capsys):
    fmi_semester(site)
    del site.pages["/files/orar/2026-1/sali/L404.html"]
    code = main(["--faculty", "fmi", "--dry-run", "--url", site.base, "--building", "fsega"])
    out, err = capsys.readouterr()
    assert code == 1
    assert "L404.html: HTTP 404" in err
    assert out == ""


def test_an_unknown_building_is_a_usage_error(capsys):
    assert main(["--faculty", "fmi", "--dry-run", "--building", "mathematica"]) == 2
    assert "unknown buildings" in capsys.readouterr().err


def test_download_options_together_with_from_file_are_refused():
    result = run("--faculty", "fmi", "--dry-run", "--from-file", str(FIXTURES / "C310.html"), "--building", "dc")
    assert result.returncode == 2
    assert "--from-file" in result.stderr
    assert result.stdout == ""


# --- reading saved pages (TODO-12) ------------------------------------------------------------------


def test_without_dry_run_it_refuses_to_write():
    result = run("--faculty", "fmi", "--from-file", str(FIXTURES / "C310.html"))
    assert result.returncode == 2
    assert "--dry-run" in result.stderr
    assert result.stdout == ""


def test_rows_go_to_stdout_as_json_and_the_summary_to_stderr():
    result = run("--faculty", "fmi", "--dry-run", "--from-file", str(FIXTURES / "C310.html"))
    assert result.returncode == 0
    rows = json.loads(result.stdout)
    assert len(rows) == 59
    assert rows[0] == {
        "room_code": "C310",
        "day": 1,
        "start": "08:00",
        "end": "10:00",
        "subject": "Sofware matematic",
        "group": "M2",
        "parity": "all",
    }
    assert "rows: 59" in result.stderr
    assert "room codes: C310" in result.stderr
    assert "odd 1" in result.stderr and "even 2" in result.stderr


def test_several_files_list_every_room_code():
    files = [str(FIXTURES / n) for n in ("C310.html", "5-I.html", "Virtual.html")]
    result = run("--faculty", "fmi", "--dry-run", "--from-file", files[0], "--from-file", files[1], "--from-file", files[2])
    assert result.returncode == 0
    assert len(json.loads(result.stdout)) == 59 + 68  # the 13 rows of Virtual are dropped (TODO-28)
    assert "room codes: 5/I, C310" in result.stderr
    assert "ignored (not rooms): Virtual 13" in result.stderr


def test_a_file_in_the_wrong_format_fails_with_a_clear_message(tmp_path):
    bad = tmp_path / "bad.html"
    bad.write_text("<html><body>nu e orar</body></html>", encoding="utf-8")
    result = run("--faculty", "fmi", "--dry-run", "--from-file", str(bad))
    assert result.returncode == 1
    assert "room code not found" in result.stderr
    assert "Traceback" not in result.stderr
    assert result.stdout == ""


def test_a_missing_file_fails_with_a_clear_message():
    result = run("--faculty", "fmi", "--dry-run", "--from-file", "nu-exista.html")
    assert result.returncode == 1
    assert "Traceback" not in result.stderr


def test_only_fetch_py_talks_to_the_network():
    network = ("import requests", "urllib.request", "import socket", "http.client", "httpx", "aiohttp", "playwright", "selenium")
    for path in (ROOT / "schedule_import").rglob("*.py"):
        source = path.read_text(encoding="utf-8")
        if path.name != "fetch.py":
            for word in network:
                assert word not in source, f"{path.name} mentions {word}: network code goes in fetch.py"
        assert "apps/web" not in source
