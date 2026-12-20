"""Depois de sair da base: garante o laser ligado e diz à localização onde o robô está.

O robô tenta ligar o laser uma única vez e desiste se o serviço ainda não subiu
("Service start_motor unavailable"). E o AMCL não publica posição nenhuma até
receber um ponto de partida; como a base tem lugar conhecido no mapa, o painel
calcula esse ponto com o quanto as rodas andaram desde lá.
"""
import math
import threading
import time
from typing import Callable, Optional

# Para onde a manobra de saída leva o robô, visto da base, se faltar a odometria da partida.
UNDOCK_MOVE = {"x": -0.25, "y": 0.0, "yaw": math.pi}
NEAR_DOCK_M = 1.0  # além disso a odometria já pode ter acumulado erro

_lock = threading.Lock()
_state = {"phase": "idle"}  # idle, laser, locating, located, failed


def phase() -> str:
    return _state["phase"]


def _wrap(angle: float) -> float:
    return math.atan2(math.sin(angle), math.cos(angle))


def _compose(origin: dict, move: dict) -> dict:
    cos, sin = math.cos(origin["yaw"]), math.sin(origin["yaw"])
    return {
        "x": origin["x"] + cos * move["x"] - sin * move["y"],
        "y": origin["y"] + sin * move["x"] + cos * move["y"],
        "yaw": _wrap(origin["yaw"] + move["yaw"]),
    }


def move_between(start: dict, end: dict) -> dict:
    """Deslocamento de start a end, visto de start."""
    dx, dy = end["x"] - start["x"], end["y"] - start["y"]
    cos, sin = math.cos(start["yaw"]), math.sin(start["yaw"])
    return {"x": cos * dx + sin * dy, "y": -sin * dx + cos * dy, "yaw": _wrap(end["yaw"] - start["yaw"])}


def pose_on_map(dock: dict, odom_at_dock: Optional[dict], odom_now: dict, just_undocked: bool) -> Optional[dict]:
    if odom_at_dock is None:
        return _compose(dock, UNDOCK_MOVE) if just_undocked else None
    move = move_between(odom_at_dock, odom_now)
    return _compose(dock, move) if math.hypot(move["x"], move["y"]) <= NEAR_DOCK_M else None


def _wait(condition: Callable[[], bool], seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if condition():
            return True
        time.sleep(0.25)
    return condition()


def run(node, dock_pose: Callable, localization_on: Callable, start_laser: Callable, send_pose: Callable,
        just_undocked: bool) -> None:
    """Não move o robô. Só age com ele fora da base, e nunca troca uma posição que a localização já tem."""
    if not _lock.acquire(blocking=False):
        return
    try:
        _state["phase"] = "laser"
        fresh = lambda: node.get_scan_status()["fresh"]  # noqa: E731
        gone = lambda: node.is_docked is not False  # noqa: E731
        _wait(lambda: fresh() or gone(), 12.0)
        for _ in range(2):
            if fresh() or gone():
                break
            print("[LASER] Sem leituras depois do undock: pedindo para ligar de novo.")
            try:
                start_laser()
            except Exception as exc:
                print(f"[LASER] Pedido falhou: {getattr(exc, 'detail', exc)}")
            _wait(lambda: fresh() or gone(), 10.0)
        if gone() or not fresh():
            _state["phase"] = "idle" if gone() else "failed"
            return

        _state["phase"] = "locating"
        still = lambda: abs(node.speed[0]) < 0.02 and abs(node.speed[1]) < 0.05  # noqa: E731
        if not localization_on() or node.get_amcl()["amcl_ok"] or not _wait(still, 10.0):
            _state["phase"] = "idle"
            return
        dock = dock_pose()
        pose = pose_on_map(dock, node.dock_odom, dict(node.current_pose), just_undocked) if dock else None
        if pose is None or node.get_amcl()["amcl_ok"]:
            _state["phase"] = "idle"
            return
        send_pose(pose)
        print(f"[POSIÇÃO] Localização iniciada a partir da base: {pose}")
        _state["phase"] = "located"
    except Exception as exc:
        print(f"[POSIÇÃO] Não foi possível marcar a posição: {getattr(exc, 'detail', exc)}")
        _state["phase"] = "failed"
    finally:
        _lock.release()
