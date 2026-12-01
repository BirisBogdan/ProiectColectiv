"""Writing a timetable import to Supabase, in batches (TODO-27).

An import is a batch. It replaces the active batch of its faculty only if it passes the checks
below; otherwise it is recorded as rejected, with the reason, and the last good timetable stays
(CLAUDE.md section 3.3). The checks are plain functions with no database and no network, so
pytest runs them directly.
"""

from collections.abc import Callable, Iterable
from dataclasses import dataclass

from .adapters.base import ImporterError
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


# --- writing to Supabase ------------------------------------------------------------------------

STATE_PATH = "/rest/v1/rpc/schedule_import_state"
ACTIVATE_PATH = "/rest/v1/rpc/activate_schedule_batch"
REJECT_PATH = "/rest/v1/rpc/reject_schedule_batch"


class LoadError(ImporterError):
    """Supabase answered something this program does not understand. Never turned into a success."""


@dataclass(frozen=True)
class LoadResult:
    batch_id: int
    accepted: bool  # True: the batch is now the active one. False: recorded as rejected.
    reasons: list[str]  # why it was rejected; empty when accepted


def service_headers(service_key: str) -> dict[str, str]:
    """The key goes only into the request headers, never into a message or a log.
    The older service_role key is a JWT and also goes in Authorization; the newer secret keys
    ("sb_secret_...") go only in apikey (same rule as catalog.write)."""
    headers = {"apikey": service_key}
    if service_key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {service_key}"
    return headers


def row_payload(row: ScheduleRow) -> dict:
    """One row as the SQL function activate_schedule_batch reads it. `end` and `group` are
    reserved words in SQL, so the keys are the column names of room_schedule."""
    return {
        "room_code": row.room_code,
        "day": row.day,
        "start_time": row.start,
        "end_time": row.end,
        "subject": row.subject,
        "group_name": row.group,
        "parity": row.parity,
    }


def load_batch(
    faculty_id: str,
    rows: list[ScheduleRow],
    supabase_url: str,
    service_key: str,
    post: Callable | None = None,
) -> LoadResult:
    """Checks the rows, then either makes them the faculty's active batch or records a rejected
    batch with the reasons. A rejected import never touches the active batch, so the last good
    timetable stays (CLAUDE.md section 3.3). Exactly one write call is made, so there is no
    half-written import."""
    if post is None:
        from .fetch import post_json as post
    base = supabase_url.rstrip("/")
    headers = service_headers(service_key)

    state = post(base + STATE_PATH, {"p_faculty_id": faculty_id}, headers)
    if not isinstance(state, dict) or not isinstance(state.get("room_codes"), list):
        raise LoadError(f"unexpected answer from schedule_import_state: {str(state)[:200]}")

    reasons = check_batch(rows, state["room_codes"], state.get("active_row_count"))
    if reasons:
        batch_id = post(
            base + REJECT_PATH,
            {"p_faculty_id": faculty_id, "p_row_count": len(rows), "p_reason": "; ".join(reasons)},
            headers,
        )
    else:
        batch_id = post(base + ACTIVATE_PATH, {"p_faculty_id": faculty_id, "p_rows": [row_payload(r) for r in rows]}, headers)

    if not isinstance(batch_id, int) or isinstance(batch_id, bool):
        raise LoadError(f"unexpected answer, expected a batch id: {str(batch_id)[:200]}")
    return LoadResult(batch_id, accepted=not reasons, reasons=reasons)
