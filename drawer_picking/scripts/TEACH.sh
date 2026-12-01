#!/bin/bash
# Configuration stage: saves the poses of the cycle (never moves the arm).
# Needs RUN_REAL.sh (or RUN_SIM.sh) running in another terminal.
#
#   ./scripts/TEACH.sh real            home, drawer_A..C_approach, dropoff
#   ./scripts/TEACH.sh real B          only drawer B
#   ./scripts/TEACH.sh real dropoff    only the dropoff point
#
# Real robot: [r] release servos (HOLD THE ARM), move it by hand, [Enter] save + lock.
# Simulation: drag the gimbal in RViz, Plan & Execute, [Enter].
# Drawer pose: cup in front of the item, pointing at it. Enter asks the distance to the first
# item (whole cm, 5-13) and saves both only if that distance + 5 cm is possible.
# Saved to config/drawer_poses_<mode>.yaml.
source "$(dirname "$0")/common.sh"
set_mode "$1"; shift
ros ros2 run drawer_picking drawer_teach --mode "$MODE" "$@"
