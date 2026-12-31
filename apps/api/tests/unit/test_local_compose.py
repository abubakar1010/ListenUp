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


@pytest.mark.parametrize("first", ["172.18.0.1", "172.19.0.4"])
def test_storage_announces_its_address_on_the_default_network(tmp_path: Path, first: str) -> None:
    """Storage is on two networks and by default announces whichever Docker lists first. The
    bucket step cannot reach the isolated media network, and the media worker waits for it."""
    route = "1.1.1.1 via 172.19.0.1 dev eth1  src 172.19.0.4"
    stubs = {
        "ip": f'case "$*" in *"route get"*) echo "{route}" ;; *) echo "{first}" ;; esac',
        "start": """printf '%s\\n' "$@" """,
    }
    for name, body in stubs.items():
        stub = tmp_path / name
        stub.write_text(f"#!/bin/sh\n{body}\n", encoding="utf-8", newline="\n")
        stub.chmod(0o755)
    text = (ROOT / "infra/compose/compose.yml").read_text(encoding="utf-8")
    storage = yaml.safe_load(text)["services"]["storage"]
    # Compose turns "$$" into "$"; the image's own entry point is replaced by the stub.
    entrypoint = [
        part.replace("$$", "$").replace("/entrypoint.sh", "start")
        for part in storage.get("entrypoint", ["/entrypoint.sh"])
    ]
    environment = {**os.environ, "PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}"}
    result = subprocess.run(
        [*entrypoint, *storage["command"].split()],
        env=environment,
        capture_output=True,
        text=True,
        timeout=30,
    )
    arguments = result.stdout.split()
    assert arguments[0] == "server", result.stderr
    assert "-ip=172.19.0.4" in arguments
    # Never on every interface: the admin ports stay off the media worker's network.
    assert not [argument for argument in arguments if argument.startswith("-ip.bind")]
