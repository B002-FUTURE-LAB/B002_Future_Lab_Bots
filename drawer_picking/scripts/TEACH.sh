#!/bin/bash
# Configuration stage: saves the poses of the cycle (never moves the arm).
# Needs RUN_REAL.sh (or RUN_SIM.sh) running in another terminal.
#
#   ./scripts/TEACH.sh real            home, look, drawer_A_approach, drawer_B_approach, dropoff
#   ./scripts/TEACH.sh real look       only the look pose (camera facing the person, gesture mode)
#   ./scripts/TEACH.sh real B          only drawer B (the other poses stay as saved)
#   ./scripts/TEACH.sh real home B     home and drawer B
#   ./scripts/TEACH.sh real --missing  only the poses not saved yet
#   ./scripts/TEACH.sh real dropoff    only the dropoff point
#
# Real robot: [r] release servos (HOLD THE ARM), move it by hand, [Enter] save + lock.
# [k] keeps the saved pose (also after a refused try); nothing is overwritten unless saved with Enter.
# Simulation: drag the gimbal in RViz, Plan & Execute, [Enter].
# Drawer safe pose (drawer_N_safe): waypoint clear of the cabinet; the arm goes home -> safe ->
# drawer and back the same way. "B" teaches drawer B's safe and approach poses.
# Drawer pose: cup in front of the item, pointing at it. Enter asks the distance to the first
# item (cm, 5-13, one decimal allowed: 8.5 or 8,5) and saves both only if that distance
# + 2.5 cm is possible.
# Saved to config/drawer_poses_<mode>.yaml.
source "$(dirname "$0")/common.sh"
set_mode "$1"; shift
ros ros2 run drawer_picking drawer_teach --mode "$MODE" "$@"
