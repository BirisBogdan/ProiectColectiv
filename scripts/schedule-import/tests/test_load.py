from schedule_import.load import MAX_LISTED_CODES, MIN_ROW_RATIO, check_batch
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
