"""Charts: recent releases on a time axis (POST /api/charts/timeline)."""

from __future__ import annotations

from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.domain.observations import ReviewsObservation, StoreObservation
from app.services import StudyService

FETCHED = "2026-12-01T10:00:00+00:00"


def add_release(
    service: StudyService, appid: int, released: date | str, reviews: int, price_cents: int = 1999
) -> None:
    text = (
        released if isinstance(released, str) else f"{released:%b} {released.day}, {released.year}"
    )
    year = released.year if isinstance(released, date) else None
    service.observations.append(
        StoreObservation(
            appid,
            FETCHED,
            "ok",
            "game",
            name=f"New {appid}",
            is_free=False,
            price_cents=price_cents,
            currency="USD",
            release_date_text=text,
            release_year=year,
        )
    )
    service.observations.append(
        ReviewsObservation(
            appid, FETCHED, reviews, round(reviews * 0.8), reviews - round(reviews * 0.8)
        )
    )


def service_of(client: TestClient) -> StudyService:
    return client.app.state.service  # type: ignore[attr-defined,no-any-return]


def test_default_window_is_the_last_three_months(sample_client: TestClient) -> None:
    service = service_of(sample_client)
    today = date.today()
    add_release(service, 9_000_001, today - timedelta(days=10), reviews=2000)
    add_release(service, 9_000_002, today - timedelta(days=200), reviews=2000)  # too old
    add_release(service, 9_000_003, today - timedelta(days=40), reviews=20)  # below the floor
    add_release(service, 9_000_004, "Coming soon", reviews=0)

    body = sample_client.post("/api/charts/timeline", json={}).json()
    assert body["end"] == today.isoformat()
    assert date.fromisoformat(body["start"]) < today - timedelta(days=85)
    assert [p["appid"] for p in body["points"]] == [9_000_001]
    point = body["points"][0]
    assert point["name"] == "New 9000001" and point["reviews"] == 2000
    assert point["price"] == 19.99 and point["score"] == 80.0
    assert point["revenue"] == round(2000 * 45 * 19.99)
    assert "est. revenue >= $100,000" in body["scope_label"]

    everything = sample_client.post(
        "/api/charts/timeline", json={"include_below_threshold": True}
    ).json()
    assert [p["appid"] for p in everything["points"]] == [9_000_003, 9_000_001]  # oldest first
    assert everything["points_total"] == 2


def test_custom_window_and_validation(sample_client: TestClient) -> None:
    service = service_of(sample_client)
    add_release(service, 9_000_010, date(2025, 3, 1), reviews=5000)
    add_release(service, 9_000_011, date(2025, 3, 31), reviews=5000)
    add_release(service, 9_000_012, date(2025, 4, 1), reviews=5000)

    body = sample_client.post(
        "/api/charts/timeline", json={"start": "2025-03-01", "end": "2025-03-31"}
    ).json()
    assert [p["release_date"] for p in body["points"]] == ["2025-03-01", "2025-03-31"]
    # Legacy 2025 games have the year only: counted, not placed on a day.
    legacy_2025 = [
        g for g in service.eligible(False, False, exclude_studies=False)
        if g.release_year == 2025 and g.release_date is None
    ]  # fmt: skip
    assert legacy_2025 and body["undated_count"] == len(legacy_2025)

    bad = sample_client.post(
        "/api/charts/timeline", json={"start": "2025-04-01", "end": "2025-03-01"}
    )
    assert bad.status_code == 422
