"""python -m schedule_import --faculty fmi --dry-run [--url <semester>] [--building fsega --building dc]
python -m schedule_import --faculty fmi --dry-run --from-file <file.html>

Without --from-file the timetable is downloaded. Rows go to stdout as JSON, a summary goes to
stderr. Nothing is written anywhere, except the raw pages with --save-raw.
"""

import argparse
import json
import sys
import time
from collections import Counter
from dataclasses import asdict
from pathlib import Path

from .adapters import ADAPTERS
from .adapters.base import ImporterError
from .catalog import drop_pseudo_rooms
from .fetch import Fetcher

DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="schedule_import", description="Timetable importer (dry run only)")
    parser.add_argument("--faculty", required=True, choices=sorted(ADAPTERS))
    parser.add_argument("--dry-run", action="store_true", help="required: print rows, write nothing")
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

    if not args.dry_run:
        print("error: only --dry-run is supported for now; nothing is written anywhere.", file=sys.stderr)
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
    return 0


if __name__ == "__main__":
    sys.exit(main())
