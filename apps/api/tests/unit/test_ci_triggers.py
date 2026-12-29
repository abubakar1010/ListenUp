"""Each change is checked once: branches through their pull request, main on push."""

from pathlib import Path

import pytest
import yaml

WORKFLOWS = Path(__file__).resolve().parents[4] / ".github/workflows"


@pytest.mark.parametrize("name", ["ci.yml", "deploy-check.yml"])
def test_push_runs_only_on_main_and_pull_requests_still_run(name: str) -> None:
    # PyYAML reads the bare key `on` as the boolean True.
    triggers = yaml.safe_load((WORKFLOWS / name).read_text())[True]
    assert triggers["push"]["branches"] == ["main"]
    assert "pull_request" in triggers
