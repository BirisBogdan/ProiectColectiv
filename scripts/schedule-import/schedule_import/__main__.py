"""python -m schedule_import --faculty fmi --dry-run [--url <semester>] [--building fsega --building dc]
python -m schedule_import --faculty fmi --dry-run --from-file <file.html>
python -m schedule_import --faculty fmi --write --building fsega --building dc

Without --from-file the timetable is downloaded. With --dry-run the rows go to stdout as JSON, a
summary goes to stderr, and nothing is written anywhere (except the raw pages with --save-raw).
With --write the rows are checked and loaded into Supabase as a new batch (TODO-27); it needs
SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.
Exit codes: 0 done, 1 error, 2 wrong usage, 3 the batch was rejected (the last good one stays).
"""

import argparse
import json
import os
import sys
import time
from collections import Counter
from dataclasses import asdict
from pathlib import Path

from .adapters import ADAPTERS
from .adapters.base import ImporterError
from .catalog import drop_pseudo_rooms
from .fetch import Fetcher
from .load import load_batch

DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="schedule_import", description="Timetable importer")
    parser.add_argument("--faculty", required=True, choices=sorted(ADAPTERS))
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="print the rows, write nothing")
    mode.add_argument(
        "--write",
        action="store_true",
        help="check the rows and load them into Supabase (env SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY)",
    )
    parser.add_argument(
        "--from-file",
        action="append",
        type=Path,
        default=[],
        metavar="FILE",
        help="a saved timetable page instead of downloading; repeat the option for several pages",
    )
    parser.add_argument(
        "--url",
        metavar="URL",
        help="the semester folder, e.g. https://www.cs.ubbcluj.ro/files/orar/2026-1/ "
        "(default: worked out from today's date)",
    )
    parser.add_argument(
        "--building",
        action="append",
        default=[],
        metavar="KEY",
        help="download only the rooms of this building (fmi: fsega, dc); repeat for several (default: every room)",
    )
    parser.add_argument("--save-raw", type=Path, metavar="DIR", help="also save the downloaded pages, unchanged, in DIR")
    args = parser.parse_args(argv)

    supabase_url = os.environ.get("SUPABASE_URL", "")
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if args.write and not (supabase_url and service_key):
        print("error: --write needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.", file=sys.stderr)
        return 2
    if args.from_file and (args.url or args.building or args.save_raw):
        print("error: --url, --building and --save-raw are for downloading; drop them or drop --from-file.", file=sys.stderr)
        return 2

    sys.stdout.reconfigure(encoding="utf-8")
    fetcher = Fetcher(save_dir=args.save_raw)
    try:
        adapter = ADAPTERS[args.faculty](
            from_files=args.from_file, semester_url=args.url, buildings=args.building, fetcher=fetcher
        )
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    started = time.monotonic()
    try:
        rows = adapter.parse(adapter.fetch())
    except (ImporterError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    elapsed = time.monotonic() - started
    # Pseudo-rooms (Virtual, Catedra, neprecizat) are not places: see PSEUDO_ROOMS in catalog.py.
    rows, ignored = drop_pseudo_rooms(rows)

    if args.dry_run:
        json.dump([asdict(r) for r in rows], sys.stdout, ensure_ascii=False, indent=2)
        sys.stdout.write("\n")

    per_day = Counter(r.day for r in rows)
    parity = Counter(r.parity for r in rows)
    if not args.from_file:
        print(f"downloaded: {fetcher.pages} pages from {adapter.semester_url} in {elapsed:.1f} s", file=sys.stderr)
        if args.save_raw:
            print(f"raw pages saved in: {args.save_raw}", file=sys.stderr)
    if ignored:
        print("ignored (not rooms): " + ", ".join(f"{c} {n}" for c, n in sorted(ignored.items())), file=sys.stderr)
    print(f"rows: {len(rows)}", file=sys.stderr)
    print("per day: " + ", ".join(f"{DAY_NAMES[d - 1]} {per_day[d]}" for d in sorted(per_day)), file=sys.stderr)
    print("parity: " + ", ".join(f"{p} {parity[p]}" for p in sorted(parity)), file=sys.stderr)
    print("room codes: " + ", ".join(sorted({r.room_code for r in rows})), file=sys.stderr)
    if not args.write:
        return 0

    try:
        result = load_batch(args.faculty.upper(), rows, supabase_url, service_key)
    except (ImporterError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)  # the key is never part of a message
        return 1
    if result.accepted:
        print(f"written: batch {result.batch_id} is now the active {args.faculty.upper()} timetable", file=sys.stderr)
        return 0
    print(f"REJECTED: batch {result.batch_id} recorded as rejected, the previous timetable stays active:", file=sys.stderr)
    for reason in result.reasons:
        print(f"  - {reason}", file=sys.stderr)
    return 3


if __name__ == "__main__":
    sys.exit(main())
