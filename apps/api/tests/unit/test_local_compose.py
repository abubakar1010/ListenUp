"""The local stack uses passwords that are public in this repository, so its ports must
stay on the developer's own machine (NFR-SEC-1)."""

from pathlib import Path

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
