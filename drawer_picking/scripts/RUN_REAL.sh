#!/bin/bash
# Real robot: restart mycobot_bridge on the Jetson Nano (same steps as
# cobot/mycobot_docker/RUN_PLANNING_PC.sh), then MoveIt 2 + RViz + cabinet.
# Needs JETSON_NANO_SSH_PASSWORD in future_lab_control_center/.env
# (JETSON_NANO_IP and JETSON_NANO_SSH_USER are optional).
# Also starts the cobot camera stream on the Nano (gesture mode, key g).
# Then, in another terminal: ./scripts/TEACH.sh real (once), ./scripts/RUN_STATE_MACHINE.sh real
source "$(dirname "$0")/common.sh"
set_mode real

ENV_FILE="$ROOT/../future_lab_control_center/.env"
[ -f "$ENV_FILE" ] && { set -a; source "$ENV_FILE"; set +a; }
PASS="${JETSON_NANO_SSH_PASSWORD:?Set JETSON_NANO_SSH_PASSWORD in $ENV_FILE}"
NANO="${JETSON_NANO_SSH_USER:-er}@${JETSON_NANO_IP:-192.168.0.62}"
nano() { timeout 12 sshpass -p "$PASS" ssh -o StrictHostKeyChecking=no -o ConnectTimeout=8 "$NANO" "$1"; }

ensure_container
stop_ros
build

echo "Restarting mycobot_bridge on $NANO..."
nano "echo '$PASS' | sudo -S fuser -k /dev/ttyTHS1; pkill -9 -f mycobot_bridge" >/dev/null 2>&1
sleep 2
nano 'nohup bash ~/start_bridge.sh >/tmp/bridge.log 2>&1 </dev/null &' >/dev/null 2>&1
sleep 4
if [ "$(nano 'pgrep -f mycobot_bridge | wc -l' 2>/dev/null)" -gt 0 ] 2>/dev/null; then
  echo "Bridge OK"
else
  echo "Bridge FAILED. Check: ssh $NANO 'cat /tmp/bridge.log'"; exit 1
fi

# Cobot camera for the gesture mode (key g): MJPEG stream from the Nano (cobot's nano_camera_server.py).
# arm_camera_node uses the same camera, so it is stopped. A failure here only disables key g.
echo "Starting the cobot camera stream on $NANO..."
CAM_URL="http://${JETSON_NANO_IP:-192.168.0.62}:8080/snapshot.jpg"
timeout 15 sshpass -p "$PASS" scp -o StrictHostKeyChecking=no -o ConnectTimeout=8 \
  "$ROOT/../cobot/mycobot_docker/nano_camera_server.py" "$NANO:nano_camera_server.py" >/dev/null 2>&1
nano 'pkill -9 -f "[n]ano_camera_server"; pkill -9 -f "[a]rm_camera_node"' >/dev/null 2>&1
sleep 1
nano 'nohup python3 -u ~/nano_camera_server.py --device 0 --port 8080 >/tmp/camera.log 2>&1 </dev/null &' >/dev/null 2>&1
for _ in 1 2 3 4 5 6 7 8 9 10; do
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$CAM_URL")" = 200 ] && break
  sleep 1
done
if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$CAM_URL")" = 200 ]; then
  echo "Camera OK (${CAM_URL%/snapshot.jpg}/stream.mjpg)"
else
  echo "WARNING: camera stream not up; gesture mode (key g) will not work. Check: ssh $NANO 'cat /tmp/camera.log'"
fi

xhost +local:root >/dev/null 2>&1
ros ros2 launch drawer_picking drawer_cell.launch.py use_mock_bridge:=false
