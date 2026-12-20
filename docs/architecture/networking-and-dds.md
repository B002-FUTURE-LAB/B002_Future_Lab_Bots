# Networking, DDS Domains & Cross-Domain Bridging

The B002 robotic cell integrates hardware running two incompatible ROS 2 distributions (**ROS 2 Jazzy Jalisco** on Ubuntu 24.04 and **ROS 2 Galactic Geochelone** on Ubuntu 20.04) across Wi-Fi (`<LAB_SUBNET_CIDR>`) and USB-Ethernet (`<CREATE3_SUBNET_CIDR>`). This page explains how DDS discovery, domain isolation, and cross-domain bridging are architected.

---

## Why Two ROS Domains Exist

```mermaid
flowchart LR
  subgraph D0["ROS_DOMAIN_ID = 0 (ROS 2 Jazzy / CycloneDDS on loopback)"]
    ZR["zenoh_base + zenoh_rasp\n(Raspberry Pi)"]
    ZP["future_lab_zenoh\n(Host PC)"]
    TB4["TurtleBot 4 RPi4\n<TURTLEBOT_IP>\ncreate3_republisher"]
    C3["Create 3 Base\n<CREATE3_BASE_IP> (usb0)"]
    NAV["Host Nav2 + Mission Manager\n+ Mission Signal Agent (:<MISSION_SIGNAL_PORT>)"]
    RVIZ3D["Host 3D RViz\nrviz2_cobot_tb4_3d"]
    TBNode["Backend TurtleBotNode\n(in-process rclpy)"]
  end

  subgraph D42["ROS_DOMAIN_ID = 42 (ROS 2 Galactic / Docker)"]
    MC["mycobot_ros2 Container\nMoveIt 2 + CobotNode"]
    EXP["UDP Joint Exporter\ntools_mycobot_joint_udp_exporter.py"]
  end

  subgraph NANO["Jetson Nano (<JETSON_NANO_IP>)"]
    HTTP8088["nano_micro_bridge.py\nHTTP :<NANO_BRIDGE_PORT>"]
    CAM8080["Camera Stream\nHTTP :<CAMERA_STREAM_PORT>/stream.mjpg"]
  end

  C3 <-->|"USB-C RNDIS"| TB4
  TB4 <--> ZR
  ZR <-->|"TCP over Wi-Fi"| ZP
  NAV <--> ZP
  TBNode <--> ZP
  RVIZ3D <--> ZP
  MC <-->|"HTTP REST :<NANO_BRIDGE_PORT>"| HTTP8088
  EXP -->|"UDP JSON :<UDP_JOINT_PORT> / :<LEGACY_UDP_PORT>"| RVIZ3D
```

### Domain 0: TurtleBot 4 & Host Navigation (`ROS 2 Jazzy`)

- **RMW Implementation**: `rmw_cyclonedds_cpp`, restricted to loopback on both the Host PC and the Raspberry Pi. No DDS traffic crosses the Wi-Fi.
- **Bridges**: `zenoh_base` and `zenoh_rasp` on the Raspberry Pi and `future_lab_zenoh` on the Host PC carry the topics, services and actions between the two machines over one TCP connection.
- **Allow list**: only names listed in `future_lab_control_center/zenoh/pc_bridge.json5` cross to the PC. Anything else, such as `/start_motor`, must be called on the robot over SSH.
- **Environment**: load `turtlebot4_jazzy/setup.bash`. Do not set `ROS_DISCOVERY_SERVER` or switch to FastDDS: the robot becomes invisible.
- **Known trap**: after the robot side restarts, the PC bridge can keep old action routes and deliver one request several times. `backend/bridge_guard.py` detects and clears this; see [Known issues](../known-issues.md). The reasons for this design are in [decision 0010](decisions/0010-cyclonedds-zenoh.md).

### Domain 42: MyCobot MoveIt 2 & Control Center (`ROS 2 Galactic` / Hybrid)

- **Why a Separate Domain?** ROS 2 Galactic (FastDDS v2.3 / CycloneDDS v0.8) and ROS 2 Jazzy (FastDDS v2.14) have incompatible CDR/RTPS wire discovery handshakes when sharing the same domain ID and `--ipc: host` shared memory segments (`see ADR-0001`).
- **Isolation**: The `mycobot_ros2` Docker container runs on `ROS_DOMAIN_ID=42` (`cobot/mycobot_docker/docker-compose.yml`), preventing RTPS participant collisions with the TurtleBot 4 stack on `ROS_DOMAIN_ID=0`.

---

## How the Two Domains Communicate Without `ros1_bridge` or DDS Collisions

Because a single Python process can only initialize `rclpy` in one `ROS_DOMAIN_ID` and one ROS distribution, the system uses three clean, deterministic bridges:

### 1. Control Center Backend + Host Mission Signal Agent (`HTTP :<MISSION_SIGNAL_PORT>`)

- The FastAPI backend (`future_lab_control_center/backend/main.py`) runs on the Host PC in **ROS 2 Jazzy (`ROS_DOMAIN_ID=0`)** so its in-process `TurtleBotNode` and `CobotNode` can subscribe directly to `/odom`, `/scan`, `/amcl_pose`, `/dock_status`, `/battery_state`, and `/turtlebot_at_pickup`.
- For MyCobot hardware actuation, `CobotNode` talks directly to the Jetson Nano's `nano_micro_bridge.py` over **HTTP `:<NANO_BRIDGE_PORT>`** (`GET /get_angles`, `GET /move_joints`, `POST /pump/on`, `POST /pump/off`, `GET /status`) and dispatches MoveIt trajectories into the `mycobot_ros2` container via `docker exec` when MoveIt planning is active.
- For high-reliability mission signals on `ROS_DOMAIN_ID=0` (`/product_class`, `/item_released_on_tb4`, `/start_delivery`, `/stop_mission`), the Host PC runs a dedicated persistent ROS 2 Jazzy daemon: `mission_signal_agent.py` listening on `127.0.0.1:<MISSION_SIGNAL_PORT>`.

### 2. Cross-Distro Joint State Mirroring Over Local UDP (`integration_cobot_tb4`)

To visualize **both** the MyCobot 280 and the TurtleBot 4 in a single ROS 2 Jazzy RViz2 window (`rviz2_cobot_tb4_3d`) on `ROS_DOMAIN_ID=0`:

1. Inside the `mycobot_ros2` container (ROS 2 Galactic, Domain 42), `integration_cobot_tb4/tools/tools_mycobot_joint_udp_exporter.py` subscribes to `/joint_states` (`sensor_msgs/msg/JointState`) and serializes the 6 joint positions as compact JSON packets over localhost UDP (`127.0.0.1:<UDP_JOINT_PORT>`).
2. On the Host PC (ROS 2 Jazzy, Domain 0), `integration_cobot_tb4/tools/tools_mycobot_joint_udp_receiver.py` listens on UDP `:<UDP_JOINT_PORT>`, re-stamps the joint angles with the host's Jazzy clock, and publishes `/mycobot/joint_states` into a dedicated `mycobot_ state_publisher` namespace (`frame_prefix: mycobot_`).
3. A static transform publisher anchors `map -> mycobot_base_link` using `integration_cobot_tb4/config/anchor.yaml` (`x=-0.338, y=1.106, z=0.800`).

> [!NOTE]
> A legacy shadow bridge also exists in `cobot/cobot_shadow_bridge/cobot_importer_jazzy.py` (UDP port `:<LEGACY_UDP_PORT>` → `/mycobot_shadow/joint_states`), superseded in the integrated 3D view by `integration_cobot_tb4/tools/tools_mycobot_joint_udp_{exporter,receiver}.py` on UDP `:<UDP_JOINT_PORT>`.

---

## Required Environment Variables for CLI Inspection

Whenever you open a new terminal on the **Host Control PC** to inspect TurtleBot 4 topics, load the workspace environment:

```bash
source ~/B002_Future_Lab_Bots/turtlebot4_jazzy/setup.bash
```

It selects domain 0, CycloneDDS and the loopback profile. The `future_lab_zenoh` container must be running.

> [!WARNING]
> Never run `ros2` CLI commands with `sudo` on the Host PC. A root-owned `_ros2_daemon` caches stale discovery state and prevents normal user shells from seeing the topics. If this happens, run `sudo pkill -f _ros2_daemon && ros2 daemon stop && ros2 daemon start`.
