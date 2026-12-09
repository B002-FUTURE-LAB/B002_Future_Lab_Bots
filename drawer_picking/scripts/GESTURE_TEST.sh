#!/bin/bash
# Camera test, the arm does not move: opens the gesture camera and prints how many
# fingers it reads. Use it to check the light, the distance and the look pose.
#
#   ./scripts/GESTURE_TEST.sh sim     PC webcam (RUN_SIM.sh not needed)
#   ./scripts/GESTURE_TEST.sh real    cobot camera (RUN_REAL.sh running: it starts the Nano stream)
#   options: --camera auto|N|URL  --hold 1.0  --no-window
source "$(dirname "$0")/common.sh"
set_mode "$1"; shift
ensure_container
build
ensure_vision
camera_source
ros ros2 run drawer_picking drawer_gesture_test --camera "$CAMERA" "$@"
