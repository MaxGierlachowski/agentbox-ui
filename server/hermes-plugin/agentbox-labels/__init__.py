"""Delegation backend ``agentbox-labels`` (Agentbox UI, ADR 0038).

A card on the Agentbox UI board can carry a label that names a Hermes profile (a specialist bot). The main
assistant keeps the chat, reads the task and hands it over with ``delegate_task``; this backend adds the
``profile`` parameter and routes such a task to that profile, so the child runs with the profile's SOUL,
skills and model while its transcript stays in the main chat. Tasks without ``profile`` take the default route.

The allowed profiles come from ``delegation.backends.agentbox-labels.profiles`` in config.yaml, which the
Agentbox UI backend writes when labels change: ``[{name, labels: [label names]}]``.
"""

from __future__ import annotations

from typing import Any, Mapping

from agent.delegation_provider import DelegationProvider, DelegationRouteError


class AgentboxLabels(DelegationProvider):
    @property
    def name(self) -> str:
        return "agentbox-labels"

    @property
    def display_name(self) -> str:
        return "Agentbox labels"

    @property
    def summary(self) -> str:
        return "Delegated tasks can run as the bot profile of an Agentbox UI label; the rest takes the default route."

    def _profiles(self, config: Mapping[str, Any]) -> list[dict]:
        out = []
        for p in self.settings(config).get("profiles") or []:
            if isinstance(p, Mapping) and isinstance(p.get("name"), str) and p["name"].strip():
                labels = [str(x) for x in p.get("labels") or [] if str(x).strip()]
                out.append({"name": p["name"].strip(), "labels": labels})
        return out

    def task_parameters(self, config: Mapping[str, Any]) -> dict:
        profiles = self._profiles(config)
        if not profiles:
            return {}
        who = "; ".join(f"{p['name']} (label {', '.join(p['labels'])})" if p["labels"] else p["name"] for p in profiles)
        return {"profile": {
            "type": "string",
            "enum": [p["name"] for p in profiles],
            "description": "Run this task as a specialist Hermes profile with its own SOUL, skills and model. "
                           f"Set it when the chat's Agentbox label names one: {who}.",
        }}

    def description(self, config: Mapping[str, Any]) -> str:
        if not self._profiles(config):
            return ""
        return "When the chat carries an Agentbox label with a bot, set `profile` to that bot and give it the full context."

    def route_task(self, task: Mapping[str, Any], config: Mapping[str, Any]) -> dict[str, Any]:
        name = task.get("profile")
        if not name:
            return {k: v for k, v in config.items() if k != "service_tier"}
        if name not in {p["name"] for p in self._profiles(config)}:
            raise DelegationRouteError(f"Profile {name!r} is not a bot of an Agentbox label. Leave profile out or use one of the listed profiles.")
        return {"profile": name, "label": name}


def register(ctx) -> None:
    ctx.register_delegation_provider(AgentboxLabels())
