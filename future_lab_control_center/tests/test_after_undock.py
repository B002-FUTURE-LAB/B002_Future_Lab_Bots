import math
import types
import unittest
from unittest.mock import patch

from backend import after_undock

DOCK = {"x": -0.115, "y": -0.211, "yaw": 0.0}


class FakeNode:
    def __init__(self, scans=(), docked=False, amcl_ok=False):
        self.scans, self.is_docked, self.amcl_ok = list(scans), docked, amcl_ok
        self.speed = (0.0, 0.0)
        self.dock_odom = {"x": 1.0, "y": 2.0, "yaw": math.pi / 2}
        self.current_pose = {"x": 1.0, "y": 1.7, "yaw": -math.pi / 2}

    def get_scan_status(self):
        return {"fresh": self.scans.pop(0) if len(self.scans) > 1 else self.scans[0]}

    def get_amcl(self):
        return {"amcl_ok": self.amcl_ok}


class AfterUndockTest(unittest.TestCase):
    def run_it(self, node, dock=DOCK, localization=True, start_laser=None, just_undocked=True):
        sent, started = [], []

        def laser():
            started.append(1)
            if start_laser:
                start_laser()

        def wait(condition, _seconds):
            return any(condition() for _ in range(2))

        with patch.object(after_undock, "_wait", wait):
            after_undock.run(node, lambda: dock, lambda: localization, laser, sent.append, just_undocked)
        return sent, started

    def test_position_comes_from_dock_and_wheels(self):
        sent, started = self.run_it(FakeNode([True]))
        self.assertEqual(started, [])  # laser já ligado: nenhum pedido ao robô
        self.assertAlmostEqual(sent[0]["x"], -0.415)
        self.assertAlmostEqual(sent[0]["y"], -0.211)
        self.assertAlmostEqual(abs(sent[0]["yaw"]), math.pi)
        self.assertEqual(after_undock.phase(), "located")

    def test_laser_that_did_not_start_is_asked_again(self):
        node = FakeNode([False])
        sent, started = self.run_it(node, start_laser=lambda: setattr(node, "scans", [True]))
        self.assertEqual((len(started), len(sent)), (1, 1))

    def test_dead_laser_gives_up_without_marking(self):
        sent, started = self.run_it(FakeNode([False]))
        self.assertEqual((len(started), sent), (2, []))
        self.assertEqual(after_undock.phase(), "failed")

    def test_never_replaces_or_guesses(self):
        self.assertEqual(self.run_it(FakeNode([True], amcl_ok=True))[0], [])
        self.assertEqual(self.run_it(FakeNode([True]), localization=False)[0], [])
        self.assertEqual(self.run_it(FakeNode([True]), dock=None)[0], [])
        self.assertEqual(self.run_it(FakeNode([False], docked=True)), ([], []))
        far = FakeNode([True])
        far.current_pose = {"x": 4.0, "y": 2.0, "yaw": 0.0}
        self.assertEqual(self.run_it(far)[0], [])
        unknown = FakeNode([True])
        unknown.dock_odom = None
        self.assertEqual(self.run_it(unknown, just_undocked=False)[0], [])
        self.assertEqual(len(self.run_it(unknown)[0]), 1)


class DockOdomTest(unittest.TestCase):
    def test_only_kept_when_still_on_dock(self):
        from backend.ros2_nodes import turtlebot_node as module
        remember = module.TurtleBotNode._remember_dock_odom
        node = types.SimpleNamespace(dock_odom=None, _still_since=None, speed=(0.0, 0.0), is_docked=True,
                                     current_pose={"x": 1.0, "y": 2.0, "yaw": 0.0})
        with patch.object(module.time, "time", side_effect=lambda: node.now):
            node.now = 100.0
            remember(node, False)
            self.assertIsNone(node.dock_odom)
            node.now = 103.5
            remember(node, False)
            self.assertEqual(node.dock_odom["x"], 1.0)
            node.speed, node.current_pose = (-0.1, 0.0), {"x": 0.8, "y": 2.0, "yaw": 0.0}
            remember(node, False)
            self.assertEqual(node.dock_odom["x"], 1.0)
            remember(node, True)
            self.assertIsNone(node.dock_odom)


if __name__ == "__main__":
    unittest.main()
