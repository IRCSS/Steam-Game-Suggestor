from __future__ import annotations

from dataclasses import replace
from datetime import date

from app.domain.models import Game
from app.domain.timeline import default_window, months_before, parse_release_date, timeline


def test_parses_steam_english_dates() -> None:
    assert parse_release_date("Jul 21, 2025") == date(2025, 7, 21)
    assert parse_release_date("Nov 6, 2025") == date(2025, 11, 6)
    assert parse_release_date("21 Jul, 2025") == date(2025, 7, 21)
    assert parse_release_date("September 3, 2026") == date(2026, 9, 3)
    assert parse_release_date("Sept 3, 2026") == date(2026, 9, 3)
    assert parse_release_date("2026-01-31") == date(2026, 1, 31)


def test_imprecise_or_invalid_dates_are_not_guessed() -> None:
    for text in (
        "",
        None,
        "Coming soon",
        "Q1 2026",
        "2026",
        "Nov 2025",
        "Feb 30, 2026",
        "Foo 1, 2026",
    ):
        assert parse_release_date(text) is None


def test_months_before_clamps_to_month_end() -> None:
    assert months_before(date(2026, 12, 7), 3) == date(2026, 9, 7)
    assert months_before(date(2026, 5, 31), 3) == date(2026, 2, 28)
    assert months_before(date(2026, 2, 15), 3) == date(2025, 11, 15)
    assert default_window(date(2026, 12, 7)) == (date(2026, 9, 7), date(2026, 12, 7))


def _game(appid: int, released: str | None, year: int = 2026) -> Game:
    base = Game(
        appid=appid, name=f"G{appid}", short_description="", release_year=year, price=10.0,
        tags=(), total_reviews=100, review_score=90.0, estimated_revenue=45_000,
        revenue_rank_in_year=1, qualifying_games_in_year=1, revenue_percentile_in_year=100.0,
    )  # fmt: skip
    return replace(base, release_date=released)


def test_timeline_keeps_the_window_inclusive_and_sorted() -> None:
    games = [
        _game(3, "Dec 7, 2026"),  # end day: included
        _game(1, "Sep 7, 2026"),  # start day: included
        _game(2, "Sep 6, 2026"),  # a day early
        _game(4, "Oct 1, 2026"),
        _game(5, None),  # legacy, year only: counted, not placed
        _game(6, None, year=2020),  # other year: not counted
        _game(7, "Coming soon"),
    ]
    result = timeline(games, date(2026, 9, 7), date(2026, 12, 7))
    assert [d.game.appid for d in result.games] == [1, 4, 3]
    assert result.undated == 2
