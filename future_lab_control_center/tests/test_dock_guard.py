"""Dock da missão: um pedido por vez, vigiado pelo laser."""
import math
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import MagicMock

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "turtlebot4_jazzy" / "scripts"))
import mission_base as mb  # noqa: E402
from action_msgs.msg import GoalStatus  # noqa: E402

STATION = (-0.115, -0.211)
LASER = (-0.04, 0.0, math.pi / 2)


def scan(distance=3.0, close=None, at=0.0):
    """Leitura de 720 pontos; `close` põe um objeto a essa distância, no ângulo `at` do robô."""
    ranges = [distance] * 720
    step = 2 * math.pi / 720
    if close:
        center = round(((at - LASER[2] + math.pi) % (2 * math.pi)) / step)
        for k in range(-10, 11):
            ranges[(center + k) % 720] = close
    return types.SimpleNamespace(ranges=ranges, range_min=0.15, angle_min=-math.pi, angle_increment=step,
                                 header=types.SimpleNamespace(frame_id="rplidar_link"))


class DockDangerTest(unittest.TestCase):
    PREDOCK = (-0.52, -0.07, 0.0)

    def test_clear_room_is_safe(self):
        self.assertIsNone(mb.dock_danger(scan(), self.PREDOCK, LASER, STATION))

    def test_object_beside_the_robot_is_danger(self):
        self.assertIn("objeto", mb.dock_danger(scan(close=0.2, at=math.pi / 2), self.PREDOCK, LASER, STATION))

    def test_station_wall_is_expected(self):
        docked = (*STATION, 0.0)
        self.assertIsNone(mb.dock_danger(scan(close=0.2, at=0.0), docked, LASER, STATION))

    def test_wandering_like_today_is_danger(self):
        self.assertIn("afastou", mb.dock_danger(scan(), (-0.51, -1.32, 0.0), LASER, STATION))
        self.assertIn("afastou", mb.dock_danger(scan(), (-0.078, 0.717, 0.0), LASER, STATION))


class Future:
    def __init__(self, value=None):
        self.value, self.callbacks = value, []

    def add_done_callback(self, callback):
        self.callbacks.append(callback)
        if self.value is not None:
            callback(self)

    def finish(self, value):
        self.value = value
        for callback in self.callbacks:
            callback(self)

    def result(self):
        return self.value


class Mission(mb.MissionBase):
    """MissionBase sem nó ROS."""

    def __init__(self):
        self.dock_tries, self._cb_group = 2, None
        self._is_cancelling = self._is_user_cancelled = self._finish_started = False
        self._auto_dock_recovering = self._completion_notified = False
        self._is_docked, self._last_scan_monotonic, self._current_goal_handle = False, None, None
        self.frame_id, self.base_frame_id = "map", "base_link"
        self.waypoints = {"dock_station": mb.Waypoint(*STATION, 0.0)}
        self.timers_, self.navs, self.goals = [], [], []
        self.dock_client = MagicMock()
        self.dock_client.send_goal_async.side_effect = self._send
        self._cmd_vel_pub = MagicMock()
        self.log, self.completed = MagicMock(), []
        self._on_complete = self.completed.append

    def _send(self, _goal):
        handle = types.SimpleNamespace(accepted=True, cancel_goal_async=MagicMock(), done=Future())
        handle.get_result_async = lambda: handle.done
        self.goals.append(handle)
        return Future(handle)

    def get_logger(self):
        return self.log

    def create_timer(self, _period, callback, callback_group=None):
        timer = types.SimpleNamespace(callback=callback, alive=True)
        timer.cancel = lambda: setattr(timer, "alive", False)
        self.timers_.append(timer)
        return timer

    def tick(self):
        for timer in list(self.timers_):
            if timer.alive:
                timer.callback()

    def navigate_to(self, name, done_cb, retry_count=0):
        self.navs.append((name, done_cb))

    def _pause_nav2_after_dock(self, done_cb):
        done_cb()

    def _cancel_navigation_wait(self):
        pass

    _cancel_navigation_retry = _stop_navigation_observers = _cancel_navigation_wait


def end(handle, status):
    handle.done.finish(types.SimpleNamespace(status=status))


class DockSequenceTest(unittest.TestCase):
    def setUp(self):
        self.mission, self.results = Mission(), []
        self.addCleanup(setattr, mb.time, "monotonic", mb.time.monotonic)
        self.now = 1000.0
        mb.time.monotonic = lambda: self.now

    def danger(self, reason="há um objeto encostando no robô"):
        self.mission._dock_danger = lambda _scan: reason

    def scans(self, count):
        for _ in range(count):
            self.mission._on_scan(scan())
            self.mission.tick()

    def test_retry_goes_back_to_predock_first(self):
        self.mission.dock(self.results.append)
        end(self.mission.goals[0], GoalStatus.STATUS_ABORTED)
        self.assertEqual(len(self.mission.goals), 1)
        self.assertEqual(self.mission.navs[0][0], "predock_point")
        self.mission.navs[0][1](True)
        end(self.mission.goals[1], GoalStatus.STATUS_SUCCEEDED)
        self.assertEqual(self.results, [True])

    def test_object_cancels_once_and_waits_for_the_base(self):
        self.danger()
        self.mission.dock(self.results.append)
        self.scans(2)
        self.mission.goals[0].cancel_goal_async.assert_not_called()
        self.scans(3)
        self.mission.goals[0].cancel_goal_async.assert_called_once()
        self.assertEqual(self.mission.navs, [])
        end(self.mission.goals[0], GoalStatus.STATUS_CANCELED)
        self.assertEqual(self.mission.navs[0][0], "predock_point")

    def test_unconfirmed_cancel_sends_nothing_else(self):
        self.danger(None)
        self.mission.dock(self.results.append)
        self.now += mb.DOCK_TIMEOUT_S + 1
        self.mission.tick()
        self.now += mb.DOCK_CANCEL_WAIT_S + 1
        self.mission.tick()
        self.assertEqual((self.results, self.mission.navs), ([False], []))
        self.mission.dock(self.results.append)
        self.assertEqual(len(self.mission.goals), 1)

    def test_mission_timeout_during_dock_never_overlaps(self):
        # 18:12:31 de 20/12: o segundo dock por cima do primeiro derrubou a ponte da base.
        self.mission.dock(self.results.append)
        self.mission.finish_mission(False, "Mission watchdog timeout")
        self.mission.goals[0].cancel_goal_async.assert_called_once()
        self.mission.tick()
        self.assertEqual(self.mission.navs, [])
        end(self.mission.goals[0], GoalStatus.STATUS_CANCELED)
        self.mission.tick()
        self.mission.tick()
        self.assertEqual([name for name, _ in self.mission.navs], ["predock_point"])
        self.assertEqual(self.results, [])
        self.mission.navs[0][1](True)
        self.assertEqual(len(self.mission.goals), 2)
        end(self.mission.goals[1], GoalStatus.STATUS_SUCCEEDED)
        self.assertEqual(self.mission.completed, [False])

    def test_operator_stop_cancels_the_dock_for_good(self):
        self.mission.dock(self.results.append)
        self.mission.cancel_current_mission()
        self.mission.goals[0].cancel_goal_async.assert_called_once()
        end(self.mission.goals[0], GoalStatus.STATUS_CANCELED)
        self.mission.tick()
        self.assertEqual((self.mission.navs, len(self.mission.goals)), ([], 1))
        self.assertEqual(self.mission.completed, [False])


if __name__ == "__main__":
    unittest.main()
