#!/bin/bash
# State machine: keys a/b fetch an item from that drawer, g gesture, h home, q quit.
# g: the arm goes to the taught look pose and the camera waits for 1 finger (drawer A), 2 (B) or 3 (C).
#    sim: PC webcam; real: cobot camera streamed by the Nano (started by RUN_REAL.sh).
# Needs RUN_SIM.sh / RUN_REAL.sh running. In real mode, only taught poses are used.
#
#   ./scripts/RUN_STATE_MACHINE.sh sim
#   ./scripts/RUN_STATE_MACHINE.sh real --speed 0.1 --linear-speed 0.015
#   options: --camera auto|N|URL  --gesture-hold 1.5  --gesture-timeout 30  --no-window
source "$(dirname "$0")/common.sh"
set_mode "$1"; shift
ensure_vision
camera_source
ros ros2 run drawer_picking drawer_state_machine --mode "$MODE" --camera "$CAMERA" "$@"
