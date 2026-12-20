"""Ciclo automático com TurtleBot: mesma entrega medida da operação integrada."""
import sys
import threading
import types
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "turtlebot4_jazzy" / "scripts"))

import delivery_routine as delivery  # noqa: E402
from backend import experiment_audit as audit  # noqa: E402
from backend.api import cell_routes as cell  # noqa: E402
from backend.api import cobot_routes as cobot  # noqa: E402
from backend.api import turtlebot_routes as turtle  # noqa: E402

RED = {"class": "tin_valid_red_triangle", "confidence": 0.9}


class Arm:
    poses = dict.fromkeys(["home", "scan", "pick_approach", "pick", "place_approach", "place"], [0.0] * 6)

    def __init__(self, log, seen):
        self.log, self.seen, self.pump_active, self.tick = log, seen, False, 0

    def load_poses(self): pass
    def clear_yolo_state(self): pass
    def get_hardware_status(self): return {"pump_active": self.pump_active}
    def publish_experiment_event(self, _e): pass

    def goto_pose(self, name, *_a, **_k):
        self.log.append(name)
        return True

    goto_pose_verified = goto_pose

    def set_pump_verified(self, on):
        self.pump_active = on
        self.log.append("pump_on" if on else "pump_off")
        return True

    def get_last_yolo_msg(self):
        self.tick += 1
        return dict(self.seen, timestamp=self.tick)


class AutoDeliveryTests(unittest.TestCase):
    def run_auto(self, seen=RED, count=2, **over):
        log = []
        arm = Arm(log, seen)
        saved = {k: (dict(v) if isinstance(v, dict) else v) for k, v in cell.cell_state.items()}
        self.addCleanup(cell.cell_state.update, saved)
        def start(cls):
            log.append(f"start {cls}")
            return {"target": cell._normalize_handshake_class(cls)[1], "target_log_timestamp": 1.0}
        host = {
            "_start_test_delivery_on_host": start,
            "_wait_for_pickup_on_host": lambda _t: log.append("at_pickup") or {"received": True},
            "_publish_mission_signal_on_host": lambda signal, _v: log.append(signal) or {"ok": True},
            "_wait_for_delivery_complete_on_host": lambda *_a, **_k: log.append("delivered") or {"completed": True},
            "get_turtlebot_node": lambda: types.SimpleNamespace(telemetry_fresh=lambda: True, is_docked=True),
            "stop_mission": lambda: log.append("stop_mission"),
            "trigger_dock": lambda: log.append("dock"),
            "trigger_delivery": MagicMock(side_effect=AssertionError("pedido sem classe")),
            **over.pop("host", {}),
        }
        self.events = []
        preflight = over.pop("preflight", lambda: {})
        patches = [patch.object(turtle, name, fn) for name, fn in host.items()] + [
            patch.object(cell, "get_cobot_node", return_value=arm),
            patch.object(cell, "_handshake_infrastructure_preflight", preflight),
            patch.object(cell, "emit_event", lambda kind, payload: self.events.append((kind, payload))),
            patch.object(cell.time, "sleep"),
            patch.object(cobot, "is_yolo_process_alive", return_value=True),
            patch.object(cobot, "stop_yolo_test_process"),
        ]
        cell.cell_state["cycle"] = {"count": count, "done": 0, "finishing": False, "result": None, "error": None}
        cell.cell_state.update(mode="auto", auto_running=True, panic_locked=False, cooldown_sec=0, yolo_conf=0.6, handshake={})
        cell._cycle_cancel = cell._abort_requested = False
        cell._pause_event.set()
        cell._turtlebot_held.clear()
        for p in patches:
            p.start()
        try:
            cell._run_auto_loop(count=count, with_turtlebot=True)
        finally:
            for p in patches:
                p.stop()
        return log, cell.cell_state["cycle"]

    def test_one_request_with_the_class_per_can_and_next_waits_for_the_dock(self):
        log, cycle = self.run_auto()
        one = ["scan", "start tin_valid_red", "pick_approach", "pick", "pump_on", "pick_approach", "place_approach",
               "place", "at_pickup", "pump_off", "item_released", "place_approach", "home", "delivered"]
        self.assertEqual(log, one * 2)
        self.assertEqual((cycle["done"], cycle["result"], cycle["error"]), (2, "completed", None))
        self.assertEqual(self.events[-1][0], "auto_cycle_finished")
        self.assertFalse(cell.cell_state["auto_running"])

    def test_unconfirmed_start_never_picks_and_is_not_repeated(self):
        def refuse(_cls): raise HTTPException(504, "não confirmado")
        log, cycle = self.run_auto(host={"_start_test_delivery_on_host": refuse})
        self.assertNotIn("pick", log)
        self.assertEqual((log.count("scan"), cycle["done"], cycle["result"]), (1, 0, "failed"))
        self.assertIn("não confirmado", cycle["error"])

    def test_robot_not_ready_stops_before_anything_moves_to_the_can(self):
        def not_ready(): raise HTTPException(409, "TurtleBot não está pronto")
        log, cycle = self.run_auto(preflight=not_ready)
        self.assertEqual(log, ["scan", "home"])
        self.assertEqual((cycle["result"], cycle["error"]), ("failed", "TurtleBot não está pronto"))

    def test_failed_delivery_is_not_counted(self):
        def lost(*_a, **_k): raise HTTPException(409, "Success: False")
        _log, cycle = self.run_auto(host={"_wait_for_delivery_complete_on_host": lost})
        self.assertEqual((cycle["done"], cycle["result"]), (0, "failed"))

    def test_stop_during_the_start_is_kept(self):
        def start(_cls):
            cell.stop_auto_mode()
            return {"target": "delivery_red", "target_log_timestamp": 1.0}
        log, cycle = self.run_auto(host={"_start_test_delivery_on_host": start})
        self.assertNotIn("pick", log)
        self.assertEqual((cycle["done"], cycle["result"]), (0, "stopped"))
        self.assertIn("stop_mission", log)

    def test_manual_waits_for_permission_to_release(self):
        log, seen = [], []
        arm = Arm(log, RED)
        def allow():
            seen.append(cell.cell_state["status"])
            cell._step_place_event.set()
        cell._step_place_event.clear()
        timer = threading.Timer(0.5, allow)
        pre = {"canonical_class": "tin_valid_red", "target": "delivery_red"}
        with patch.object(cell, "get_cobot_node", return_value=arm), patch.object(cell, "emit_event"), \
             patch.object(turtle, "_start_test_delivery_on_host", return_value={"target": "delivery_red", "target_log_timestamp": 1.0}), \
             patch.object(turtle, "_wait_for_pickup_on_host", side_effect=lambda _t: seen.append(list(log)) or {"received": True}), \
             patch.object(turtle, "_publish_mission_signal_on_host", return_value={}), \
             patch.object(turtle, "_wait_for_delivery_complete_on_host", return_value={}), \
             patch.object(turtle, "get_turtlebot_node", return_value=types.SimpleNamespace(telemetry_fresh=lambda: True, is_docked=True)):
            cell._cycle_cancel = cell._abort_requested = False
            cell._pause_event.set()
            cell.cell_state["mode"] = "manual"
            self.addCleanup(cell.cell_state.update, mode="auto", handshake={})
            cell._activate_handshake("x", "tin_valid_red", pre, "yolo_detected")
            timer.start()
            cell._run_handshake_test_standalone("tin_valid_red", pre, real_detection=RED, scan_already_confirmed=True, in_cycle=True, confirm_place=True)
        self.assertEqual(seen[0], "at_place_approach_waiting")
        self.assertIn("place", seen[1])
        self.assertTrue(cell.cell_state["handshake"]["success"])


class ProductClassTests(unittest.TestCase):
    def test_model_names_have_a_destination(self):
        for name, target in (("tin_valid_red_triangle", "delivery_red"), ("tin_valid_blue_square", "delivery_blue"),
                             ("azul", "delivery_blue"), ("tin_invalid", None), ("tin_valid_redish", None), ("", None)):
            self.assertEqual(delivery.delivery_target_for_class(name), target, name)

    def test_camera_frames_do_not_replace_the_confirmed_class(self):
        node = types.SimpleNamespace(latest_product_class=None, latest_product_class_monotonic=None, get_logger=MagicMock())
        for text in ("tin_valid_red", "tin_valid_blue_square 0.87", "tin_invalid 0.91"):
            delivery.DeliveryRoutine._on_product_class(node, types.SimpleNamespace(data=text))
        self.assertEqual(node.latest_product_class, "tin_valid_red")


class ArmLogTests(unittest.TestCase):
    def test_only_arm_events_are_listed(self):
        import json, os, tempfile
        rows = [("dashboard_command", {"path": "/api/v1/cobot/move/home", "status_code": 200}),
                ("dashboard_command", {"path": "/api/v1/turtlebot/dock", "status_code": 200}),
                ("dashboard_command", {"path": "/api/v1/cell/auto/start", "status_code": 423}),
                ("auto_cycle_finished", {"result": "failed", "done": 1, "error": "sem base"})]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "e.jsonl"
            path.write_text("linha cortada\n" + "\n".join(json.dumps({"kind": k, "payload": p, "unix_time_s": 0}) for k, p in rows))
            with patch.dict(os.environ, {"FUTURE_LAB_EVENT_LOG": str(path)}):
                lines = audit.read_arm_events()
        self.assertEqual([line.split("  ", 1)[1] for line in lines],
                         ["cobot/move/home  ok", "cell/auto/start  ERROR 423", "ciclo automático: failed, 1 lata(s)  ERROR sem base"])



class DeliveryPreparationTest(unittest.TestCase):
    def test_full_delivery_opens_no_simulation(self):
        import builtins
        import io
        from backend.api import cobot_routes, health_routes, turtlebot_routes
        real_open = builtins.open

        def fake_open(path, *args, **kwargs):
            return io.StringIO("Câmera aberta.") if path == "/tmp/yolo_test.log" else real_open(path, *args, **kwargs)

        with patch.object(health_routes, "launch_rviz") as planner, \
                patch.object(turtlebot_routes, "launch_integrated_3d") as scene, \
                patch.object(health_routes, "check_http_stream", return_value=True), \
                patch.object(cobot_routes, "start_yolo_test_process", return_value=True) as yolo, \
                patch.object(cobot_routes, "is_yolo_process_alive", return_value=True), \
                patch.object(cell, "_require_integrated_running"), \
                patch.object(cell, "_set_integrated_real"), \
                patch.object(cell, "_update_integrated_visual"), \
                patch("builtins.open", fake_open):
            evidence = cell._prepare_integrated_visuals(0.6)
        planner.assert_not_called()
        scene.assert_not_called()
        yolo.assert_called_once()
        self.assertTrue(evidence["cobot_yolo"]["ready"])


if __name__ == "__main__":
    unittest.main()
