"""Desktop runtime behaviour: quiet request logging for polled endpoints, API activity tracking,
and the launcher's browser-mode shutdown rule (closing the notice must not stop the app)."""

from __future__ import annotations

import importlib.util
import logging
from collections.abc import Iterator
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import REPO_ROOT


class Collect(logging.Handler):
    def __init__(self) -> None:
        super().__init__()
        self.paths: list[str] = []

    def emit(self, record: logging.LogRecord) -> None:
        if record.getMessage() == "request":
            self.paths.append(str(vars(record)["path"]))


@pytest.fixture
def request_log() -> Iterator[Collect]:
    handler = Collect()
    logger = logging.getLogger("steam_study.http")
    logger.addHandler(handler)
    yield handler
    logger.removeHandler(handler)


def test_polled_endpoints_are_not_logged_but_others_and_failures_are(
    sample_client: TestClient, request_log: Collect
) -> None:
    assert sample_client.get("/api/health").status_code == 200
    assert sample_client.get("/api/data/jobs/current").status_code == 200
    assert sample_client.get("/api/research/job").status_code == 200
    assert sample_client.get("/api/meta").status_code == 200
    assert sample_client.get("/api/games/999999999").status_code == 404
    assert request_log.paths == ["/api/meta", "/api/games/999999999"]


def test_api_calls_update_last_activity(sample_client: TestClient) -> None:
    app: Any = sample_client.app
    app.state.last_api_call = 0.0
    sample_client.get("/api/health")  # the UI heartbeat
    assert app.state.last_api_call > 0.0


def load_launcher() -> ModuleType:
    spec = importlib.util.spec_from_file_location("launcher", REPO_ROOT / "desktop" / "launcher.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_browser_mode_stops_only_when_idle_and_no_job_runs() -> None:
    launcher: Any = load_launcher()
    idle = launcher.BROWSER_IDLE_SECONDS
    assert not launcher.browser_session_over(100.0, 100.0 + idle - 1, False)  # tab still open
    assert launcher.browser_session_over(100.0, 100.0 + idle + 1, False)  # tab closed
    assert not launcher.browser_session_over(100.0, 100.0 + idle + 1, True)  # job still running
    assert "close this message to quit" not in launcher.BROWSER_MESSAGE.lower()


def test_build_writes_exe_config_for_network_drives(tmp_path: Path) -> None:
    spec = importlib.util.spec_from_file_location(
        "build_desktop", REPO_ROOT / "scripts" / "build_desktop.py"
    )
    assert spec is not None and spec.loader is not None
    build: Any = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(build)
    build.write_exe_config(tmp_path)
    text = (tmp_path / "SteamStudyTool.exe.config").read_text(encoding="utf-8")
    assert '<loadFromRemoteSources enabled="true"/>' in text
