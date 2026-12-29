"""Pull requests build the backend images only when an image build input changed."""

import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[4] / ".github/scripts/backend-images-changed.sh"


def git(root: Path, *args: str) -> str:
    return subprocess.check_output(["git", *args], cwd=root, text=True).strip()


@pytest.mark.parametrize(
    ("path", "event", "expected"),
    [
        ("apps/api/uv.lock", "pull_request", "true"),
        ("infra/docker/backend.Dockerfile", "pull_request", "true"),
        ("infra/docker/web.Dockerfile", "pull_request", "false"),
        ("apps/web/src/App.tsx", "pull_request", "false"),
        ("apps/web/src/App.tsx", "push", "true"),
    ],
)
def test_image_builds_follow_their_inputs(
    tmp_path: Path, path: str, event: str, expected: str
) -> None:
    git(tmp_path, "init", "-b", "main")
    git(tmp_path, "config", "user.name", "Test")
    git(tmp_path, "config", "user.email", "test@example.invalid")
    git(tmp_path, "commit", "--allow-empty", "-m", "initial")
    base = git(tmp_path, "rev-parse", "HEAD")
    changed = tmp_path / path
    changed.parent.mkdir(parents=True)
    changed.write_text("changed")
    git(tmp_path, "add", ".")
    git(tmp_path, "commit", "-m", "change")
    result = subprocess.check_output(
        ["bash", str(SCRIPT)],
        cwd=tmp_path,
        text=True,
        env={**os.environ, "BASE_SHA": base, "HEAD_SHA": "HEAD", "EVENT_NAME": event},
    )
    assert result.strip() == expected
