"""Um clique precisa virar um pedido: rota repetida derruba a telemetria da base."""
import http.client
import importlib.util
import subprocess
import sys
import time
import types
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

from backend import bridge_guard as guard
from backend.api import turtlebot_routes as tb

AGENT_PATH = Path(__file__).resolve().parents[1] / "host_agent" / "agent.py"
SPEC = importlib.util.spec_from_file_location("future_lab_host_agent_guard", AGENT_PATH)
agent = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = agent
SPEC.loader.exec_module(agent)


class Node:
    def __init__(self, copies, telemetry=True):
        self.copies, self.telemetry, self._seen = copies, telemetry, 0.0

    @property
    def last_telemetry_time(self):
        return time.time() + 1 if self.telemetry else 0.0

    def get_subscriptions_info_by_topic(self, topic, no_mangle=False):
        return [object()] * self.copies


class GuardTests(unittest.TestCase):
    def test_single_route_is_left_alone(self):
        with patch.object(guard.subprocess, "run") as run:
            self.assertFalse(guard.ensure_single_route(Node(1)))
        run.assert_not_called()

    def test_waits_for_a_robot_still_starting_and_refuses_if_it_never_comes(self):
        node = Node(0)
        with patch.object(guard.subprocess, "run") as run:
            with patch.object(guard.time, "sleep", side_effect=lambda _s: setattr(node, "copies", 1)):
                self.assertFalse(guard.ensure_single_route(node))
            with self.assertRaises(guard.BridgeNotReady):
                guard.ensure_single_route(Node(0), appear_sec=0.3)
        run.assert_not_called()

    def test_repeated_route_restarts_only_the_pc_bridge(self):
        node = Node(7)
        def restart(cmd, **_k):
            self.assertEqual((cmd[:2], cmd[-1]), (["docker", "restart"], "future_lab_zenoh"))
            node.copies = 1
        with patch.object(guard.subprocess, "run", side_effect=restart) as run:
            self.assertTrue(guard.ensure_single_route(node, timeout_sec=1))
        run.assert_called_once()

    def test_not_ready_when_repeated_silent_or_docker_fails(self):
        with patch.object(guard.subprocess, "run"), self.assertRaises(guard.BridgeNotReady):
            guard.ensure_single_route(Node(2), timeout_sec=0.3)
        node = Node(2, telemetry=False)
        with patch.object(guard.subprocess, "run", side_effect=lambda *_a, **_k: setattr(node, "copies", 1)), self.assertRaises(guard.BridgeNotReady):
            guard.ensure_single_route(node, timeout_sec=0.3)
        with patch.object(guard.subprocess, "run", side_effect=subprocess.CalledProcessError(1, "docker")), self.assertRaises(guard.BridgeNotReady):
            guard.ensure_single_route(Node(2))


class RouteTests(unittest.TestCase):
    def test_no_request_leaves_while_the_route_is_repeated(self):
        for call, action in ((tb.trigger_undock, "_run_create3_undock_action"), (tb.trigger_dock, "_run_create3_dock_action")):
            with patch.object(tb, "get_turtlebot_node", return_value=MagicMock()), patch.object(tb, "_require_live_telemetry"), \
                 patch.object(guard, "ensure_single_route", side_effect=guard.BridgeNotReady), patch.object(tb, action) as send, \
                 self.assertRaises(HTTPException) as err:
                call()
            self.assertEqual(err.exception.status_code, 503)
            send.assert_not_called()

    def test_undock_timeout_trusts_the_dock_sensor(self):
        for docked, fresh, ok in ((False, True, True), (True, True, False), (False, False, False)):
            node = MagicMock(is_docked=docked)
            node.telemetry_fresh.return_value = fresh
            with patch.object(tb, "get_turtlebot_node", return_value=node), patch.object(tb, "_require_live_telemetry"), \
                 patch.object(tb, "_require_clean_bridge"), patch.object(tb, "_manage_nav2_lifecycle", return_value={}), \
                 patch.object(tb, "_run_create3_undock_action", side_effect=subprocess.TimeoutExpired("ros2", 25)):
                if ok:
                    self.assertEqual(tb.trigger_undock()["status"], "success")
                else:
                    with self.assertRaises(HTTPException) as err:
                        tb.trigger_undock()
                    self.assertEqual(err.exception.status_code, 504)

    def test_idle_only_when_nothing_is_going_on(self):
        def idle(active=False, goals=(), speed=(0.0, 0.0)):
            node = MagicMock(speed=speed, _nav_goal_statuses={})
            node.get_mission.return_value = {"active": active}
            node._nav_goals_still_active.return_value = list(goals)
            with patch.object(tb, "get_turtlebot_node", return_value=node):
                return tb.turtlebot_is_idle()
        self.assertTrue(idle())
        self.assertFalse(idle(active=True) or idle(goals=["g"]) or idle(speed=(0.2, 0.0)) or idle(speed=(0.0, 0.3)))
        with tb._undock_lock:
            self.assertFalse(idle())

    def test_operator_never_sees_the_technical_error(self):
        refused = urllib.error.URLError(ConnectionRefusedError(111, "Connection refused"))
        closed = http.client.RemoteDisconnected("Remote end closed connection without response")
        self.assertIn("desligado", tb._agent_error(refused))
        self.assertIn("não respondeu a tempo", tb._agent_error(closed))
        self.assertIn("não respondeu a tempo", tb._agent_error(TimeoutError()))


class AgentRestartTests(unittest.TestCase):
    def post(self, proc):
        sent = []
        handler = types.SimpleNamespace(path="/robot/restart_bringup", headers={}, rfile=MagicMock(), _verify_token=lambda: True,
                                        _send_json=lambda body, code=200: sent.append((code, body)))
        with patch.object(agent.subprocess, "Popen", return_value=proc):
            next(c for c in vars(agent).values() if isinstance(c, type) and "do_POST" in vars(c)).do_POST(handler)
        return sent

    def test_slow_restart_is_accepted_instead_of_dropping_the_connection(self):
        proc = MagicMock(returncode=None)
        proc.communicate.side_effect = [subprocess.TimeoutExpired("ssh", 15), ("", None)]
        self.assertEqual([c for c, _ in self.post(proc)], [202])

    def test_quick_refusal_is_reported(self):
        proc = MagicMock(returncode=255)
        proc.communicate.return_value = ("No route to host", None)
        self.assertEqual(self.post(proc), [(500, {"detail": "No route to host"})])


if __name__ == "__main__":
    unittest.main()
