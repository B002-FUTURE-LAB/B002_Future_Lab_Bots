"""Trilha de auditoria do experimento: JSONL local + tópico ROS 2."""
from __future__ import annotations

import json
import os
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_write_lock = threading.Lock()
_default_path = Path(__file__).resolve().parent / "runtime" / "events.jsonl"


def _json_safe(value: Any) -> Any:
    try:
        json.dumps(value)
        return value
    except (TypeError, ValueError):
        return repr(value)


def build_event(kind: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "schema": "future_lab.event.v1",
        "event_id": str(uuid.uuid4()),
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "unix_time_s": time.time(),
        "monotonic_ns": time.monotonic_ns(),
        "kind": str(kind),
        "payload": _json_safe(payload or {}),
    }


def emit_event(kind: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    """Persiste e publica um evento sem impedir a operação em caso de falha."""
    event = build_event(kind, payload)
    serialized = json.dumps(event, ensure_ascii=False, separators=(",", ":"))
    path = Path(os.getenv("FUTURE_LAB_EVENT_LOG", str(_default_path)))
    try:
        with _write_lock:
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("a", encoding="utf-8") as stream:
                stream.write(serialized + "\n")
                stream.flush()
    except Exception as exc:
        print(f"[WARN] Falha ao persistir evento experimental: {exc}")
    try:
        from backend.ros2_nodes.cobot_node import get_cobot_node
        get_cobot_node().publish_experiment_event(serialized)
    except Exception as exc:
        print(f"[WARN] Falha ao publicar evento experimental no ROS 2: {exc}")
    return event


def read_arm_events(lines: int = 60) -> list[str]:
    """Últimos comandos e ciclos do braço, uma linha por evento, do mais antigo ao mais novo."""
    path = Path(os.getenv("FUTURE_LAB_EVENT_LOG", str(_default_path)))
    try:
        with path.open("rb") as stream:
            stream.seek(0, os.SEEK_END)
            stream.seek(max(0, stream.tell() - 2_000_000))
            raw = stream.read().decode("utf-8", "replace").splitlines()
    except OSError:
        return []
    found: list[str] = []
    for line in reversed(raw):
        try:
            event = json.loads(line)
            text = _describe_arm_event(event["kind"], event["payload"])
            # O container roda em UTC; o painel mostra na hora de quem lê.
            when = datetime.fromtimestamp(event["unix_time_s"], timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        except (ValueError, KeyError, TypeError, AttributeError):
            continue  # linha cortada ou evento de outro formato
        if text:
            found.append(f"{when}  {text}")
            if len(found) >= lines:
                break
    return found[::-1]


def _describe_arm_event(kind: str, payload: dict[str, Any]) -> str | None:
    if kind == "dashboard_command":
        path = payload["path"].removeprefix("/api/v1/")
        if not path.startswith(("cobot/", "cell/")):
            return None
        code = payload.get("status_code")
        return f"{path}  {'ok' if code and code < 400 else f'ERROR {code}'}"
    if kind == "auto_cycle_finished":
        error = f"  ERROR {payload['error']}" if payload.get("error") else ""
        return f"ciclo automático: {payload.get('result')}, {payload.get('done')} lata(s){error}"
    if kind == "handshake_transition":
        error = f"  ERROR {payload['error']}" if payload.get("error") else ""
        return f"entrega: {payload.get('phase')}{error}"
    return None
