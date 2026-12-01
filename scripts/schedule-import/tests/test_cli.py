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


def test_without_dry_run_or_write_it_does_nothing():
    result = run("--faculty", "fmi", "--from-file", str(FIXTURES / "C310.html"))
    assert result.returncode == 2
    assert "--dry-run" in result.stderr and "--write" in result.stderr
    assert result.stdout == ""


def test_dry_run_and_write_together_are_refused():
    result = run("--faculty", "fmi", "--dry-run", "--write", "--from-file", str(FIXTURES / "C310.html"))
    assert result.returncode == 2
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


# --- writing to Supabase (TODO-27) ---------------------------------------------------------------------


def supabase_env(monkeypatch, site, key="secret-key-123"):
    monkeypatch.setenv("SUPABASE_URL", site.base.split("/files/")[0])
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", key)


def answer_supabase(site, state, batch_id=5):
    from conftest import Page

    as_json = lambda v: Page(json.dumps(v).encode(), content_type="application/json")  # noqa: E731
    for path in ("/rest/v1/rpc/schedule_import_state",):
        site.pages[path] = as_json(state)
    for path in ("/rest/v1/rpc/activate_schedule_batch", "/rest/v1/rpc/reject_schedule_batch"):
        site.pages[path] = as_json(batch_id)


GOOD_STATE = {"active_row_count": None, "room_codes": ["C310", "L404", "DC401", "DC509"]}


def test_write_without_the_supabase_settings_is_a_usage_error(monkeypatch, capsys):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    assert main(["--faculty", "fmi", "--write", "--from-file", str(FIXTURES / "C310.html")]) == 2
    err = capsys.readouterr().err
    assert "SUPABASE_URL" in err and "SUPABASE_SERVICE_ROLE_KEY" in err


def test_write_loads_the_downloaded_rows_and_never_prints_the_key(site, fast_fetcher, monkeypatch, capsys):
    fmi_semester(site)
    supabase_env(monkeypatch, site)
    answer_supabase(site, GOOD_STATE, batch_id=5)
    code = main(["--faculty", "fmi", "--write", "--url", site.base, "--building", "fsega", "--building", "dc"])
    out, err = capsys.readouterr()
    assert code == 0
    assert out == ""  # --write does not print the rows
    assert "written: batch 5 is now the active FMI timetable" in err
    assert "secret-key-123" not in out + err
    calls = [p["path"] for p in site.posts]
    assert calls == ["/rest/v1/rpc/schedule_import_state", "/rest/v1/rpc/activate_schedule_batch"]
    sent = site.posts[1]["body"]
    assert sent["p_faculty_id"] == "FMI" and len(sent["p_rows"]) == 199


def test_write_with_an_unknown_room_is_rejected_with_exit_code_3(site, fast_fetcher, monkeypatch, capsys):
    fmi_semester(site)
    supabase_env(monkeypatch, site)
    answer_supabase(site, {"active_row_count": None, "room_codes": ["C310"]}, batch_id=6)
    code = main(["--faculty", "fmi", "--write", "--url", site.base, "--building", "fsega", "--building", "dc"])
    err = capsys.readouterr().err
    assert code == 3
    assert "REJECTED: batch 6" in err and "the previous timetable stays active" in err
    assert "L404" in err
    assert [p["path"] for p in site.posts][-1] == "/rest/v1/rpc/reject_schedule_batch"


def test_write_when_supabase_fails_is_an_error_without_the_key(site, fast_fetcher, monkeypatch, capsys):
    fmi_semester(site)
    supabase_env(monkeypatch, site)  # the fake answers 404 to the unknown RPC path
    code = main(["--faculty", "fmi", "--write", "--url", site.base, "--building", "fsega"])
    out, err = capsys.readouterr()
    assert code == 1
    assert "error:" in err and "secret-key-123" not in out + err
    assert "Traceback" not in err
