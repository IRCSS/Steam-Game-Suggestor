"""Release timeline: games placed on their exact Steam release date. Pure functions, no I/O.

Only Steam store refreshes carry an exact date (e.g. "Jul 21, 2025"); the legacy import has the
release year only. Games without an exact date are counted, never guessed onto a day.
"""

from __future__ import annotations

import calendar
import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date

from app.domain.models import Game

# English on purpose (the store is asked with l=english); calendar's names follow the OS locale.
_MONTH_NAMES = (
    "january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december",
)  # fmt: skip
_MONTHS = {name[:3]: i for i, name in enumerate(_MONTH_NAMES, 1)}
_MONTHS.update({name: i for i, name in enumerate(_MONTH_NAMES, 1)})
_MONTHS["sept"] = 9
_MONTH_DAY_YEAR = re.compile(r"^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$")  # Jul 21, 2025
_DAY_MONTH_YEAR = re.compile(r"^(\d{1,2})\s+([A-Za-z]+)\.?,?\s+(\d{4})$")  # 21 Jul, 2025
_ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")  # 2025-07-21

DEFAULT_WINDOW_MONTHS = 3


def _make(year: int, month: int | None, day: int) -> date | None:
    if month is None:
        return None
    try:
        return date(year, month, day)
    except ValueError:
        return None


def parse_release_date(text: str | None) -> date | None:
    """Steam's English release date text -> date. None for "Coming soon", "Q1 2026", "2026"."""
    value = (text or "").strip()
    if match := _MONTH_DAY_YEAR.match(value):
        month, day, year = match.groups()
        return _make(int(year), _MONTHS.get(month.lower()), int(day))
    if match := _DAY_MONTH_YEAR.match(value):
        day, month, year = match.groups()
        return _make(int(year), _MONTHS.get(month.lower()), int(day))
    if match := _ISO.match(value):
        year, month, day = match.groups()
        return _make(int(year), int(month), int(day))
    return None


def months_before(day: date, months: int) -> date:
    """Same day of the month, `months` earlier (clamped: May 31 - 3 months = Feb 28/29)."""
    index = day.year * 12 + (day.month - 1) - months
    year, month = divmod(index, 12)
    month += 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def default_window(today: date) -> tuple[date, date]:
    return months_before(today, DEFAULT_WINDOW_MONTHS), today


@dataclass(frozen=True, slots=True)
class DatedGame:
    game: Game
    released: date


@dataclass(frozen=True, slots=True)
class Timeline:
    games: list[DatedGame]  # released within the window, oldest first
    undated: int  # games of the window's years without an exact release date (not shown)


def timeline(games: Iterable[Game], start: date, end: date) -> Timeline:
    """Games released in [start, end] (both inclusive), sorted by date then AppID."""
    dated: list[DatedGame] = []
    undated = 0
    for game in games:
        released = parse_release_date(game.release_date)
        if released is None:
            if start.year <= game.release_year <= end.year:
                undated += 1
        elif start <= released <= end:
            dated.append(DatedGame(game, released))
    dated.sort(key=lambda d: (d.released, d.game.appid))
    return Timeline(dated, undated)
