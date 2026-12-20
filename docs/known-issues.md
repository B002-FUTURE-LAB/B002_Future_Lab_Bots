# Known Issues & Hardware Limitations

This page documents the known hardware quirks, firmware limitations, and unimplemented endpoints of the B002 Future Lab Bots platform.

---

## 1. Local Environment Configuration (`.env`)

> [!IMPORTANT]
> **Configure `.env` Locally Before Running**
> Specific network addresses, service ports, and private device credentials are intentionally omitted from public documentation. Copy `future_lab_control_center/.env.example` from the [GitHub repository](https://github.com/B002-FUTURE-LAB/B002_Future_Lab_Bots/blob/main/future_lab_control_center/.env.example) to a local `.env` file (git-ignored) and fill in your laboratory values before launching the stack.

---

## 2. Submodule Branch & Git Metadata Quirks

- **`cobot` submodule branch**: `.gitmodules` now lists `featnew-yolo`, the branch that contains the pinned commit. Still use `git submodule update --init --recursive`, which checks out the exact pinned SHA, rather than `--remote`.

---

## 3. Hardware & Firmware Limitations

### iRobot Create 3 Base (`<CREATE3_BASE_IP>`)

1. **Deep Sleep Off-Dock**: If the TurtleBot 4 is left undocked for more than ~15–20 minutes idle, the Create 3 base enters Deep Sleep and shuts down `usb0`. Software cannot wake it remotely; the robot must be placed physically on the powered charging dock.
2. **Post-Undock Odometry / Laser Stabilization**: Immediately after `/undock` completes, the Create 3 base's gyro/odometry and AMCL particle filter need several seconds to settle after backing off the dock ramp. `waypoints.yaml` enforces `post_undock_stabilize_s: 8.0` seconds before sending the first `NavigateToPose` goal. Reducing this below `5.0 s` increases initial path oscillation.
3. **IR Dock Alignment Sensitivity**: If `predock_point` is more than `~0.80 m` from `dock_station` or angled away from the IR emitter cone, `/dock` may fail on the first attempt. `MissionBase` is configured with `dock_tries: 2` and returns to `predock_point` between attempts. The Create 3 drives by infrared during `/dock` and ignores the lidar, so `MissionBase` watches `/scan` and cancels the maneuver if an object comes within 0.26 m of the robot center away from the station, if the robot strays more than 0.80 m from the station, or after 45 s. The dashboard dock button is not watched; it only cancels after its 60 s timeout.

### MyCobot 280 & Jetson Nano (`<JETSON_NANO_IP>`)

1. **Compact 280 mm Kinematic Envelope**: Cartesian MoveIt planning (`RRTConnect`) frequently fails near workspace boundaries. All production pick-and-place routines therefore use calibrated 6-DOF joint-space targets (`cobot_poses.yaml`) verified via `goto_pose_verified()`.
2. **Serial `[0, 0, 0, 0, 0, 0]` Glitch Filtering**: The Atom firmware on `/dev/ttyTHS1` (`1000000` baud) occasionally returns all-zero angles or an empty list on a single serial read. `nano_micro_bridge.py` (`do_get_angles`) rejects empty or short reads but does **not** retry or filter all-zero readings yet.
3. **Dual Network Interface (`<NANO_WIFI_IP>` Wi-Fi vs. `<NANO_ETH_IP>` Ethernet)**: The Nano may switch between its Wi-Fi and wired addresses. The backend tries both and only accepts an address that answers on the Nano's bridge port or SSH; ping is not enough, because another device can hold the same IP. Reserve both addresses in the router.

### TurtleBot 4 network bridge

1. **Base goes silent after a bringup or Raspberry Pi restart**: the Create 3 answers ping but publishes nothing until its application is restarted. `turtlebot4_jazzy/config/rpi_turtlebot4/install_link_recover.sh` installs a service that detects and recovers this.
2. **Base messages arrive twice**: `zenoh_rasp` keeps the reader of the previous `create3_republisher` after a bringup restart. The same service restarts the bridge.
3. **Telemetry lost right after dock or undock**: the PC bridge (`future_lab_zenoh`) keeps one extra request route each time the robot side restarts, so one click reaches the robot several times. The repeated goal makes `create3_republisher` exit (`Failed to accept new goal`) and the base goes silent. `backend/bridge_guard.py` counts the routes before every dock, undock and mission, restarts the PC bridge when there is more than one, and also checks every 10 s while the robot is idle. Commands sent from a terminal (`ros2 action send_goal /undock ...`) do not go through this check. A second `/dock` sent while the first is still running has the same effect (`create3_republisher` exits with code -11); `MissionBase` never sends one and cancels the running maneuver first.
4. **Lidar stays off after undock**: the robot asks the lidar to start only once; if the driver is not ready it logs `Service start_motor unavailable` and gives up. After an undock sent from the dashboard, `backend/after_undock.py` waits for `/scan` and asks again up to two times. Undocks done by a mission or from a terminal do not go through this check.
5. **Low objects and table tops**: the lidar sees only a slice about 19 cm above the floor, and the camera is not used for avoidance. Nav2 keeps 0.40 m from what the lidar sees (`inflation_radius` in `nav2_custom.yaml`); keep the routes clear of anything lower or overhanging.
6. **`failure_pickup` is too close to an obstacle**: the waypoint is 0.10 m from a mapped obstacle, less than the robot radius, so the defect mission cannot reach it. Record it again before using that mission.

---

## 4. Unimplemented / Deprecated API Endpoints

- **`POST /api/v1/turtlebot/mission/patrol`**: Returns `HTTP 501 Not Implemented` because `MissionManager` currently exposes `/start_delivery`, `/start_failure`, and `/start_restock`, while `patrol.py` is a standalone script.
- **`POST /api/v1/turtlebot/set_dock_status`**: Returns `HTTP 410 Gone`; dock status is read strictly from live Create 3 `/dock_status` telemetry.
