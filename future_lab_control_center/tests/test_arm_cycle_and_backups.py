"""Ciclo automático (contagem, com/sem câmera), cópias de posições e reinicializações."""
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import HTTPException
from pydantic import ValidationError

from backend.api import cell_routes as cell
from backend.api import cobot_routes as cobot
from backend.api import turtlebot_routes as turtle
from backend.pose_backups import LEGACY_ID, PoseBackups, with_timezone
from backend.restart_tracker import RestartTracker

POSES = {n: [0.1 * i] * 6 for i, n in enumerate(
    ["home", "scan", "pick_approach", "pick", "place_approach", "place"])}


class FakeArm:
    def __init__(self, reached=True, seen=None):
        self.poses, self.reached, self.seen = dict(POSES), reached, seen
        self.moves, self.pump_active, self.drops, self.tick = [], False, [], 0

    def load_poses(self): pass
    def clear_yolo_state(self): pass

    def goto_pose(self, name, *_a, **_k):
        self.moves.append(name)
        if name == "pick":
            self.pump_active = True
        return True

    def set_pump(self, on):
        if self.pump_active and not on:
            self.drops.append(self.moves[-1])
        self.pump_active = on
        return True

    def pose_is_reached(self, *_a, **_k):
        return self.reached, 0.0, None

    def get_last_yolo_msg(self):
        self.tick += 1
        return dict(self.seen, timestamp=self.tick) if self.seen else None


class CycleTests(unittest.TestCase):
    def setUp(self):
        self.saved = {k: (dict(v) if isinstance(v, dict) else v) for k, v in cell.cell_state.items()}
        clock = [1000.0]
        def sleep(sec): clock[0] += max(sec, 0.01)
        for p in (
            patch.object(cell.time, "sleep", sleep),
            patch.object(cell.time, "time", lambda: clock[0]),
            patch.object(cell.time, "monotonic", lambda: clock[0]),
            patch.object(cell, "emit_event"),  # sem isso, grava no registro real e abre um nó ROS
            patch.object(cobot, "start_yolo_test_process", return_value=True),
            patch.object(cobot, "stop_yolo_test_process"),
            patch.object(cobot, "is_yolo_process_alive", return_value=True),
            patch.object(turtle, "trigger_delivery", side_effect=AssertionError("TurtleBot comandado")),
            patch.object(turtle, "trigger_failure", side_effect=AssertionError("TurtleBot comandado")),
        ):
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(lambda: cell.cell_state.update(self.saved))

    def run_loop(self, arm, **options):
        cell.cell_state["cycle"] = {"done": 0, "finishing": False, "result": None}
        cell.cell_state.update(mode="auto", auto_running=True, panic_locked=False)
        cell._cycle_cancel = cell._abort_requested = False
        cell._pause_event.set()
        with patch.object(cell, "get_cobot_node", return_value=arm):
            cell._run_auto_loop(with_turtlebot=False, **options)
        return cell.cell_state["cycle"]

    def test_without_camera_repeats_count_times_without_turtlebot(self):
        arm = FakeArm()
        cycle = self.run_loop(arm, count=3, use_camera=False)
        self.assertEqual((cycle["done"], cycle["result"]), (3, "completed"))
        self.assertNotIn("scan", arm.moves)
        self.assertEqual(arm.drops, ["place"] * 3)
        self.assertEqual(arm.moves[-1], "home")
        self.assertFalse(cell.cell_state["auto_running"])

    def test_with_camera_picks_only_when_a_can_is_seen(self):
        arm = FakeArm(seen={"class": "tin_valid_blue_square", "confidence": 0.9})
        self.assertEqual(self.run_loop(arm, count=2, use_camera=True)["done"], 2)

        for seen in (None, {"class": "tin_invalid", "confidence": 0.9},
                     {"class": "tin_valid_red_triangle", "confidence": 0.3}):
            arm = FakeArm(seen=seen)
            moves = arm.moves
            original = arm.goto_pose
            def goto(name, *a, **k):
                if moves.count("scan") >= 2:      # duas inspeções vazias e o operador encerra
                    cell.cell_state["cycle"]["finishing"] = True
                return original(name, *a, **k)
            arm.goto_pose = goto
            cycle = self.run_loop(arm, count=1, use_camera=True)
            self.assertEqual((cycle["done"], cycle["result"]), (0, "stopped"))
            self.assertNotIn("pick", arm.moves)

    def test_confidence_changed_during_inspection_is_used(self):
        arm = FakeArm(seen={"class": "tin_valid_blue_square", "confidence": 0.5})
        cell.cell_state["yolo_conf"] = 0.9
        original = arm.get_last_yolo_msg
        def read():
            if arm.tick == 5:
                cell.cell_state["yolo_conf"] = 0.4
            return original()
        arm.get_last_yolo_msg = read
        self.assertEqual(self.run_loop(arm, count=1)["done"], 1)
        self.assertGreater(arm.tick, 5)

    def test_unconfirmed_place_returns_the_can_and_stops(self):
        arm = FakeArm(reached=False)
        cycle = self.run_loop(arm, count=3, use_camera=False)
        self.assertEqual((cycle["done"], cycle["result"]), (0, "failed"))
        self.assertEqual(arm.drops, ["pick"])

    def test_finish_stops_after_current_can(self):
        arm = FakeArm()
        original = arm.goto_pose
        def goto(name, *a, **k):
            if name == "place":
                cell.cell_state["cycle"]["finishing"] = True
            return original(name, *a, **k)
        arm.goto_pose = goto
        cycle = self.run_loop(arm, use_camera=False)
        self.assertEqual((cycle["done"], cycle["result"]), (1, "stopped"))

    def test_blind_cycle_never_involves_turtlebot(self):
        with self.assertRaises(HTTPException) as e:
            cell.start_auto_mode(cell.AutoStartSchema(use_camera=False, with_turtlebot=True))
        self.assertEqual(e.exception.status_code, 422)
        with self.assertRaises(ValidationError):
            cell.AutoStartSchema(count=0)

    def test_partial_settings_do_not_change_the_rest(self):
        cell.cell_state.update(mode="manual", arm_speed=0.15, cooldown_sec=7, panic_locked=False)
        with patch.object(cobot, "write_yolo_conf") as write:
            cell.set_cell_mode(cell.CellModeSchema(yolo_conf=0.45))
        write.assert_called_once_with(0.45)
        self.assertEqual([cell.cell_state[k] for k in ("mode", "arm_speed", "cooldown_sec")], ["manual", 0.15, 7])


class BackupTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / "test_table_poses.yaml"
        self.store = PoseBackups(self.file)

    def test_named_copy_keeps_name_date_and_reports_changes(self):
        bid = self.store.create(POSES, "  Mesa   nova ")
        item = self.store.list({**POSES, "pick": [9] * 6})[0]
        self.assertEqual((item["id"], item["name"], item["auto"], item["changed"]), (bid, "Mesa nova", False, ["pick"]))
        self.assertRegex(item["saved_at"], r"^\d{4}-\d\d-\d\dT.*[+-]\d\d:\d\d$")
        self.assertEqual(self.store.poses_of(bid), POSES)
        self.store.rename(bid, "Outra")
        self.assertEqual(self.store.list(POSES)[0]["name"], "Outra")
        self.store.delete(bid)
        self.assertEqual(self.store.list(POSES), [])

    def test_keep_current_only_when_there_is_no_equal_copy(self):
        self.store.keep_current(POSES)
        self.store.keep_current(POSES)
        self.assertEqual(len(self.store.list(POSES)), 1)

    def test_old_bak_is_listed_and_bad_ids_are_refused(self):
        self.file.with_suffix(".yaml.bak").write_text("_last_saved: '2026-08-06 16:05:45'\nhome: [0, 0, 0, 0, 0, 0]\n")
        item = self.store.list(POSES)[0]
        self.assertEqual((item["id"], item["saved_at"]), (LEGACY_ID, with_timezone("2026-08-06 16:05:45")))
        for bad in ("../test_table_poses", "x", ""):
            with self.assertRaises(KeyError):
                self.store.delete(bad)
        for bad in ("", "   ", "a" * 61):
            with self.assertRaises(ValueError):
                self.store.create(POSES, bad)

    def test_automatic_copies_are_pruned_but_named_are_not(self):
        named = self.store.create(POSES, "Minha")
        for i in range(13):
            self.store.create({**POSES, "home": [i] * 6}, None, auto=True)
        items = self.store.list(POSES)
        self.assertEqual(len(items), 11)
        self.assertIn(named, [i["id"] for i in items])


class RestartTests(unittest.TestCase):
    def test_signal_from_before_the_restart_does_not_unlock(self):
        now = [100.0]
        with patch("backend.restart_tracker.time.time", lambda: now[0]):
            tr = RestartTracker(settle_sec=75, timeout_sec=240)
            self.assertEqual(tr.read(True)["phase"], "idle")
            self.assertTrue(tr.begin())
            self.assertFalse(tr.begin())
            self.assertEqual(tr.read(True)["phase"], "sending")
            tr.sent(); now[0] += 10
            self.assertEqual(tr.read(True)["phase"], "waiting")
            now[0] += 70
            self.assertEqual(tr.read(True)["phase"], "idle")
            tr.begin(); tr.sent(); now[0] += 241
            self.assertEqual(tr.read(False)["phase"], "failed")
            self.assertEqual(tr.read(True)["phase"], "idle")


if __name__ == "__main__":
    unittest.main()
