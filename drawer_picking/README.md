# drawer_picking

The MyCobot 280 JN fetches an item from one of **three drawers** (`A`, `B`, `C`), releases it
at a **dropoff point**, and returns home. Press `a`, `b` or `c` to choose the drawer,
up to three times each, or press `g` (**gesture**): the arm turns its camera to the
person, who shows **1, 2 or 3 fingers (drawer A, B or C)**.

To avoid hitting the cabinet (the planner does not know it), every trip to a
drawer starts and ends at **home** (the initial and safe pose), and the arm goes **in and out of
the drawer in a straight line along the suction cup axis**, slowly, and back
out the same way. The dropoff is reached with a normal (free) move.

You first **teach** the poses by hand (configuration stage). Then the state
machine moves through them. In simulation, `home` and the dropoff are
preselected; the drawers must be taught.

## Run

| Step | Simulation | Real robot |
| :--- | :--- | :--- |
| 1. Bringup (terminal 1) | `./scripts/RUN_SIM.sh` | `./scripts/RUN_REAL.sh` |
| 2. Teach poses (once) | drawers: `./scripts/TEACH.sh sim A B` | `./scripts/TEACH.sh real` |
| 3. Run (terminal 2) | `./scripts/RUN_STATE_MACHINE.sh sim` | `./scripts/RUN_STATE_MACHINE.sh real --speed 0.1` |
| Camera test (optional, arm does not move) | `./scripts/GESTURE_TEST.sh sim` (PC webcam) | `./scripts/GESTURE_TEST.sh real` (cobot camera) |

- The first run builds the Docker image (several minutes). ARM64 hosts work too.
- `RUN_REAL.sh` needs `JETSON_NANO_SSH_PASSWORD` in `future_lab_control_center/.env`.
- In real mode only taught poses are used. If one is missing, the state
  machine refuses to start and lists it.

## Dashboard (Control Center)

`RUN_STATE_MACHINE.sh` also serves a small API on port **8765** (`--http-port`, `0` = off):
`GET /status`, `POST /command {"cmd": "A"}` (a drawer letter, `g` gesture, `h` home). It queues the
same keys as the terminal and refuses commands while a cycle runs. The Control Center page
(`future_lab_control_center`, branch `feat/cobot-drawer-dashboard`, http://<host>:3000) shows one button per
container, Home, Gesture, the items left, the state and an optional camera view. The terminal keys keep working.

1. `./scripts/RUN_REAL.sh` (terminal 1)
2. `./scripts/RUN_STATE_MACHINE.sh real --speed 0.1` (terminal 2; press Enter to confirm the first move home)
3. `cd ../future_lab_control_center && docker compose up -d frontend backend`, open http://<host>:3000

**Drawer list**: one variable, `DRAWERS` (default `ABC`, in `scripts/common.sh`). Every drawer in it
must be taught (`./scripts/TEACH.sh real C`), or the state machine refuses to start and lists what is missing.
To run with fewer, e.g. only A and B: `DRAWERS=AB ./scripts/RUN_STATE_MACHINE.sh real`.
The keys, the gesture menu (3 fingers = C) and the dashboard follow it; no code change.

## First time on the lab host

1. Get the code (the branch must be pushed first, `cobot` included):
   ```bash
   git clone --recurse-submodules -b feat/drawer-picking <repo-url>
   # or, in an existing clone:
   git fetch && git checkout feat/drawer-picking && git submodule update --init --recursive
   ```
2. Host needs: Docker with the `compose` plugin, `sshpass`, a desktop session
   (RViz window), and network access to the Jetson Nano.
3. `future_lab_control_center/.env` must define `JETSON_NANO_SSH_PASSWORD`
   (optional: `JETSON_NANO_IP`, default `192.168.0.62`; `JETSON_NANO_SSH_USER`, default `er`).
4. Stop anything else driving the arm: `docker stop mycobot_ros2` (and the
   Control Center cell, if it is running).
5. Run the "Real robot" column above. Commit `config/drawer_poses_real.yaml`
   after teaching to keep the poses.

## Teach (configuration stage)

`TEACH.sh` **only saves poses; it never moves the arm**. Order: `home`, `look`,
`drawer_A_approach`, `drawer_B_approach`, `dropoff`. For each one, put the
arm in the pose and press `Enter`:

- Simulation: drag the gimbal in RViz, **Plan & Execute**, `Enter`.
- Real robot: `r` (servos go limp, **hold the arm**), move it by hand, `Enter`
  (saves and locks the servos).

| Pose | Where |
| :--- | :--- |
| `home` | Initial and safe pose: in front of the cabinet, well clear of it, wrist about as at the drawers |
| `look` | Cobot camera facing the person, at about the height of their hand, clear of the cabinet (gesture mode only) |
| `drawer_N_approach` | Cup in front of the item, **cup axis pointing at it** (the way the arm must go in) |
| `dropoff` | Cup where the item is released |

Each drawer has a single pose. `Enter` locks the servos and asks how many cm (whole,
5 to 13) from the pump to the **first** item; pose and distance are saved together.
The state machine goes that far straight forward along the cup axis from it, turns the suction on and
comes back to the same pose along the same line. The drawer is saved **only if
that distance + 5 cm is possible** (the third item). If not, nothing is saved and the
wizard shows the error and the same pose again (it cannot be skipped after an error).
The cup may roll about its own axis along the line, its direction does not change.
If you press `Enter` while the arm is still
exactly at another saved pose (it has not moved), the wizard asks again.

The wizard starts by listing what is saved. Keys: `Enter` save, `r` release servos (real only),
`k` **keep the saved pose** (also after a refused try), `n` skip (nothing saved yet), `b` back, `q` quit.
Only a pose that is saved with `Enter` (and passes the check) replaces the old one: a refused
pose, `k` or `q` leave the file as it was.
Re-teach part of the cell: `TEACH.sh real B` (drawer B), `TEACH.sh real dropoff`, `TEACH.sh real home`,
`TEACH.sh real look`, or several: `TEACH.sh real home B`. Only what is not saved yet:
`TEACH.sh real --missing`. To aim `look`, run `GESTURE_TEST.sh real` in another terminal and watch the camera window.
Poses go to `config/drawer_poses_real.yaml` (or `_sim.yaml`). The previous file
is kept as `.bak`.

## State machine

```
IDLE -> GO_HOME -> GO_DRAWER -> APPROACH* (taught distance, + 2.5, + 5 cm) -> SUCTION_ON -> RETRACT* (back to the drawer pose)
     -> BACK_TO_HOME -> GO_DROPOFF -> RELEASE -> RETURN_HOME -> IDLE
* straight line along the cup axis (--linear-speed, default 3 cm/s); the rest are free moves
any error -> ERROR -> straight back out (if inside) -> home (if near the cabinet)
          -> release at the dropoff (if held) -> home -> IDLE

key g:  IDLE -> GO_LOOK -> IDENTIFY_DRAWER (1 finger = A, 2 = B) -> the cycle above (from GO_HOME)
        nothing shown in --gesture-timeout s, or [q] in the camera window -> RETURN_HOME -> IDLE
```

**Gesture (key `g`).** The arm goes to `look` (a free move) and a camera window
opens. One hand in view; the number must be held for `--gesture-hold` seconds
(default 1.5, a bar fills up). Index + middle and thumb + index are both 2.
Only drawers that still have items are offered. Hand detection is
[MediaPipe Hands](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker),
already in the image (`scripts/common.sh` upgrades numpy once, which it needs).

| | Camera | Set up by |
| :--- | :--- | :--- |
| Simulation | PC webcam (`--camera auto`: first `/dev/video*` that gives frames) | `RUN_STATE_MACHINE.sh sim` makes the host webcams visible in the container |
| Real robot | cobot camera, MJPEG stream from the Nano (`http://<nano>:8080/stream.mjpg`) | `RUN_REAL.sh` starts cobot's `nano_camera_server.py` (and stops `arm_camera_node`, same camera) |

`look` is only required for key `g`: `a`/`b` keep working without it.
Options: `--camera auto|N|URL`, `--gesture-hold`, `--gesture-timeout` (default 30 s), `--no-window`.

**Distance.** Nothing is asked while running. The first access to a drawer goes
the taught distance; each time the suction is turned on there, the next access to
that same drawer (even after others in between) goes **2.5 cm further**,
to the item behind. Each drawer gives **3 items**; a 4th access is refused. The count restarts when the program is restarted (do it after
refilling) or the drawer is re-taught. There is no vacuum sensor: a pick that
grabbed nothing also counts.

The whole sequence is the `CYCLE` table in `state_machine.py`. Keys pressed
during a cycle are ignored. Before every straight move the path is checked:
it must follow the cup axis (within 5 deg), without tilting the cup, and be
100% reachable, or the arm does not move. In real mode the state machine
asks for confirmation before its first move to `home`.

## Files

```text
drawer_picking/
├── docker-compose.yml        # container drawer_picking_ros2, cobot packages mounted (not copied)
├── config/                   # taught poses: drawer_poses_real.yaml (drawer_poses_sim.yaml only if you teach in sim)
├── scripts/                  # RUN_SIM, RUN_REAL, TEACH, RUN_STATE_MACHINE, GESTURE_TEST (+ common.sh)
└── ros2_ws/src/drawer_picking/
    ├── drawer_picking/
    │   ├── state_machine.py  # the cycle (pure Python, unit tested)
    │   ├── poses.py          # pose names, example poses, load/save, checks
    │   ├── robot.py          # free moves (/move_action), straight lines (/compute_cartesian_path), bridge services
    │   ├── main.py           # drawer_state_machine: keys a/b, g (gesture)
    │   ├── gesture.py        # camera + MediaPipe Hands: fingers -> drawer; drawer_gesture_test
    │   ├── teach.py          # drawer_teach: configuration stage
    │   ├── prompt.py         # asks the pump -> first item distance (teach)
    │   ├── keyboard.py       # single-key input
    │   └── cabinet.py        # shows the example cabinet in RViz
    ├── launch/drawer_cell.launch.py   # cobot MoveIt + RViz + cabinet pose (CABINET)
    ├── config/drawer_cell.rviz        # robot, cabinet, MotionPlanning (gimbal + plan preview)
    ├── meshes/kks5_wall_assembly.stl
    └── test/
```

From the `cobot` submodule it uses `mycobot_description` (URDF),
`mycobot_280_jn_moveit_config` (MoveIt, RViz) and `mycobot_hw_interface`
(`mycobot_bridge`, mock in simulation). Do not run this container and
`cobot`'s `mycobot_ros2` stack at the same time: both use `ROS_DOMAIN_ID=42`.

## Example cell (simulation)

The KKS5 wall cabinet is shown 0.30 m in front of the robot. It is a visual
reference only, not a planning obstacle. The two example drawers are
central bins of its upper row. The example poses use different wrist
configurations per drawer, so the wizard and the state machine warn about
big joint swings between `home` and the drawers; teach the real cell with a
similar wrist to avoid that. Seen from the robot: `A` upper-left,
`B` upper-right.

## Tests

```bash
cd ros2_ws/src/drawer_picking && python3 -m pytest test -q
```
