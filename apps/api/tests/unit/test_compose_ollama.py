"""The opt-in local Ollama override (ADR 0037, ADR 0046; FR-BL-6, NFR-AI-2, NFR-AI-7).

These read the files as data. They prove the wiring, not that the model runs or is fast
enough: that needs the live stack.
"""

from pathlib import Path
from typing import Any

import yaml

from listenup.ai.config import DEFAULT_CONFIG, AIConfig, load_config
from listenup.ai.policy import CallContext, eligible
from listenup.ai.ports import Role

REPO = Path(__file__).resolve().parents[4]
OVERRIDE = REPO / "infra/compose/compose.ollama.yml"
LOCAL_CONFIG = REPO / "infra/compose/ai.ollama.yaml"
MOUNTED = "/etc/listenup/ai.ollama.yaml"


def services(path: Path) -> dict[str, dict[str, Any]]:
    loaded: dict[str, dict[str, Any]] = yaml.safe_load(path.read_text(encoding="utf-8"))["services"]
    return loaded


def eligible_text_providers(config: AIConfig) -> list[str]:
    # Grading calls the gateway without a context, so nothing hosted can qualify.
    entries = config.providers(Role.TEXT_AI)
    return [e.provider for e in entries if eligible(e, CallContext(), Role.TEXT_AI)]


def test_the_override_points_only_api_and_worker_at_the_mounted_config() -> None:
    changed = services(OVERRIDE)
    # No other service changes, so `llm` still publishes no port and stays in its profile.
    assert set(changed) == {"api", "worker"}
    for name, service in changed.items():
        assert set(service) == {"environment", "volumes"}, name
        assert service["environment"] == {"LISTENUP_AI_CONFIG": MOUNTED}, name
        (mount,) = service["volumes"]
        assert mount["type"] == "bind", name
        assert mount["target"] == MOUNTED, name
        assert mount["read_only"] is True, name
        # A mistyped path must fail, not become an empty directory.
        assert mount["bind"] == {"create_host_path": False}, name
        # Compose resolves it from the first -f file, compose.yaml in the repository root.
        assert (REPO / mount["source"]).resolve() == LOCAL_CONFIG.resolve(), name


def test_the_local_config_makes_only_ollama_eligible_for_text() -> None:
    assert eligible_text_providers(load_config(LOCAL_CONFIG)) == ["ollama"]


def test_the_local_config_differs_from_the_shipped_one_only_in_the_ollama_switches() -> None:
    """Models, tasks, budgets and time limits must follow ai.yaml when it changes."""
    expected = load_config(DEFAULT_CONFIG).model_dump(mode="json")
    (ollama,) = [e for e in expected["roles"]["text_ai"] if e["provider"] == "ollama"]
    ollama["enabled"] = ollama["accepted"] = True
    assert load_config(LOCAL_CONFIG).model_dump(mode="json") == expected


def test_the_default_start_leaves_text_ai_off() -> None:
    assert eligible_text_providers(load_config(DEFAULT_CONFIG)) == []
    dev = services(REPO / "infra/compose/compose.yml")
    assert not [n for n, s in dev.items() if "LISTENUP_AI_CONFIG" in s.get("environment", {})]
    assert dev["llm"]["profiles"] == ["llm"]
    assert "ports" not in dev["llm"]
    root = yaml.safe_load((REPO / "compose.yaml").read_text(encoding="utf-8"))
    assert root == {"include": ["infra/compose/compose.yml"]}
