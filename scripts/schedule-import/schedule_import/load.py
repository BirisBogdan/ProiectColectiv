"""Writing a timetable import to Supabase, in batches (TODO-27).

An import is a batch. It replaces the active batch of its faculty only if it passes the checks
below; otherwise it is recorded as rejected, with the reason, and the last good timetable stays
(CLAUDE.md section 3.3). The checks are plain functions with no database and no network, so
pytest runs them directly.
"""

from collections.abc import Iterable

from .models import ScheduleRow

# A new batch with fewer rows than this share of the active batch is suspicious: a faculty
# changing its site can make the parser find only part of the pages. 70% still allows a normal
# change of the timetable between two imports.
MIN_ROW_RATIO = 0.7

# Rooms listed by name in a reason; the rest are only counted, so a reason stays readable.
MAX_LISTED_CODES = 20


def check_batch(rows: list[ScheduleRow], known_codes: Iterable[str], active_row_count: int | None) -> list[str]:
    """Why this batch must be rejected. An empty list means the batch passed.

    known_codes: the room codes in the `rooms` table.
    active_row_count: rows of the faculty's active batch, or None when it has none (first import:
    there is nothing to compare with).
    """
    reasons: list[str] = []

    if not rows:
        reasons.append("the import has no rows")
    elif active_row_count and len(rows) < MIN_ROW_RATIO * active_row_count:
        reasons.append(
            f"{len(rows)} rows, fewer than {MIN_ROW_RATIO:.0%} of the {active_row_count} rows of the active batch"
        )

    unknown = sorted({r.room_code for r in rows} - set(known_codes))
    if unknown:
        listed = ", ".join(unknown[:MAX_LISTED_CODES])
        more = f" and {len(unknown) - MAX_LISTED_CODES} more" if len(unknown) > MAX_LISTED_CODES else ""
        reasons.append(f"room codes not in the catalog ({len(unknown)}): {listed}{more}")

    return reasons
