"""MAT-03 years worked from merged date ranges (TC-71)."""
import datetime as dt

import pytest

from app.matchers.rules import find_date_ranges, total_years, two_digit_year

TODAY = dt.date(2026, 10, 6)


def test_overlapping_ranges_are_counted_once():                              # TC-71
    assert total_years(["Jan 2021 – Dec 2022", "Jun 2022 – Jun 2023"], TODAY) == 2.5


def test_month_ranges_include_both_end_months():
    assert total_years(["06/2021 - 11/2021"], TODAY) == 0.5


def test_present_runs_until_today():
    # March 2022 .. October 2026 inclusive = 56 months
    assert total_years(["March 2022 - Present"], TODAY) == round(56 / 12, 1)


def test_year_only_ranges():
    assert total_years(["2019 - 2021"], TODAY) == 2.0
    assert total_years(["2021 - 2021"], TODAY) == 1.0


def test_duplicate_ranges_are_counted_once():
    assert total_years(["Jan 2020 - Dec 2020", "January 2020 to December 2020"], TODAY) == 1.0


def test_no_dates_means_zero_years():
    assert total_years([], TODAY) == 0.0
    assert total_years(["sometime last year"], TODAY) == 0.0


def test_find_date_ranges_in_experience_text():
    text = "Cashier — Kabayan Mart\nMarch 2022 – Present\nBagger\n2019 - 2021"
    assert find_date_ranges(text) == ["March 2022 – Present", "2019 - 2021"]


# ------------------------------------------------------------------ item 90 (owner, Dec 22, 2026; flagged)
@pytest.mark.parametrize("word", ["Mart", "Mary", "Mayor", "Marketing", "Junior", "Decor", "Kamay", "Octavio", "Augusto"])
def test_a_word_that_starts_like_a_month_is_no_month(word):
    assert find_date_ranges(f"{word} 2019 - 2021") == ["2019 - 2021"]
    assert total_years(find_date_ranges(f"{word} 2019 - 2021"), TODAY) == 2.0


@pytest.mark.parametrize("month", ["Jan", "Jan.", "January", "Feb", "March", "Apr.", "May", "Jun", "June", "Jul",
                                   "July", "Aug", "Sep", "Sept", "Sept.", "September", "Oct", "Nov.", "December", "DEC"])
def test_whole_month_names_and_their_abbreviations_are_months(month):
    assert find_date_ranges(f"{month} 2020 - {month} 2021") == [f"{month} 2020 - {month} 2021"]


def test_a_month_and_its_year_are_on_the_same_line():
    """"Kabayan Mart" / "2019 - 2021" was read as "March 2019"; it is 2019 - 2021 (2.0 years)."""
    assert find_date_ranges("Cashier - Kabayan Mart\n2019 - 2021") == ["2019 - 2021"]
    assert total_years(find_date_ranges("Cashier, Kabayan Mart\n2019-2021"), TODAY) == 2.0
    assert find_date_ranges("Jan\n2020 - Dec 2021") == ["2020 - Dec 2021"]


def test_a_range_that_wraps_at_the_dash_is_still_read_as_before():
    """The dash may be followed by a line break (today's reading kept: 24 months)."""
    assert find_date_ranges("Jan 2020 -\nDec 2021") == ["Jan 2020 -\nDec 2021"]
    assert total_years(find_date_ranges("Jan 2020 -\nDec 2021"), TODAY) == 2.0


@pytest.mark.parametrize("text, years", [
    ("Jan. '20 - Dec. '21", 2.0), ("Jan ’20 – Present", round(82 / 12, 1)), ("Jan. ‘20 - Dec. ′21", 2.0),
    ("Jan '49 - Feb '49", 0.0),                       # 2049: after this month, so nothing to the total years
    ("Jan '50 - Dec '50", 1.0),                       # 1950
    ("Jan '45 - Present", 0.0), ("Jan '20 - Dec '45", 0.0),   # a two-digit year in the future adds nothing
])
def test_two_digit_years_need_an_apostrophe_and_a_month(text, years):
    assert total_years(find_date_ranges(text), TODAY) == years


@pytest.mark.parametrize("text", ["Jan 20 - Dec 21", "06/21 - 08/22", "20-21", "'20 - '21", "'19 - '21"])
def test_unclear_two_digit_forms_are_no_date_range(text):
    assert find_date_ranges(text) == []


def test_the_pivot_is_fixed():
    assert (two_digit_year(0), two_digit_year(49), two_digit_year(50), two_digit_year(99)) == (2000, 2049, 1950, 1999)
