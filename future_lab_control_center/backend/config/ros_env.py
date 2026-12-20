"""Ambiente ROS 2 unico do backend (CycloneDDS em loopback + ponte Zenoh).

Precisa ser aplicado antes do primeiro ``import rclpy`` do processo.
"""
import os

TB4_WS = "/home/future-lab/B002_Future_Lab_Bots/turtlebot4_jazzy"

ROS_ENV = {
    "ROS_DOMAIN_ID": "0",
    "RMW_IMPLEMENTATION": "rmw_cyclonedds_cpp",
    "CYCLONEDDS_URI": f"file://{TB4_WS}/config/cyclonedds_loopback.xml",
}
# Variaveis da antiga configuracao FastDDS + Discovery Server.
STALE_ROS_ENV = (
    "ROS_DISCOVERY_SERVER",
    "ROS_SUPER_CLIENT",
    "ROS_AUTOMATIC_DISCOVERY_RANGE",
    "FASTRTPS_DEFAULT_PROFILES_FILE",
    "FASTDDS_BUILTIN_TRANSPORTS",
)

# Prefixo de shell para subprocessos; setup.bash define o mesmo ambiente.
JAZZY_ENV_CMD = (
    f"source {TB4_WS}/setup.bash && "
    "export DISPLAY=:0 && "
    "export LIBGL_ALWAYS_SOFTWARE=1 && "
    "export QT_X11_NO_MITSHM=1"
)


def apply_ros_env() -> None:
    os.environ.update(ROS_ENV)
    for name in STALE_ROS_ENV:
        os.environ.pop(name, None)
