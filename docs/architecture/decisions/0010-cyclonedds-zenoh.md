# 0010 — CycloneDDS on loopback with Zenoh bridges

**Status:** accepted. Replaces the FastDDS Discovery Server for the TurtleBot 4.

## Context

The TurtleBot 4 side used FastDDS with a Discovery Server over Wi-Fi. Topics
were often listed but carried no data, and Nav2 sometimes failed to find its
own services.

## Decision

ROS 2 runs on CycloneDDS restricted to loopback on the host PC and on the
Raspberry Pi. Zenoh bridges carry an explicit list of topics, services and
actions between them over one TCP connection.

## Consequences

- Wi-Fi no longer carries DDS discovery or per-topic connections.
- A new topic must be added to `future_lab_control_center/zenoh/pc_bridge.json5`.
- The bridge can keep stale action routes after the robot restarts, so a single
  request is delivered more than once and crashes `create3_republisher`.
  `backend/bridge_guard.py` checks for a single route before docking, undocking
  and missions.
- Scripts and guides that mention port `<TB4_DISCOVERY_PORT>` describe the
  previous setup.
