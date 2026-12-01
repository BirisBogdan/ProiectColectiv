import json

import pytest
from conftest import Page

from schedule_import.fetch import FetchError
from schedule_import.load import (
    ACTIVATE_PATH,
    MAX_LISTED_CODES,
    MIN_ROW_RATIO,
    REJECT_PATH,
    STATE_PATH,
    LoadError,
    check_batch,
    load_batch,
    row_payload,
    service_headers,
)
from schedule_import.models import ScheduleRow

KNOWN = {"C310", "C510", "5/I"}


def row(code: str = "C310") -> ScheduleRow:
    return ScheduleRow(code, 1, "08:00", "10:00", "Baze de date", "I3", "all")


def rows(n: int, code: str = "C310") -> list[ScheduleRow]:
    return [row(code) for _ in range(n)]


def test_a_good_batch_has_no_reasons():
    assert check_batch(rows(100), KNOWN, active_row_count=100) == []


def test_the_first_import_has_nothing_to_compare_with():
    assert check_batch(rows(3), KNOWN, active_row_count=None) == []
    assert check_batch(rows(3), KNOWN, active_row_count=0) == []


def test_an_empty_batch_is_rejected():
    assert check_batch([], KNOWN, active_row_count=None) == ["the import has no rows"]


def test_an_empty_batch_gives_one_reason_not_two():
    assert len(check_batch([], KNOWN, active_row_count=100)) == 1


def test_exactly_70_percent_passes_and_one_row_less_does_not():
    assert MIN_ROW_RATIO == 0.7
    assert check_batch(rows(70), KNOWN, active_row_count=100) == []
    (reason,) = check_batch(rows(69), KNOWN, active_row_count=100)
    assert "69 rows" in reason and "70%" in reason and "100" in reason


def test_a_bigger_batch_passes():
    assert check_batch(rows(500), KNOWN, active_row_count=100) == []


def test_an_unknown_room_code_rejects_the_batch_and_is_named():
    batch = rows(5) + [row("ZZZ")]
    (reason,) = check_batch(batch, KNOWN, active_row_count=None)
    assert "ZZZ" in reason and "(1)" in reason


def test_unknown_codes_are_listed_once_and_sorted():
    batch = [row("B2"), row("A1"), row("B2"), row("C310")]
    (reason,) = check_batch(batch, KNOWN, active_row_count=None)
    assert "(2)" in reason and "A1, B2" in reason


def test_a_long_list_of_unknown_codes_is_cut_but_counted():
    batch = [row(f"X{i:03d}") for i in range(MAX_LISTED_CODES + 5)]
    (reason,) = check_batch(batch, KNOWN, active_row_count=None)
    assert f"({MAX_LISTED_CODES + 5})" in reason
    assert "and 5 more" in reason
    assert f"X{MAX_LISTED_CODES - 1:03d}" in reason and f"X{MAX_LISTED_CODES:03d}" not in reason


def test_every_problem_is_reported_not_only_the_first():
    reasons = check_batch(rows(10, "ZZZ"), KNOWN, active_row_count=100)
    assert len(reasons) == 2


def test_known_codes_can_be_any_iterable():
    assert check_batch(rows(2, "C510"), iter(["C510"]), active_row_count=None) == []


def test_a_pseudo_room_that_reached_the_checks_is_unknown():
    # drop_pseudo_rooms removes these before the checks; if one is left, the batch is refused
    (reason,) = check_batch([row("Virtual")], KNOWN, active_row_count=None)
    assert "Virtual" in reason


# --- writing to Supabase ------------------------------------------------------------------------------

URL = "http://127.0.0.1:54321"


def fake_supabase(state, batch_id=7):
    """A `post` that records the calls and answers like the three SQL functions."""
    calls = []

    def post(url, body, headers):
        calls.append((url.removeprefix(URL), body, headers))
        if url.endswith(STATE_PATH):
            return state
        return batch_id

    post.calls = calls
    return post


def state(active_row_count=None, codes=("C310", "C510", "5/I")):
    return {"active_row_count": active_row_count, "room_codes": list(codes)}


def test_row_payload_uses_the_column_names_of_room_schedule():
    assert row_payload(row("C510")) == {
        "room_code": "C510",
        "day": 1,
        "start_time": "08:00",
        "end_time": "10:00",
        "subject": "Baze de date",
        "group_name": "I3",
        "parity": "all",
    }


def test_the_service_key_goes_in_the_headers_as_the_catalog_does_it():
    assert service_headers("sb_secret_abc") == {"apikey": "sb_secret_abc"}
    assert service_headers("eyJhbGciOi.x.y") == {"apikey": "eyJhbGciOi.x.y", "Authorization": "Bearer eyJhbGciOi.x.y"}


def test_a_good_batch_is_activated_with_one_write_call():
    post = fake_supabase(state(active_row_count=100), batch_id=7)
    result = load_batch("FMI", rows(80), URL + "/", "sb_secret_abc", post=post)
    assert (result.batch_id, result.accepted, result.reasons) == (7, True, [])
    assert [path for path, _, _ in post.calls] == [STATE_PATH, ACTIVATE_PATH]
    _, body, headers = post.calls[1]
    assert body["p_faculty_id"] == "FMI" and len(body["p_rows"]) == 80
    assert body["p_rows"][0]["room_code"] == "C310"
    assert headers == {"apikey": "sb_secret_abc"}


def test_a_suspicious_batch_is_recorded_as_rejected_and_never_activated():
    post = fake_supabase(state(active_row_count=100), batch_id=8)
    result = load_batch("FMI", rows(10), URL, "k", post=post)
    assert (result.batch_id, result.accepted) == (8, False)
    assert "70%" in result.reasons[0]
    assert [path for path, _, _ in post.calls] == [STATE_PATH, REJECT_PATH]
    _, body, _ = post.calls[1]
    assert body["p_row_count"] == 10 and "70%" in body["p_reason"]
    assert "p_rows" not in body  # a rejected batch sends no rows


def test_an_unknown_room_code_is_rejected_with_the_code_in_the_reason():
    post = fake_supabase(state())
    result = load_batch("FMI", rows(5) + [row("ZZZ")], URL, "k", post=post)
    assert not result.accepted
    assert "ZZZ" in post.calls[-1][1]["p_reason"]


def test_an_empty_import_is_rejected_not_activated():
    post = fake_supabase(state(active_row_count=100))
    result = load_batch("FMI", [], URL, "k", post=post)
    assert not result.accepted
    assert [path for path, _, _ in post.calls] == [STATE_PATH, REJECT_PATH]
    assert post.calls[1][1]["p_row_count"] == 0


def test_several_reasons_are_joined_in_one_text():
    post = fake_supabase(state(active_row_count=100))
    load_batch("FMI", rows(10, "ZZZ"), URL, "k", post=post)
    reason = post.calls[-1][1]["p_reason"]
    assert "70%" in reason and "ZZZ" in reason and "; " in reason


@pytest.mark.parametrize("answer", [None, [], {"active_row_count": 3}, {"room_codes": "C310"}])
def test_an_unexpected_state_is_an_error_and_nothing_is_written(answer):
    post = fake_supabase(answer)
    with pytest.raises(LoadError):
        load_batch("FMI", rows(3), URL, "k", post=post)
    assert [path for path, _, _ in post.calls] == [STATE_PATH]


@pytest.mark.parametrize("answer", [None, "7", 7.5, True, {"id": 7}])
def test_an_unexpected_batch_id_is_an_error_without_the_key(answer):
    post = fake_supabase(state(), batch_id=answer)
    with pytest.raises(LoadError) as exc:
        load_batch("FMI", rows(3), URL, "secret-key", post=post)
    assert "secret-key" not in str(exc.value)


def test_a_failed_call_is_not_swallowed():
    def post(url, body, headers):
        raise FetchError("HTTP 401: permission denied")

    with pytest.raises(FetchError):
        load_batch("FMI", rows(3), URL, "k", post=post)


def test_load_batch_talks_to_a_real_server_in_the_right_order(site):
    root = site.base.split("/files/")[0]
    json_page = lambda value: Page(json.dumps(value).encode(), content_type="application/json")  # noqa: E731
    site.pages[STATE_PATH] = json_page(state(active_row_count=100))
    site.pages[ACTIVATE_PATH] = json_page(11)
    result = load_batch("FMI", rows(90), root, "secret-key")
    assert (result.batch_id, result.accepted) == (11, True)
    assert [p["path"] for p in site.posts] == [STATE_PATH, ACTIVATE_PATH]
    assert site.posts[1]["headers"]["apikey"] == "secret-key"
    assert len(site.posts[1]["body"]["p_rows"]) == 90
