"""Garante que cada comando de dock/undock chegue ao robô uma única vez.

A ponte Zenoh do PC guarda a rota antiga de cada ação sempre que o robô reinicia.
Com N rotas, um pedido vira N pedidos iguais, e o create3_republisher do robô cai
no segundo ("Failed to accept new goal"), levando junto toda a telemetria da base.
Reiniciar a ponte do PC apaga as rotas antigas.
"""
import subprocess
import threading
import time

BRIDGE_CONTAINER = "future_lab_zenoh"
ACTIONS = ("dock", "undock")
_lock = threading.Lock()


class BridgeNotReady(RuntimeError):
    pass


def route_copies(node) -> dict:
    """Quantas rotas atendem cada ação no PC. Saudável: 1. Robô sem base: 0."""
    return {
        name: len(node.get_subscriptions_info_by_topic(f"rq/{name}/_action/send_goalRequest", no_mangle=True))
        for name in ACTIONS
    }


def ensure_single_route(node, timeout_sec: float = 25.0, appear_sec: float = 10.0) -> bool:
    """Garante uma rota por ação, refazendo a ponte se houver repetida. Devolve True se refez."""
    with _lock:
        # Com o robô ainda subindo não há rota. Enviar agora faria o pedido esperar
        # e sair repetido assim que as rotas aparecessem.
        deadline = time.time() + appear_sec
        while min(route_copies(node).values()) < 1:
            if time.time() > deadline:
                print(f"[PONTE] O robô não oferece as ações da base: {route_copies(node)}")
                raise BridgeNotReady
            time.sleep(0.25)
        if max(route_copies(node).values()) == 1:
            return False
        print(f"[PONTE] Rotas repetidas {route_copies(node)}: reiniciando {BRIDGE_CONTAINER}.")
        try:
            subprocess.run(["docker", "restart", "-t", "3", BRIDGE_CONTAINER], check=True, capture_output=True, timeout=20)
        except (subprocess.SubprocessError, OSError) as exc:
            print(f"[PONTE] Falha ao reiniciar a ponte: {exc}")
            raise BridgeNotReady from exc
        restarted = time.time()
        while time.time() - restarted < timeout_sec:
            if set(route_copies(node).values()) == {1} and node.last_telemetry_time > restarted:
                print("[PONTE] Ligação refeita com uma rota por ação.")
                return True
            time.sleep(0.25)
        print(f"[PONTE] A ligação não voltou a tempo: {route_copies(node)}")
        raise BridgeNotReady


def watch(node, is_idle, every_sec: float = 10.0, cooldown_sec: float = 60.0) -> None:
    """Com o robô parado e sem tarefa, limpa as rotas repetidas antes que alguém precise delas."""
    repeated = False
    while True:
        time.sleep(every_sec)
        try:
            now_repeated = max(route_copies(node).values()) > 1
            if now_repeated and repeated and is_idle():  # duas leituras: a primeira pode ser uma troca em curso
                ensure_single_route(node)
                now_repeated = False
            repeated = now_repeated
        except BridgeNotReady:
            time.sleep(cooldown_sec)
        except Exception as exc:
            print(f"[PONTE] Verificação falhou: {type(exc).__name__}: {exc}")
