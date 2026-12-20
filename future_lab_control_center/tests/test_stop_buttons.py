"""Botões de parar: o TurtleBot fica onde está e o braço congelado não se mexe sozinho."""
import sys
import threading
import time
import types
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "turtlebot4_jazzy" / "scripts"))

import mission_base  # noqa: E402
import mission_manager  # noqa: E402
from backend.api import cell_routes as cell  # noqa: E402
from backend.api import turtlebot_routes as tb  # noqa: E402
from backend.ros2_nodes import turtlebot_node as tbn  # noqa: E402


def fake_node(**over):
    node = types.SimpleNamespace(
        speed=(0.0, 0.0), last_odom_time=time.time() + 60, mission_state={}, last_mission_state_time=0.0,
        mission_halt_pub=MagicMock(), dock_cancel_clients=[], _nav_goal_statuses={},
        send_cmd_vel=MagicMock(return_value=True), server_ready=lambda _n: False,
        _nav_goals_still_active=lambda _ids: [], cancel_all_nav_goals=MagicMock(return_value=(True, 1, "")),
    )
    node.__dict__.update(over)
    node.get_mission = types.MethodType(tbn.TurtleBotNode.get_mission, node)
    node.cancel_dock_maneuvers = types.MethodType(tbn.TurtleBotNode.cancel_dock_maneuvers, node)
    return node


class TurtleHaltTests(unittest.TestCase):
    def halt(self, node):
        return tbn.TurtleBotNode.halt(node, confirm_sec=0.8)

    def test_mission_ends_before_nav_goals_are_cancelled(self):
        order = []
        node = fake_node(server_ready=lambda _n: True, mission_state={"busy": True, "mission": "delivery"}, last_mission_state_time=time.time())
        def on_halt(_msg):
            order.append("halt")
            node.mission_state = {"busy": False}
        node.mission_halt_pub.publish.side_effect = on_halt
        node.cancel_all_nav_goals.side_effect = lambda **_k: (order.append("nav"), (True, 1, ""))[1]
        result = self.halt(node)
        self.assertEqual(order, ["halt", "nav"])
        self.assertTrue(result["stopped"] and result["mission_ok"] and result["mission_was_running"])

    def test_still_moving_or_blind_is_not_reported_as_stopped(self):
        self.assertFalse(self.halt(fake_node(speed=(0.2, 0.0)))["stopped"])
        self.assertFalse(self.halt(fake_node(last_odom_time=0.0))["stopped"])

    def test_mission_is_unknown_without_recent_state(self):
        self.assertEqual(fake_node(mission_state={"busy": True}).get_mission(), {"known": False, "active": False, "name": None})


class TeleopTests(unittest.TestCase):
    def call(self, docked, x):
        node = MagicMock(is_docked=docked)
        with patch.object(tb, "get_turtlebot_node", return_value=node), patch.object(tb, "_require_live_telemetry"):
            tb.send_teleop(tb.TeleopPayload(linear_x=x, angular_z=0.0))
        return node.send_cmd_vel.called

    def test_only_drives_when_undocked_but_always_stops(self):
        self.assertTrue(self.call(False, 0.2))
        self.assertTrue(self.call(True, 0.0))
        for docked in (True, None):
            with self.assertRaises(HTTPException) as err:
                self.call(docked, 0.2)
            self.assertEqual(err.exception.status_code, 409)


class MissionHaltTests(unittest.TestCase):
    def test_halt_never_starts_a_movement(self):
        manager = types.SimpleNamespace(
            delivery=MagicMock(), failure=MagicMock(), restock=MagicMock(), _busy=True,
            _active_routine=None, get_logger=MagicMock(), _publish_state=MagicMock(),
        )
        mission_manager.MissionManager._on_halt(manager, None)
        for routine in (manager.delivery, manager.failure, manager.restock):
            routine.cancel_current_mission.assert_called_once_with()
            routine.return_to_dock.assert_not_called()
        self.assertFalse(manager._busy)

    def test_dock_is_not_retried_after_the_mission_ended(self):
        node = types.SimpleNamespace(dock_tries=2, _is_cancelling=False, _finish_started=True, _auto_dock_recovering=False, dock_client=MagicMock())
        done = MagicMock()
        mission_base.MissionBase.dock(node, done)
        done.assert_called_once_with(False)
        node.dock_client.send_goal_async.assert_not_called()


class ArmFreezeTests(unittest.TestCase):
    def setUp(self):
        self.state = patch.dict(cell.cell_state, {"mode": "auto", "auto_running": True, "status": "handshake_cobot_placing"})
        self.state.start()
        cell._cycle_cancel = cell._abort_requested = False
        cell._pause_event.set()
        cell._turtlebot_held.clear()

    def tearDown(self):
        cell._pause_event.set()
        cell._turtlebot_held.clear()
        self.state.stop()

    def freeze(self):
        with patch.object(cell, "get_cobot_node", return_value=MagicMock()), patch("urllib.request.urlopen"):
            cell.interrupt_operation()

    def test_frozen_arm_waits_then_repeats_the_move(self):
        node = MagicMock()
        def move(_pose, _speed):
            if node.goto_pose_verified.call_count == 1:
                self.freeze()
                return False
            return True
        node.goto_pose_verified.side_effect = move
        result = []
        worker = threading.Thread(target=lambda: result.append(cell._goto_pose_verified_with_resume(node, "place", 0.1)))
        previous, cell._cycle_thread = cell._cycle_thread, worker
        self.addCleanup(setattr, cell, "_cycle_thread", previous)
        worker.start()
        time.sleep(0.3)
        self.assertEqual((node.goto_pose_verified.call_count, result), (1, []))
        cell.confirm_interrupt(cell.InterruptConfirmSchema(abort=False))
        worker.join(2)
        self.assertEqual((node.goto_pose_verified.call_count, result), (2, [True]))
        self.assertEqual(cell.cell_state["status"], "handshake_cobot_placing")

    def test_stopping_the_turtlebot_does_not_move_a_frozen_arm(self):
        node = MagicMock(pump_active=True)
        node.get_hardware_status.return_value = {"pump_active": True}
        self.freeze()
        with patch.dict(cell.cell_state, {"handshake": {"active": True}}):
            self.assertTrue(cell.end_delivery_for_turtlebot_stop())
        worker = threading.Thread(target=cell._rollback_handshake_cobot, args=(node, False))
        worker.start()
        time.sleep(0.3)
        node.goto_pose_verified.assert_not_called()
        cell._pause_event.set()
        worker.join(2)
        node.goto_pose_verified.assert_any_call("home", 0.15)

    def test_held_turtlebot_is_not_sent_to_the_dock(self):
        stop, dock = MagicMock(), MagicMock()
        cell._turtlebot_held.set()
        self.assertFalse(cell._check_pause_and_cancel())
        result = cell._recover_turtlebot_after_handshake_failure(MagicMock(), stop, dock)
        self.assertEqual(result["turtlebot_recovery"]["status"], "held_by_operator")
        stop.assert_not_called()
        dock.assert_not_called()

    def test_turtlebot_stop_leaves_an_arm_only_cycle_alone(self):
        with patch.dict(cell.cell_state, {"integrated_real": {"active": False}, "handshake": {"active": False}, "cycle": {"with_turtlebot": False}}):
            self.assertFalse(cell.end_delivery_for_turtlebot_stop())
        self.assertTrue(cell._check_pause_and_cancel())


class PickConfidenceTests(unittest.TestCase):
    def test_pick_follows_the_confidence_slider(self):
        red = {"class": "tin_valid_red_triangle", "confidence": 0.86}
        with patch.dict(cell.cell_state, {"mode": "manual", "status": "at_scan_inspecting", "yolo_detected_item": red, "yolo_conf": 0.9}):
            cell._step_pick_event.clear()
            with self.assertRaises(HTTPException):
                cell.manual_authorize_pick()
            self.assertFalse(cell._step_pick_event.is_set())
            cell.cell_state["yolo_conf"] = 0.86
            cell.manual_authorize_pick()
            self.assertTrue(cell._step_pick_event.is_set())
            cell._step_pick_event.clear()


if __name__ == "__main__":
    unittest.main()
