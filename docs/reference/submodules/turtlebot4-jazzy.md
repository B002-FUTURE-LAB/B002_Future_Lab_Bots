# Submodule Reference: `turtlebot4_jazzy` (`Bot_HOF`)

- **Repository URL**: `git@github.com:B002-FUTURE-LAB/Bot_HOF.git`
- **Mount Path**: `turtlebot4_jazzy/`
- **ROS Distribution**: ROS 2 **Jazzy Jalisco** (`Ubuntu 24.04 LTS`)
- **DDS Configuration**: `ROS_DOMAIN_ID=0`, `RMW_IMPLEMENTATION=rmw_cyclonedds_cpp` on loopback, with Zenoh bridges to the robot

---

## Directory Layout

```text
turtlebot4_jazzy/
├── config/
│   ├── nav2_custom.yaml                  # Nav2 parameters used by the dashboard
│   ├── cyclonedds_loopback.xml           # CycloneDDS profile (loopback only)
│   ├── rpi_turtlebot4/                   # Copies of the robot configuration, bridges and recovery service
│   ├── lab.yaml                          # Procedural laboratory geometry definition
│   └── super_client_configuration.xml    # FastDDS XML profile for SUPER_CLIENT connection to :<TB4_DISCOVERY_PORT>
├── maps/
│   ├── Mapa_Lab.pgm                      # 2D occupancy grid raster map of Lab B002
│   └── Mapa_Lab.yaml                     # Map metadata (resolution, origin, thresholds)
├── params/
│   ├── nav2.yaml                         # Custom Nav2 parameters (MPPI/DWB controller, costmaps, AMCL)
│   └── waypoints.yaml                    # Mission waypoints and timeout/freshness parameters
├── scripts/
│   ├── mission_manager.py                # Central mission orchestrator node
│   ├── mission_base.py                   # Shared base class (undock, dock, Nav2 client, TF/sensor gates)
│   ├── delivery_routine.py               # Sorting delivery state machine (red / blue cans)
│   ├── failure_routine.py                # Defective item quarantine state machine
│   ├── restock_routine.py                # Inventory restock state machine
│   ├── cancel_navigation_goals.py        # Cancels active Nav2 NavigateToPose goals
│   ├── wait_for_map_tf.py                # Auto-publishes /initialpose from dock_station when docked
│   ├── navigate_once.py                  # Single-waypoint CLI navigation helper
│   ├── patrol.py                         # Standalone multi-waypoint patrol loop script
│   ├── vision_lid_classifier.py          # OAK-D / OpenCV lid color classifier
│   └── vision_lid_classifier_simple.py   # Lightweight HSV color classifier
├── sim/
│   ├── Dockerfile                        # ROS 2 Jazzy + Gazebo Harmonic simulation image
│   ├── run_lab_world.sh                  # Launches Gazebo simulation with GPU auto-detection
│   ├── run_docker.sh                     # Interactive container shell launcher
│   └── worlds/my_lab.sdf                 # Generated SDF world matching Lab B002
├── start_discovery_server.sh             # Starts FastDDS Discovery Server (ID 0 on :<TB4_DISCOVERY_PORT>)
├── START_NAV_DISCOVERY.sh                # Launches Localization + Nav2 + wait_for_map_tf.py
├── START_SLAM_DISCOVERY.sh               # Launches SLAM Toolbox with Discovery Server
├── START_RVIZ_DISCOVERY.sh               # Launches RViz2 with Discovery Server
└── START_MISSION_DISCOVERY.sh            # Launches mission_manager.py with waypoints.yaml
```

---

## Waypoint Coordinates (`params/waypoints.yaml`)

All coordinates are defined in the `map` frame (`maps/B002_map.yaml`):

| Waypoint Key | `x (m)` | `y (m)` | `yaw (rad)` | Role |
| :--- | :---: | :---: | :---: | :--- |
| `dock_station` | `-0.1149` | `-0.2112` | `0.0000` | Physical charging station pose (`is_docked == True`). |
| `predock_point` | `-0.5201` | `-0.0704` | `0.0000` | Staging pose `~0.43 m` from the dock used before `/dock`. |
| `pickup_point` | `-1.0785` | `0.1297` | `0.3482` | Loading position in front of the MyCobot 280 table. |
| `delivery_red` | `-4.5985` | `-0.0939` | `0.0000` | Drop-off destination for valid red cans (`tin_valid_red*`). |
| `delivery_blue` | `-4.4577` | `1.8776` | `0.0000` | Drop-off destination for valid blue cans (`tin_valid_blue*`). |
| `failure_pickup` | `-0.4201` | `0.9858` | `0.0000` | Secondary pickup pose for defective items (`FailureRoutine`). |
| `failure_zone` | `-4.4107` | `3.0277` | `0.0000` | Quarantine zone for defective items (`FailureRoutine`). |
| `inventory_point` | `-2.6267` | `-0.6102` | `0.0000` | Inventory collection point (`RestockRoutine`). |
| `supply_point` | `-1.1478` | `2.3001` | `0.0000` | Supply replenishment point (`RestockRoutine`). |

---

## Nav2 & Localization Customizations (`config/nav2_custom.yaml`)

To ensure reliable navigation inside the compact B002 laboratory corridors:

- **Explicit `robot_model_type` for ROS 2 Jazzy**: In ROS 2 Jazzy, `nav2_amcl` requires the fully qualified plugin class name `nav2_amcl::DifferentialMotionModel` (earlier Humble configs used `differential`, which causes `amcl` to crash on startup in Jazzy).
- **Distance from obstacles**: `inflation_radius` is `0.40 m` in both costmaps. The footprint radius is `0.19 m`, so paths keep away from objects but narrow passages remain usable. `cost_scaling_factor` must equal `inflation_cost_scaling_factor` in the controller.
- **Early braking**: the Collision Monitor slows the robot down when a collision is `1.8 s` away.
- **Progress check**: `0.25 m` in `10 s`, because the robot legitimately drives at `0.05 m/s` near objects.
- **Pre-Navigation Sensor Gate (`MissionBase`)**: Even after Nav2 lifecycle nodes activate, `MissionBase._wait_for_navigation_inputs` verifies 5 consecutive samples of fresh `/odom`, `/scan`, and `map -> odom -> base_link` transforms before dispatching `NavigateToPose`.
- **Supervised docking (`MissionBase.dock`)**: one `/dock` at a time, watched with `/scan`. It is cancelled if an object comes within `0.26 m` of the robot center away from the station, if the robot is more than `0.80 m` from the station, or after `45 s`. The robot returns to `predock_point` before the second attempt.
