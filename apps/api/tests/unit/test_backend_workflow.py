"""The required Backend check passes only when every parallel part of it passed."""

import subprocess
from pathlib import Path
from typing import Any

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[4]
JOBS: dict[str, Any] = yaml.safe_load((ROOT / ".github/workflows/ci.yml").read_text())["jobs"]
# The name the main branch ruleset requires.
REQUIRED = "Backend (lint, types, boundaries, tests)"


def commands(job: str) -> str:
    return "\n".join(step.get("run", "") for step in JOBS[job]["steps"])


def test_the_required_check_waits_for_every_part_and_always_reports() -> None:
    gate = JOBS["backend"]
    assert gate["name"] == REQUIRED
    assert set(gate["needs"]) == {"backend-checks", "backend-tests"}
    # Without always(), a failed part would skip this job, and GitHub counts a skipped
    # required check as passed.
    assert gate["if"] == "always()"


@pytest.mark.parametrize("result", ["failure", "cancelled", "skipped"])
@pytest.mark.parametrize("part", ["CHECKS", "TESTS"])
def test_the_gate_fails_unless_both_parts_succeeded(part: str, result: str) -> None:
    step = JOBS["backend"]["steps"][0]
    assert step["env"] == {
        "CHECKS": "${{ needs.backend-checks.result }}",
        "TESTS": "${{ needs.backend-tests.result }}",
    }
    env = {"CHECKS": "success", "TESTS": "success"}

    def run(env: dict[str, str]) -> int:
        return subprocess.run(["bash", "-e", "-c", step["run"]], env=env).returncode

    assert run(env) == 0
    assert run({**env, part: result}) != 0


def test_the_matrix_runs_every_shard_with_the_services_required() -> None:
    job = JOBS["backend-tests"]
    shards = job["strategy"]["matrix"]["shard"]
    assert shards == list(range(1, len(shards) + 1))
    assert job["strategy"]["fail-fast"] is False
    assert f"--shard ${{{{ matrix.shard }}}}/{len(shards)}" in commands("backend-tests")
    assert "-m 'not performance'" in commands("backend-tests")
    assert job["env"]["LISTENUP_REQUIRE_DB"] == "1"
    assert job["env"]["LISTENUP_REQUIRE_S3"] == "1"


def test_no_backend_check_was_lost_in_the_split() -> None:
    checks = commands("backend-checks")
    for command in [
        "ruff check .", "ruff format --check .", "uv run mypy", "lint-imports",
        "alembic upgrade head", "alembic downgrade -1", "alembic check",
        "pytest -m performance --no-cov",
    ]:  # fmt: skip
        assert command in checks, command
    assert "coverage combine" in commands("backend")
