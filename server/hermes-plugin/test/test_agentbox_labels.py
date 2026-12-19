"""The agentbox-labels delegation backend against a real Hermes (run inside a Hermes checkout's venv):

    HERMES_SRC=~/hermes-agent python -m pytest server/hermes-plugin/test -q

Real plugin discovery and delegate_task against a temp HERMES_HOME; only building and running the child are
stubbed (as in Hermes' own tests/tools/test_delegation_backends.py), so the test reads the route each task got.
"""

import json
import os
import shutil
import sys
import types
from pathlib import Path

import pytest

HERMES = Path(os.environ.get("HERMES_SRC", "")).expanduser()
sys.path.insert(0, str(HERMES))
PLUGIN = Path(__file__).resolve().parents[1] / "agentbox-labels"

yaml = pytest.importorskip("hermes_yaml")
plugins_mod = pytest.importorskip("hermes_cli.plugins")


def _home(tmp_path, monkeypatch, profiles):
    home = tmp_path / ".hermes"
    shutil.copytree(PLUGIN, home / "plugins" / "agentbox-labels")
    for p in profiles:
        (home / "profiles" / p["name"]).mkdir(parents=True)
        (home / "profiles" / p["name"] / "config.yaml").write_text("model:\n  default: specialist-model\n", encoding="utf-8")
    (home / "config.yaml").write_text(yaml.safe_dump({
        "plugins": {"enabled": ["agentbox-labels"]},
        "delegation": {"backend": "agentbox-labels", "backends": {"agentbox-labels": {"profiles": profiles}}},
    }), encoding="utf-8")
    bundled = tmp_path / "bundled"
    bundled.mkdir()
    (bundled / "delegation").symlink_to(HERMES / "plugins" / "delegation", target_is_directory=True)
    monkeypatch.setenv("HOME", str(tmp_path / "os-home"))
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setattr(plugins_mod, "get_bundled_plugins_dir", lambda: bundled)
    manager = plugins_mod.PluginManager()
    manager.discover_and_load()
    return home, manager


@pytest.fixture
def recorded(monkeypatch):
    from tools import delegate_tool as dt
    built = []

    def build(**kwargs):
        built.append(kwargs)
        return types.SimpleNamespace(tool_progress_callback=None, model=kwargs.get("model"))

    monkeypatch.setattr(dt, "_build_child_preserving_parent_tools", build)
    monkeypatch.setattr(dt, "_run_single_child", lambda task_index, goal, child=None, parent_agent=None, **kw: {
        "task_index": task_index, "status": "completed", "summary": "ok", "api_calls": 1, "duration_seconds": 0})
    return built


def _parent():
    return types.SimpleNamespace(session_id="root", model="parent-model", provider="openrouter", tool_progress_callback=None,
                                 _delegate_spinner=None, request_overrides={}, _safe_print=lambda line: None)


def _definition():
    from tools.registry import registry
    return registry.get_definitions({"delegate_task"})[0]["function"]


def test_label_profiles_become_the_profile_parameter_and_route_the_task(tmp_path, monkeypatch, recorded):
    home, manager = _home(tmp_path, monkeypatch, [{"name": "frontend", "labels": ["Frontend"]}, {"name": "backend", "labels": ["API", "DB"]}])
    try:
        from agent.delegation_registry import get_active_provider
        from tools.delegate_tool import delegate_task
        from tools.delegate_tool_config import _load_config

        assert get_active_provider(_load_config()).name == "agentbox-labels"
        definition = _definition()
        prop = definition["parameters"]["properties"]["tasks"]["items"]["properties"]["profile"]
        assert prop["enum"] == ["frontend", "backend"]
        assert "backend (label API, DB)" in prop["description"]
        assert json.dumps(_definition()) == json.dumps(definition)

        out = json.loads(delegate_task(tasks=[
            {"goal": "build the login form", "profile": "frontend"},
            {"goal": "plain subagent"},
        ], parent_agent=_parent()))
        assert [r["status"] for r in out["results"]] == ["completed", "completed"]
        frontend, plain = recorded
        assert Path(frontend["profile_home"]) == home / "profiles" / "frontend"
        assert plain["profile_home"] is None
    finally:
        manager.unload()


def test_a_profile_no_label_names_is_refused(tmp_path, monkeypatch, recorded):
    _, manager = _home(tmp_path, monkeypatch, [{"name": "frontend", "labels": ["Frontend"]}])
    try:
        from agent.delegation_provider import DelegationRouteError
        from agent.delegation_registry import get_active_provider
        from tools.delegate_tool_config import _load_config

        provider = get_active_provider(_load_config())
        with pytest.raises(DelegationRouteError):
            provider.route_task({"goal": "x", "profile": "ops"}, _load_config())
    finally:
        manager.unload()


def test_without_bot_labels_the_schema_stays_as_it_is(tmp_path, monkeypatch, recorded):
    _, manager = _home(tmp_path, monkeypatch, [])
    try:
        props = _definition()["parameters"]["properties"]["tasks"]["items"]["properties"]
        assert "profile" not in props
    finally:
        manager.unload()
