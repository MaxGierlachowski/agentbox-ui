"""The read-only boundary of Ace's helpers (Agentbox UI, ADR 0043).

Ace can ask another Hermes profile a question in a hidden session. What that session may do is decided here, in
the tool call itself, not in its prompt: the Agentbox UI backend registers ("arms") the session with a policy
through ``plugin.agentbox-consult.arm`` before it sends the question, and ``pre_tool_call`` then judges every call:

    allow   a read tool: runs
    ask     a write tool: Hermes' own human approval, once per call; never by a setting that skips approvals
    else    blocked (secrets, destructive tools, everything the policy does not name)

The policy names tools by server and tool name; which are read tools is classified by the backend
(server/src/system-bot-sources.mjs), never a second time here. It lives in
``<profile home>/agentbox-ui-consult/<session id>.json``, so a gateway restart keeps the boundary, and it is never
removed: a finished consult's file says ``closed`` and blocks everything. Sessions without a file (every other chat
of the profile) are not touched.

Hermes blocks the tool when this hook raises or times out, so an error here fails closed.
"""

from __future__ import annotations

import json
import os
import re
import uuid
from pathlib import Path
from typing import Any, Optional

VERSION = 1
DIR = "agentbox-ui-consult"
_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$")
# Tool Search: two catalog reads, and a wrapper that runs nothing itself (Hermes dispatches its target as a call of
# its own, which comes through this hook under its own name: tools/calls.py handle_function_call).
_CATALOG = {"tool_search", "tool_describe", "tool_call"}


def _dir(home: Path) -> Path:
    return Path(home) / DIR


def _file(home: Path, session_id: str) -> Path:
    # ":" is no file name character everywhere; ids are otherwise plain.
    return _dir(home) / f"{session_id.replace(':', '~')}.json"


def _write(home: Path, session_id: str, policy: dict) -> None:
    folder = _dir(home)
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    target = _file(home, session_id)
    tmp = target.with_suffix(f".{uuid.uuid4().hex}.tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(policy, fh)
    os.replace(tmp, target)


def _policy(home: Path, *ids: Any) -> Optional[dict]:
    """The policy of the first of ``ids`` that is a helper session. An unreadable file raises (= blocked)."""
    for sid in ids:
        if not isinstance(sid, str) or not _ID.match(sid):
            continue
        target = _file(home, sid)
        if target.exists():
            data = json.loads(target.read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                raise ValueError("the helper policy is not an object")
            return data
    return None


def _session_key() -> str:
    """The turn's own session key: a third name of the conversation next to session_id and conversation_id."""
    from approval.context import get_current_session_key
    return str(get_current_session_key("") or "")


def _tool_names(entries: Any) -> set[str]:
    """The names Hermes registers for ``[[server, tool], ...]``, by Hermes' own naming."""
    from tools.mcp.schema import mcp_prefixed_tool_name
    return {mcp_prefixed_tool_name(str(s), str(t)) for s, t in entries or []}


def verdict(policy: dict, tool: str) -> str:
    """``allow``, ``ask`` or ``block``; the strictest wins when two tools share a registered name."""
    if policy.get("closed"):
        return "block"
    if tool in _tool_names(policy.get("block")):
        return "block"
    if tool in _tool_names(policy.get("ask")):
        return "ask"
    if tool in _CATALOG or tool in set(policy.get("native") or []) or tool in _tool_names(policy.get("allow")):
        return "allow"
    return "block"


def human_gate() -> Optional[str]:
    """Why nobody would be asked (approvals off, yolo, no approval surface), or None when a person is."""
    from approval import context, gate
    if context._get_approval_mode() == "off":
        return "approvals are switched off in this profile"
    if gate._yolo_active():
        return "this session skips approvals"
    _cb, is_cli, is_gateway, is_ask = gate._presence()
    if not (is_cli or is_gateway or is_ask):
        return "nobody can be asked from here"
    return None


def _summary(args: Any) -> str:
    try:
        text = json.dumps(args, ensure_ascii=False, default=str)
    except Exception:
        text = "(arguments not readable)"
    return text if len(text) <= 600 else f"{text[:599]}…"


def register(ctx) -> None:
    from hermes_constants import get_hermes_home
    home = Path(get_hermes_home())  # the profile this plugin was loaded for

    def on_pre_tool_call(tool_name: str = "", args: Any = None, session_id: str = "", conversation_id: str = "",
                         **_: Any) -> Optional[dict]:
        policy = _policy(home, conversation_id, session_id, _session_key())
        if policy is None:
            return None
        who = str(policy.get("asker") or "the system bot")
        what = verdict(policy, tool_name)
        if what == "allow":
            return None
        if what == "ask":
            if why := human_gate():
                return {"action": "block", "message": f"{tool_name} changes something and needs the user's approval, but {why}. "
                                                      "Do not try another way: say in your answer what you could not do."}
            return {
                "action": "approve",
                "message": f"A helper of {who} wants to run {tool_name} with {_summary(args)}. It was asked: {str(policy.get('question') or '')[:300]}",
                # One key per call: an "always" or "session" answer can never cover a later call.
                "rule_key": f"agentbox-consult:{uuid.uuid4().hex}",
            }
        return {"action": "block", "message": f"{tool_name} is not available here: you answer a question read-only. "
                                              "Do not try another way: say in your answer what is missing."}

    def arm(params: Any = None, *, session_id: Optional[str] = None, **_: Any) -> dict:
        """Registers ``session_id`` as a helper; the backend sends the question only after this answered."""
        policy = (params or {}).get("policy")
        if not isinstance(session_id, str) or not _ID.match(session_id):
            raise ValueError("arm: a session is needed")
        if not isinstance(policy, dict):
            raise ValueError("arm: a policy is needed")
        _tool_names(policy.get("allow")), _tool_names(policy.get("ask")), _tool_names(policy.get("block"))
        known = _policy(home, session_id)
        if known and known.get("closed"):
            raise ValueError("arm: this helper is finished")
        keep = {k: policy.get(k) for k in ("allow", "ask", "block", "native", "asker", "question")}
        _write(home, session_id, {**keep, "version": VERSION})
        # What the hook sees is what counts: read it back.
        if _policy(home, session_id) is None:
            raise ValueError("arm: the policy was not stored")
        return {"ok": True, "version": VERSION, "session_id": session_id, "home": str(home)}

    def close(params: Any = None, *, session_id: Optional[str] = None, **_: Any) -> dict:
        """The consult ended: whatever still runs in that session gets no tool any more."""
        if not isinstance(session_id, str) or not _ID.match(session_id):
            raise ValueError("close: a session is needed")
        _write(home, session_id, {"version": VERSION, "closed": True})
        return {"ok": True}

    # The hook first: without it there is no arm() to answer, and the backend refuses the consult.
    ctx.register_hook("pre_tool_call", on_pre_tool_call)
    ctx.register_rpc("arm", arm)
    ctx.register_rpc("close", close)
