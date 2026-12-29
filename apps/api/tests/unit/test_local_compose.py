"""The local stack uses passwords that are public in this repository, so its ports must
stay on the developer's own machine (NFR-SEC-1)."""

import os
import subprocess
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[4]


def test_every_published_port_is_bound_to_loopback() -> None:
    text = (ROOT / "infra/compose/compose.yml").read_text(encoding="utf-8")
    services = yaml.safe_load(text)["services"]
    published = {
        (name, str(port)) for name, service in services.items() for port in service.get("ports", [])
    }
    assert published, "no published ports found; the check would pass on nothing"
    exposed = {(name, port) for name, port in published if not port.startswith("127.0.0.1:")}
    assert exposed == set()


def test_text_files_keep_unix_line_endings_on_every_platform() -> None:
    """Prompt files are locked by hash and mounted into Linux containers (NFR-AI-5)."""
    rules = (ROOT / ".gitattributes").read_text(encoding="utf-8").splitlines()
    assert "* text=auto eol=lf" in rules


@pytest.mark.parametrize(
    ("listed", "ready"),
    [("  listenup\tsize:12", True), ("  listenup-old\tsize:12", False), ("", False)],
)
def test_the_bucket_step_succeeds_only_when_the_bucket_exists(
    tmp_path: Path, listed: str, ready: bool
) -> None:
    """SeaweedFS exits 1 when the bucket is already there, as on every start but the first;
    the media worker waits for this step to succeed."""
    weed = tmp_path / "weed"
    weed.write_text(
        '#!/bin/sh\nread -r command\ncase "$command" in\n'
        '*create*) echo "error: bucket listenup already exists"; exit 1 ;;\n'
        f"*list*) printf '%s\\n' '{listed}' ;;\nesac\n",
        encoding="utf-8",
        newline="\n",
    )
    weed.chmod(0o755)
    text = (ROOT / "infra/compose/compose.yml").read_text(encoding="utf-8")
    entrypoint = yaml.safe_load(text)["services"]["storage-bucket"]["entrypoint"]
    environment = {**os.environ, "PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}"}
    result = subprocess.run(entrypoint, env=environment, capture_output=True, timeout=30)
    assert (result.returncode == 0) is ready, result.stdout + result.stderr
