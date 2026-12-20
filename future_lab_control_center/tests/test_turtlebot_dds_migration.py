import os
import types
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from backend.api import turtlebot_routes as routes
from backend.config import ros_env


class RosEnvTest(unittest.TestCase):
    def test_apply_sets_cyclone_and_drops_fastdds_leftovers(self):
        with patch.dict(os.environ, {"ROS_DISCOVERY_SERVER": "x", "ROS_SUPER_CLIENT": "True"}):
            ros_env.apply_ros_env()
            self.assertEqual("rmw_cyclonedds_cpp", os.environ["RMW_IMPLEMENTATION"])
            self.assertNotIn("ROS_DISCOVERY_SERVER", os.environ)
            self.assertNotIn("ROS_SUPER_CLIENT", os.environ)


class DockEvidenceTest(unittest.TestCase):
    def node(self, fresh, docked):
        return types.SimpleNamespace(
            telemetry_fresh=lambda: fresh, is_docked=docked,
            get_scan_status=lambda: {"fresh": False},
            get_subscriptions_info_by_topic=lambda *_a, **_k: [object()],
        )

    def undock(self, fresh, docked):
        with patch.object(routes, "_require_live_telemetry"), \
             patch.object(routes, "_run_create3_undock_action", return_value=(False, "falhou")), \
             patch.object(routes, "_manage_nav2_lifecycle", return_value={}), \
             patch.object(routes, "get_turtlebot_node", return_value=self.node(fresh, docked)):
            return routes.trigger_undock()

    def test_failed_undock_without_evidence_is_not_success(self):
        for fresh, docked in ((True, None), (False, False), (True, True)):
            with self.subTest(fresh=fresh, docked=docked), self.assertRaises(HTTPException):
                self.undock(fresh, docked)

    def test_measured_undocked_state_is_success(self):
        self.assertEqual("success", self.undock(True, False)["status"])

    def test_inventory_reports_silent_base_as_down(self):
        items = [{"id": 7, "ok": True}, {"id": 8, "ok": True}, {"id": 9, "ok": True}]
        with patch.object(routes, "_call_host_agent", return_value=items), \
             patch.object(routes, "get_turtlebot_node", return_value=self.node(False, None)):
            result = {item["id"]: item["ok"] for item in routes.get_system_inventory()}
        self.assertEqual({7: False, 8: True, 9: False}, result)


if __name__ == "__main__":
    unittest.main()
