"""The room catalog (TODO-28): what the timetable does not say about a room.

The timetable gives only the room code. Building, floor, capacity, outlets and projector live in
catalog/*.csv and are loaded into the `faculties`, `buildings` and `rooms` tables. The catalog has
only the FMI rooms of the FSEGA building and of Universitatea Dimitrie Cantemir, so the timetable
is imported with `--building fsega --building dc`:

    python -m schedule_import.catalog                       # check the CSV files, write nothing
    python -m schedule_import.catalog --codes orar.json     # does the CSV cover every code the importer found?
    python -m schedule_import.catalog --write               # upsert into Supabase (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

Rules:
  - a value nobody has checked on site stays empty (null), never a guessed number: capacity,
    has_outlets and has_projector may be filled only together with checked_on and checked_by;
  - rooms are upserted by `code`; nothing is deleted, a room missing from the CSV is reported;
  - pseudo-rooms (PSEUDO_ROOMS) are not places: never in the catalog, ignored at import.
"""

import argparse
import csv
import json
import os
import re
import sys
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from .adapters.base import ImporterError
from .models import ScheduleRow

CATALOG_DIR = Path(__file__).resolve().parent.parent / "catalog"

# Codes in the FMI timetable that are not rooms: "Virtual" = online classes, "Catedra" = the
# supervisor's office (wherever that is), "neprecizat" = room not given. A study room app must
# never list them, and their classes say nothing about a real room, so they are excluded from
# the catalog (also enforced by the check rooms_not_pseudo in the database) and their rows are
# dropped at import. Keep this list and that check in sync.
PSEUDO_ROOMS = frozenset({"Virtual", "Catedra", "neprecizat"})

FACULTY_COLUMNS = ("id", "name")
BUILDING_COLUMNS = ("id", "name", "faculty", "address")
ROOM_COLUMNS = ("code", "building_id", "floor", "capacity", "has_outlets", "has_projector", "checked_on", "checked_by")

RPC_PATH = "/rest/v1/rpc/upsert_room_catalog"


class CatalogError(ImporterError):
    """The catalog files are not valid. The message lists every problem with its line."""


@dataclass(frozen=True)
class Faculty:
    id: str
    name: str


@dataclass(frozen=True)
class Building:
    id: str
    name: str
    faculty: str
    address: str  # "" when the faculty's legend does not give it


@dataclass(frozen=True)
class Room:
    id: str  # only used for a new room; an existing room keeps its id
    code: str  # exactly as in the timetable: "C310", "5/I", "226 (5/2)"
    building_id: str
    floor: int | None  # -1 basement, 0 ground floor; None = unknown
    capacity: int | None  # None = not checked yet. Never guessed.
    has_outlets: bool  # False also when not checked yet
    has_projector: bool
    checked_on: date | None
    checked_by: str | None


@dataclass(frozen=True)
class Catalog:
    faculties: list[Faculty]
    buildings: list[Building]
    rooms: list[Room]

    def codes(self) -> set[str]:
        return {r.code for r in self.rooms}


def room_id(code: str) -> str:
    """The id of a new room, in the style of the existing ones: "C510" -> "c-510",
    "5/I" -> "5-i", "226 (5/2)" -> "226-5-2", "Codespring1" -> "codespring-1"."""
    text = re.sub(r"(?<=[A-Za-z])(?=\d)", "-", code.strip())
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


# --- reading and checking -----------------------------------------------------------------------


def _read(path: Path, columns: tuple[str, ...], errors: list[str]) -> list[tuple[int, dict[str, str]]]:
    """Rows with their line number. Accepts the BOM that Excel adds; anything but UTF-8 is an error."""
    try:
        text = path.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        errors.append(f"{path.name}: file not found ({path})")
        return []
    except UnicodeDecodeError:
        errors.append(f"{path.name}: not UTF-8. In Excel use Save As > 'CSV UTF-8 (Comma delimited)'.")
        return []
    reader = csv.DictReader(text.splitlines())
    header = tuple(h.strip() for h in (reader.fieldnames or ()))
    missing = [c for c in columns if c not in header]
    extra = [c for c in header if c not in columns]
    if missing or extra:
        problems = []
        if missing:
            problems.append(f"missing columns {missing}")
        if extra:
            problems.append(f"unknown columns {extra}")
        errors.append(f"{path.name}: {', '.join(problems)}; the header must be: {','.join(columns)}")
        return []
    rows = []
    for line, raw in enumerate(reader, start=2):
        if None in raw:
            errors.append(f"{path.name}:{line}: more values than columns")
            continue
        rows.append((line, {k.strip(): (v or "").strip() for k, v in raw.items()}))
    return rows


def _int(value: str, what: str, where: str, errors: list[str]) -> int | None:
    if value == "":
        return None
    if not re.fullmatch(r"-?\d+", value):
        errors.append(f"{where}: {what} must be a whole number or empty, not {value!r}")
        return None
    return int(value)


def _bool(value: str, what: str, where: str, errors: list[str]) -> bool:
    key = value.lower()
    if key in ("", "false"):
        return False  # empty = not checked yet: a filter must not promise what nobody has seen
    if key == "true":
        return True
    errors.append(f"{where}: {what} must be true, false or empty, not {value!r}")
    return False


def _date(value: str, where: str, errors: list[str]) -> date | None:
    if value == "":
        return None
    try:
        day = date.fromisoformat(value)
    except ValueError:
        errors.append(f"{where}: checked_on must be a date like 2026-12-01, not {value!r}")
        return None
    # one day of slack: today in Bucharest can already be tomorrow in UTC
    if day > datetime.now(UTC).date() + timedelta(days=1):
        errors.append(f"{where}: checked_on {value} is in the future")
    return day


def _unique(items: Iterable[tuple[str, str]], what: str, errors: list[str]) -> None:
    seen: dict[str, str] = {}
    for key, where in items:
        if key in seen:
            errors.append(f"{where}: {what} {key!r} is already on {seen[key]}")
        else:
            seen[key] = where


def load_catalog(
    directory: Path = CATALOG_DIR,
    rooms_file: str = "fmi-rooms.csv",
    buildings_file: str = "fmi-buildings.csv",
    faculties_file: str = "faculties.csv",
) -> Catalog:
    """Reads and checks the three CSV files. Raises CatalogError listing every problem."""
    errors: list[str] = []
    directory = Path(directory)

    faculties = []
    for line, r in _read(directory / faculties_file, FACULTY_COLUMNS, errors):
        where = f"{faculties_file}:{line}"
        if not r["id"] or not r["name"]:
            errors.append(f"{where}: id and name are required")
        faculties.append((Faculty(r["id"], r["name"]), where))
    _unique(((f.id, w) for f, w in faculties), "faculty id", errors)
    faculty_ids = {f.id for f, _ in faculties}

    buildings = []
    for line, r in _read(directory / buildings_file, BUILDING_COLUMNS, errors):
        where = f"{buildings_file}:{line}"
        if not r["id"] or not r["name"]:
            errors.append(f"{where}: id and name are required")
        if r["faculty"] not in faculty_ids:
            errors.append(f"{where}: unknown faculty {r['faculty']!r} (not in {faculties_file})")
        buildings.append((Building(r["id"], r["name"], r["faculty"], r["address"]), where))
    _unique(((b.id, w) for b, w in buildings), "building id", errors)
    building_ids = {b.id for b, _ in buildings}

    rooms = []
    for line, r in _read(directory / rooms_file, ROOM_COLUMNS, errors):
        where = f"{rooms_file}:{line}"
        code = r["code"]
        if not code:
            errors.append(f"{where}: code is required")
        if code in PSEUDO_ROOMS:
            errors.append(f"{where}: {code!r} is not a room (pseudo-room) and must not be in the catalog")
        if r["building_id"] not in building_ids:
            errors.append(f"{where}: unknown building_id {r['building_id']!r} (not in {buildings_file})")
        floor = _int(r["floor"], "floor", where, errors)
        capacity = _int(r["capacity"], "capacity", where, errors)
        if capacity is not None and capacity <= 0:
            errors.append(f"{where}: capacity must be > 0, or empty if nobody has counted the seats, not {capacity}")
        checked_on = _date(r["checked_on"], where, errors)
        checked_by = r["checked_by"] or None
        if bool(r["checked_on"]) != bool(r["checked_by"]):
            errors.append(f"{where}: checked_on and checked_by go together: fill both or neither")
        seen_on_site = [c for c in ("capacity", "has_outlets", "has_projector") if r[c] != ""]
        if seen_on_site and not r["checked_on"]:
            errors.append(
                f"{where}: {', '.join(seen_on_site)} filled but checked_on is empty: a value nobody "
                "checked on site is a guess. Fill checked_on and checked_by, or leave them empty."
            )
        rooms.append(
            (
                Room(
                    id=room_id(code),
                    code=code,
                    building_id=r["building_id"],
                    floor=floor,
                    capacity=capacity,
                    has_outlets=_bool(r["has_outlets"], "has_outlets", where, errors),
                    has_projector=_bool(r["has_projector"], "has_projector", where, errors),
                    checked_on=checked_on,
                    checked_by=checked_by,
                ),
                where,
            )
        )
    _unique(((rm.code, w) for rm, w in rooms), "room code", errors)
    _unique(((rm.id, w) for rm, w in rooms if rm.code), "room id (from the code)", errors)

    if errors:
        raise CatalogError("the catalog is not valid:\n  " + "\n  ".join(errors))
    return Catalog([f for f, _ in faculties], [b for b, _ in buildings], [r for r, _ in rooms])


# --- using it at import -------------------------------------------------------------------------


def drop_pseudo_rooms(rows: list[ScheduleRow]) -> tuple[list[ScheduleRow], Counter]:
    """The rows of real rooms, and how many rows each pseudo-room had."""
    dropped = Counter(r.room_code for r in rows if r.room_code in PSEUDO_ROOMS)
    return [r for r in rows if r.room_code not in PSEUDO_ROOMS], dropped


def missing_codes(catalog: Catalog, codes: Iterable[str]) -> list[str]:
    """Codes found in the timetable that the catalog does not have. The import (TODO-27)
    rejects a batch with any of them, so this list must be empty."""
    return sorted(set(codes) - catalog.codes() - PSEUDO_ROOMS)


def read_rows_json(path: Path) -> list[dict]:
    """The importer's JSON output. PowerShell's `>` writes UTF-16, so the encoding is detected."""
    data = Path(path).read_bytes()
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        text = data.decode("utf-16")
    else:
        text = data.decode("utf-8-sig")
    rows = json.loads(text)
    if not isinstance(rows, list) or not all(isinstance(r, dict) and "room_code" in r for r in rows):
        raise CatalogError(f"{path}: not the importer's output (a JSON list of rows with room_code)")
    return rows


# --- writing to Supabase ------------------------------------------------------------------------


def payload(catalog: Catalog) -> dict:
    def room(r: Room) -> dict:
        d = asdict(r)
        d["checked_on"] = r.checked_on.isoformat() if r.checked_on else None
        return d

    return {
        "p_faculties": [asdict(f) for f in catalog.faculties],
        "p_buildings": [asdict(b) for b in catalog.buildings],
        "p_rooms": [room(r) for r in catalog.rooms],
    }


def write(catalog: Catalog, supabase_url: str, service_key: str, post: Callable | None = None) -> list[dict]:
    """Upserts the catalog with the SQL function upsert_room_catalog, in one transaction.
    Returns its rows: {"kind": "inserted" | "updated" | "missing", "code": ...}.
    The key goes only into the request headers, never into a message."""
    if post is None:
        from .fetch import post_json as post
    headers = {"apikey": service_key}
    if service_key.startswith("eyJ"):
        # the older service_role key is a JWT and also goes in Authorization; the newer secret
        # keys ("sb_secret_...") go only in apikey
        headers["Authorization"] = f"Bearer {service_key}"
    result = post(supabase_url.rstrip("/") + RPC_PATH, payload(catalog), headers)
    if not isinstance(result, list):
        raise CatalogError(f"unexpected answer from upsert_room_catalog: {str(result)[:200]}")
    return result


# --- command line -------------------------------------------------------------------------------


def _summary(catalog: Catalog) -> list[str]:
    per_building = Counter(r.building_id for r in catalog.rooms)
    checked = sum(1 for r in catalog.rooms if r.checked_on)
    unknown = sum(1 for r in catalog.rooms if r.capacity is None)
    return [
        f"rooms: {len(catalog.rooms)} in {len(per_building)} buildings",
        "per building: " + ", ".join(f"{b} {n}" for b, n in sorted(per_building.items())),
        f"checked on site: {checked}; capacity unknown: {unknown}",
    ]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m schedule_import.catalog", description="Room catalog (TODO-28)")
    parser.add_argument("--dir", type=Path, default=CATALOG_DIR, help="folder with the CSV files")
    parser.add_argument("--codes", type=Path, metavar="ROWS.json", help="the importer's output: check that every room code is in the catalog")
    parser.add_argument("--write", action="store_true", help="upsert into Supabase (needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY)")
    args = parser.parse_args(argv)

    url = os.environ.get("SUPABASE_URL", "")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if args.write and not (url and key):
        print("error: --write needs the environment variables SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.", file=sys.stderr)
        return 2

    try:
        catalog = load_catalog(args.dir)
        for line in _summary(catalog):
            print(line, file=sys.stderr)

        if args.codes:
            rows = read_rows_json(args.codes)
            codes = {r["room_code"] for r in rows}
            pseudo = Counter(r["room_code"] for r in rows if r["room_code"] in PSEUDO_ROOMS)
            if pseudo:
                print("ignored (not rooms): " + ", ".join(f"{c} {n} rows" for c, n in sorted(pseudo.items())), file=sys.stderr)
            missing = missing_codes(catalog, codes)
            if missing:
                print(f"error: {len(missing)} room codes from the timetable are not in the catalog: " + ", ".join(missing), file=sys.stderr)
                buildings = ", ".join(b.id for b in catalog.buildings)
                print(f"hint: the catalog has only the buildings {buildings}; import with --building for each of them "
                      "(e.g. --building fsega --building dc), or add the rooms to the CSV.", file=sys.stderr)
                return 1
            print(f"ok: the catalog covers all {len(codes - PSEUDO_ROOMS)} room codes in {args.codes}", file=sys.stderr)

        if args.write:
            result = write(catalog, url, key)
            kinds = Counter(r.get("kind") for r in result)
            print(f"written: {kinds['inserted']} inserted, {kinds['updated']} updated, "
                  f"{len(catalog.rooms) - kinds['inserted'] - kinds['updated']} unchanged", file=sys.stderr)
            missing_in_csv = sorted(r["code"] for r in result if r.get("kind") == "missing")
            if missing_in_csv:
                print(f"warning: {len(missing_in_csv)} rooms are in the database but not in the CSV; "
                      "they were NOT deleted: " + ", ".join(missing_in_csv), file=sys.stderr)
    except (ImporterError, OSError, json.JSONDecodeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
