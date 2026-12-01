"""The room catalog (TODO-28): the CSV files, their checks, the pseudo-rooms and the upsert call.
The upsert itself (twice = no duplicates, nothing deleted) is tested in SQL:
supabase/tests/rooms_catalog_real.test.sql."""

import json
import re
from collections import Counter
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from conftest import FIXTURES, Page

from schedule_import.adapters.fmi import parse_room_page
from schedule_import.catalog import (
    CATALOG_DIR,
    PSEUDO_ROOMS,
    ROOM_COLUMNS,
    CatalogError,
    drop_pseudo_rooms,
    load_catalog,
    main,
    missing_codes,
    payload,
    read_rows_json,
    room_id,
    write,
)
from schedule_import.fetch import FetchError, post_json
from schedule_import.models import ScheduleRow

REPO = Path(__file__).resolve().parents[3]

FSEGA = ["C036", "C310", "C335", "C510", "C512", "L001", "L002", "L320", "L321", "L402", "L404", "L439", "S01"]
DC = [f"DC40{i}" for i in range(1, 6)] + [f"DC50{i}" for i in range(1, 10)]


@pytest.fixture(scope="module")
def catalog():
    return load_catalog()


# --- the real catalog -------------------------------------------------------------------------


def test_the_real_catalog_is_valid(catalog):
    assert len(catalog.rooms) == 27


def test_the_catalog_has_only_fsega_and_dimitrie_cantemir(catalog):
    assert [b.id for b in catalog.buildings] == ["fsega", "dimitrie-cantemir"]
    # only the FMI timetable is imported, so both buildings are listed under FMI
    assert [f.id for f in catalog.faculties] == ["FMI"]
    assert {b.faculty for b in catalog.buildings} == {"FMI"}
    assert sorted(r.code for r in catalog.rooms) == sorted(FSEGA + DC)


def test_fsega_and_dimitrie_cantemir_rooms_are_in_their_buildings(catalog):
    building = {r.code: r.building_id for r in catalog.rooms}
    assert {c: building[c] for c in FSEGA} == dict.fromkeys(FSEGA, "fsega")
    assert {c: building[c] for c in DC} == dict.fromkeys(DC, "dimitrie-cantemir")


def test_floors_come_from_the_legend(catalog):
    floor = {r.code: r.floor for r in catalog.rooms}
    assert (floor["C310"], floor["L404"], floor["S01"], floor["DC401"], floor["DC509"]) == (3, 4, -1, 4, 5)
    assert floor["C036"] is None  # the legend says "Amfiteatru Cladirea FSEGA", no floor: not guessed


def test_no_room_has_data_nobody_checked(catalog):
    for r in catalog.rooms:
        if r.checked_on is None:
            assert (r.capacity, r.has_outlets, r.has_projector) == (None, False, False), r.code


def test_the_catalog_covers_the_saved_fsega_page_and_not_the_central_building(catalog):
    rows = []
    for name in ("C310.html", "5-I.html", "Virtual.html"):
        rows += parse_room_page((FIXTURES / name).read_bytes())
    # C310 is in FSEGA, Virtual is a pseudo-room; 5/I is in the central building, outside the catalog
    assert missing_codes(catalog, {r.room_code for r in rows}) == ["5/I"]


def test_seeded_demo_rooms_keep_their_ids(catalog):
    # the upsert keeps an existing id anyway; the same ids avoid two styles in the table
    ids = {r.code: r.id for r in catalog.rooms}
    assert (ids["C510"], ids["C512"], ids["L001"]) == ("c-510", "c-512", "l-001")


def test_pseudo_rooms_match_the_database_check():
    migration = next((REPO / "supabase" / "migrations").glob("*_rooms_catalog_real.sql")).read_text(encoding="utf-8")
    m = re.search(r"check \(code not in \(([^)]*)\)\)", migration)
    assert m, "rooms_not_pseudo check not found in the migration"
    assert set(re.findall(r"'([^']+)'", m[1])) == PSEUDO_ROOMS


# --- room ids -------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "code, expected",
    [
        ("C510", "c-510"),
        ("5/I", "5-i"),
        ("226 (5/2)", "226-5-2"),
        ("DC401", "dc-401"),
        ("Codespring1", "codespring-1"),
        ("Fiz-242", "fiz-242"),
        ("gamma", "gamma"),
        ("243B", "243b"),
        ("DPPD-A307", "dppd-a-307"),
    ],
)
def test_room_id(code, expected):
    assert room_id(code) == expected


# --- invalid CSV files ------------------------------------------------------------------------------

GOOD_ROOM = "C310,fsega,3,,,,,"


def write_catalog(tmp_path: Path, rooms: list[str], header: str = ",".join(ROOM_COLUMNS)) -> Path:
    (tmp_path / "faculties.csv").write_text("id,name\nFMI,Mate-Info\nFSEGA,Economice\n", encoding="utf-8")
    (tmp_path / "fmi-buildings.csv").write_text(
        "id,name,faculty,address\nfsega,FSEGA,FSEGA,Str. Teodor Mihali 58-60\n", encoding="utf-8"
    )
    (tmp_path / "fmi-rooms.csv").write_text(header + "\n" + "\n".join(rooms) + "\n", encoding="utf-8")
    return tmp_path


def problems(tmp_path: Path, rooms: list[str], **kwargs) -> str:
    with pytest.raises(CatalogError) as exc:
        load_catalog(write_catalog(tmp_path, rooms, **kwargs))
    return str(exc.value)


def test_a_small_valid_catalog(tmp_path):
    catalog = load_catalog(write_catalog(tmp_path, [GOOD_ROOM, "L404,fsega,4,24,true,false,2026-11-30,Diana"]))
    l404 = catalog.rooms[1]
    assert (l404.id, l404.capacity, l404.has_outlets, l404.has_projector) == ("l-404", 24, True, False)
    assert (l404.checked_on, l404.checked_by) == (date(2026, 11, 30), "Diana")


def test_a_missing_column_is_named(tmp_path):
    message = problems(tmp_path, ["C310,fsega,3,,,,"], header="code,building_id,floor,capacity,has_outlets,has_projector,checked_on")
    assert "missing columns ['checked_by']" in message
    assert "code,building_id,floor,capacity,has_outlets,has_projector,checked_on,checked_by" in message


def test_an_unknown_column_is_named(tmp_path):
    message = problems(tmp_path, [GOOD_ROOM + ",x"], header=",".join(ROOM_COLUMNS) + ",notes")
    assert "unknown columns ['notes']" in message


@pytest.mark.parametrize("capacity", ["0", "-5"])
def test_capacity_zero_or_negative_is_rejected(tmp_path, capacity):
    message = problems(tmp_path, [f"C310,fsega,3,{capacity},,,2026-11-30,Diana"])
    assert f"fmi-rooms.csv:2: capacity must be > 0, or empty if nobody has counted the seats, not {capacity}" in message


def test_capacity_that_is_not_a_number_is_rejected(tmp_path):
    assert "capacity must be a whole number or empty, not '30 locuri'" in problems(
        tmp_path, ["C310,fsega,3,30 locuri,,,2026-11-30,Diana"]
    )


def test_a_duplicated_code_is_rejected_with_both_lines(tmp_path):
    message = problems(tmp_path, [GOOD_ROOM, "L404,fsega,4,,,,,", GOOD_ROOM])
    assert "fmi-rooms.csv:4: room code 'C310' is already on fmi-rooms.csv:2" in message


def test_two_codes_with_the_same_id_are_rejected(tmp_path):
    assert "room id (from the code) 'c-310'" in problems(tmp_path, [GOOD_ROOM, "C 310,fsega,3,,,,,"])


def test_an_unknown_building_is_rejected(tmp_path):
    assert "unknown building_id 'fmi-centrala'" in problems(tmp_path, ["C310,fmi-centrala,3,,,,,"])


def test_a_pseudo_room_is_rejected(tmp_path):
    assert "'Virtual' is not a room" in problems(tmp_path, [GOOD_ROOM, "Virtual,fsega,,,,,,"])


def test_data_without_a_site_check_is_a_guess(tmp_path):
    message = problems(tmp_path, ["C310,fsega,3,40,true,,,"])
    assert "capacity, has_outlets filled but checked_on is empty" in message


def test_checked_on_and_checked_by_go_together(tmp_path):
    assert "checked_on and checked_by go together" in problems(tmp_path, ["C310,fsega,3,,,,2026-11-30,"])


@pytest.mark.parametrize("value, message", [("01.12.2026", "must be a date like 2026-12-01"), ("tomorrow", "must be a date")])
def test_a_bad_date_is_rejected(tmp_path, value, message):
    assert message in problems(tmp_path, [f"C310,fsega,3,,,,{value},Diana"])


def test_a_date_in_the_future_is_rejected(tmp_path):
    later = (datetime.now(UTC).date() + timedelta(days=3)).isoformat()
    assert "is in the future" in problems(tmp_path, [f"C310,fsega,3,,,,{later},Diana"])


def test_a_bad_boolean_is_rejected(tmp_path):
    assert "has_projector must be true, false or empty, not 'da'" in problems(tmp_path, ["C310,fsega,3,30,,da,2026-11-30,Diana"])


def test_every_problem_is_listed_at_once(tmp_path):
    message = problems(tmp_path, ["C310,nu-exista,etaj 3,0,,,,", "Virtual,fsega,,,,,,"])
    assert message.count("\n  ") == 5  # building, floor, capacity, guessed capacity, pseudo-room


def test_a_file_saved_by_excel_with_a_bom_is_fine(tmp_path):
    write_catalog(tmp_path, [GOOD_ROOM])
    path = tmp_path / "fmi-rooms.csv"
    path.write_bytes(b"\xef\xbb\xbf" + path.read_bytes())
    assert [r.code for r in load_catalog(tmp_path).rooms] == ["C310"]


def test_a_file_not_in_utf_8_is_a_clear_error(tmp_path):
    write_catalog(tmp_path, [GOOD_ROOM])
    (tmp_path / "fmi-buildings.csv").write_bytes("id,name,faculty,address\nfsega,Clădirea,FSEGA,x\n".encode("cp1250"))
    assert "not UTF-8" in str(pytest.raises(CatalogError, load_catalog, tmp_path).value)


def test_a_missing_file_is_a_clear_error(tmp_path):
    write_catalog(tmp_path, [GOOD_ROOM])
    (tmp_path / "faculties.csv").unlink()
    assert "faculties.csv: file not found" in str(pytest.raises(CatalogError, load_catalog, tmp_path).value)


# --- pseudo-rooms at import -------------------------------------------------------------------------


def test_pseudo_room_rows_are_dropped_and_counted():
    rows = [
        ScheduleRow("C310", 1, "08:00", "10:00", "SDA", "911", "all"),
        ScheduleRow("Virtual", 1, "08:00", "10:00", "SDA", "911", "all"),
        ScheduleRow("Catedra", 2, "08:00", "10:00", "Practica", "", "all"),
        ScheduleRow("Virtual", 3, "08:00", "10:00", "SDA", "912", "all"),
    ]
    kept, dropped = drop_pseudo_rooms(rows)
    assert [r.room_code for r in kept] == ["C310"]
    assert dropped == Counter({"Virtual": 2, "Catedra": 1})


def test_missing_codes_ignores_pseudo_rooms(catalog):
    assert missing_codes(catalog, {"C310", "Virtual", "neprecizat", "X999", "A000"}) == ["A000", "X999"]


@pytest.mark.parametrize("encoding", ["utf-8", "utf-8-sig", "utf-16"])
def test_the_importer_output_is_read_in_any_encoding(tmp_path, encoding):
    path = tmp_path / "orar.json"
    path.write_text(json.dumps([{"room_code": "5/I", "day": 1}]), encoding=encoding)
    assert read_rows_json(path) == [{"room_code": "5/I", "day": 1}]


def test_a_json_that_is_not_the_importer_output_is_rejected(tmp_path):
    path = tmp_path / "x.json"
    path.write_text('{"rows": 3}', encoding="utf-8")
    with pytest.raises(CatalogError, match="not the importer's output"):
        read_rows_json(path)


# --- writing to Supabase ----------------------------------------------------------------------------


def test_the_payload_has_what_the_sql_function_reads(catalog):
    body = payload(catalog)
    assert set(body) == {"p_faculties", "p_buildings", "p_rooms"}
    dc401 = next(r for r in body["p_rooms"] if r["code"] == "DC401")
    assert dc401 == {
        "id": "dc-401",
        "code": "DC401",
        "building_id": "dimitrie-cantemir",
        "floor": 4,
        "capacity": None,
        "has_outlets": False,
        "has_projector": False,
        "checked_on": None,
        "checked_by": None,
    }
    json.dumps(body)  # dates are already text


def test_write_calls_the_rpc_with_the_service_key(catalog):
    calls = []

    def post(url, body, headers):
        calls.append((url, body, headers))
        return [{"kind": "inserted", "code": "DC401"}]

    assert write(catalog, "http://127.0.0.1:54321/", "eyJhbGciOi.x.y", post=post) == [{"kind": "inserted", "code": "DC401"}]
    write(catalog, "http://127.0.0.1:54321", "sb_secret_abc", post=post)
    (url, body, headers), (_, _, new_headers) = calls
    assert url == "http://127.0.0.1:54321/rest/v1/rpc/upsert_room_catalog"
    assert headers == {"apikey": "eyJhbGciOi.x.y", "Authorization": "Bearer eyJhbGciOi.x.y"}  # legacy JWT key
    assert new_headers == {"apikey": "sb_secret_abc"}  # new secret key: apikey only
    assert len(body["p_rooms"]) == 27


def test_an_unexpected_answer_is_an_error_without_the_key(catalog):
    with pytest.raises(CatalogError) as exc:
        write(catalog, "http://x", "secret-key", post=lambda *a: {"message": "nope"})
    assert "secret-key" not in str(exc.value)


def test_post_json_sends_json_and_reads_json(site):
    rpc = "/rest/v1/rpc/upsert_room_catalog"
    site.pages[rpc] = Page(b'[{"kind": "missing", "code": "S10"}]', content_type="application/json")
    root = site.base.split("/files/")[0]
    assert post_json(root + rpc, {"p_rooms": []}, {"apikey": "k"}) == [{"kind": "missing", "code": "S10"}]
    (call,) = site.posts
    assert call["body"] == {"p_rooms": []}
    assert call["headers"]["apikey"] == "k"
    assert call["headers"]["content-type"] == "application/json"


def test_post_json_reports_the_server_error_but_never_the_headers(site):
    rpc = "/rest/v1/rpc/upsert_room_catalog"
    site.pages[rpc] = Page(b'{"message": "permission denied for function upsert_room_catalog"}', status=401)
    root = site.base.split("/files/")[0]
    with pytest.raises(FetchError) as exc:
        post_json(root + rpc, {}, {"apikey": "secret-key", "Authorization": "Bearer secret-key"})
    assert "HTTP 401" in str(exc.value) and "permission denied" in str(exc.value)
    assert "secret-key" not in str(exc.value)
    assert len(site.posts) == 1  # a write is not retried


# --- command line -------------------------------------------------------------------------------------


def test_cli_checks_the_csv_and_writes_nothing(capsys):
    assert main([]) == 0
    err = capsys.readouterr().err
    assert "rooms: 27 in 2 buildings" in err
    assert "per building: dimitrie-cantemir 14, fsega 13" in err
    assert "checked on site: 0; capacity unknown: 27" in err


def test_cli_reports_codes_missing_from_the_catalog(tmp_path, capsys):
    rows = tmp_path / "orar.json"
    rows.write_text(json.dumps([{"room_code": c} for c in ("C310", "DC401", "Virtual", "X1", "Y2")]), encoding="utf-16")
    assert main(["--codes", str(rows)]) == 1
    err = capsys.readouterr().err
    assert "error: 2 room codes from the timetable are not in the catalog: X1, Y2" in err
    assert "ignored (not rooms): Virtual 1 rows" in err
    assert "--building fsega --building dc" in err  # the hint


def test_cli_says_ok_when_every_code_is_covered(tmp_path, capsys):
    rows = tmp_path / "orar.json"
    rows.write_text(json.dumps([{"room_code": c} for c in FSEGA + DC + ["Virtual"]]), encoding="utf-8")
    assert main(["--codes", str(rows)]) == 0
    assert "ok: the catalog covers all 27 room codes" in capsys.readouterr().err


def test_cli_write_needs_the_supabase_variables(monkeypatch, capsys):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    assert main(["--write"]) == 2
    assert "SUPABASE_SERVICE_ROLE_KEY" in capsys.readouterr().err


def test_cli_write_reports_counts_and_rooms_it_did_not_delete(site, monkeypatch, capsys):
    rpc = "/rest/v1/rpc/upsert_room_catalog"
    answer = [{"kind": "inserted", "code": "DC401"}, {"kind": "updated", "code": "C510"}, {"kind": "missing", "code": "S10"}]
    site.pages[rpc] = Page(json.dumps(answer).encode(), content_type="application/json")
    monkeypatch.setenv("SUPABASE_URL", site.base.split("/files/")[0])
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "secret-key")
    assert main(["--write"]) == 0
    err = capsys.readouterr().err
    assert "written: 1 inserted, 1 updated, 25 unchanged" in err
    assert "warning: 1 rooms are in the database but not in the CSV; they were NOT deleted: S10" in err
    assert "secret-key" not in err


def test_catalog_dir_is_next_to_the_package():
    assert CATALOG_DIR == Path(__file__).resolve().parents[1] / "catalog"
