# Using the Web Control Center Dashboard

The **Future Lab Control Center Dashboard** (`http://localhost:<FRONTEND_PORT>`) lets anyone operate both the **MyCobot 280** robotic arm and the **TurtleBot 4** mobile robot from a web browser—without needing to memorize ROS 2 commands or open multiple terminals.

The panel has one screen per task, listed in the side menu. Hold the mouse over an information icon to read what a control does.

For internal React/Next.js architecture and instructions on modifying the source code, see [Frontend Dashboard: Internals & Developer Guide](../reference/frontend.md).

---

## 1. Opening the Dashboard

- **On the Lab Control PC**: Open Chrome or Firefox at `http://localhost:<FRONTEND_PORT>` after starting the lab (`./START_CONTROL_CENTER.sh` or `./future_lab_control_center/START_LAB.sh`).
- **From Another Computer (Lab Wi-Fi or Tailscale VPN)**: Open `http://<HOST_PC_IP>:<FRONTEND_PORT>` (for example, `http://<TURTLEBOT_IP>:<FRONTEND_PORT>` inside the lab or `http://<TAILSCALE_HOST_IP>:<FRONTEND_PORT>` over Tailscale). The dashboard automatically connects to the backend on port `:<BACKEND_PORT>` at that same address.

---

## 2. Home and side menu

![Dashboard home screen](../assets/dashboard_home.png)

The side menu groups the screens by robot. At the bottom it shows the live connections:

| Connection | What it covers |
| :--- | :--- |
| **Lab PC** | The panel server. |
| **Arm** | The Jetson Nano bridge. |
| **TurtleBot: navigation** | The Create 3 base. |
| **TurtleBot: perception** | The lidar and the OAK-D camera. The lidar is off while the robot is docked; this is normal. |

The language button switches between English and Portuguese.

**Stop mission** is at the top of the TurtleBot and delivery screens, and of every screen while a mission runs. It ends the mission and the TurtleBot stops where it is. It is disabled when no mission is running. In immediate danger use the physical button on the robot; see [Emergency stop](emergency-stop.md).

---

## 3. TurtleBot

### Drive

Arrow buttons, the robot camera, and the buttons to leave and return to the dock. The arrows are disabled while the robot is docked: leave the dock first. The center button stops a manual move; it does not cancel a mission.

!!! warning "Stay near the robot when it returns to the dock"
    During docking the Create 3 drives by infrared and ignores the lidar. Missions supervise this maneuver; the dock button on this screen does not, and only gives up after about 70 seconds.

### Navigation

![Navigation screen with the lab map and the four preparation steps](../assets/dashboard_tb_navigate.png)

Follow the four steps in order:

1. **Load the map** starts localization.
2. **Leave the dock** undocks the robot. The lidar takes about 10 seconds to start; if it does not, the panel asks again by itself.
3. **Show where the robot is** is normally filled in by the panel, which calculates the position from the dock. If the laser does not line up with the walls, click the map where the robot is and drag towards where it points.
4. **Start navigation** starts Nav2.

**Open RViz** opens the 3D lab on the PC monitor with the planned path (blue) and the laser readings (red). **Clear** makes navigation forget obstacles that are no longer there.

### Missions

Start the manager, choose a mission and send the robot. **Deliver blue can** and **Deliver red can** wait at pickup until you confirm that the can is on the robot. The robot returns to the dock by itself.

---

## 4. Robot arm

### Operate the arm

- **Automatic cycle** picks up the number of cans you choose, or repeats until you stop it. With the camera, the arm only moves when it sees a can above the minimum certainty.
- **Step by step** asks for your approval before each movement.
- **Retract arm** turns off the pump, cancels the TurtleBot mission and takes the arm home. A held can will drop.
- The camera draws a box in the color of the can with the certainty percentage. Only cans above **Minimum camera certainty** are shown and picked up.

### Teach positions

![Teach positions screen](../assets/dashboard_arm_teach.png)

Hold the arm, click **Release arm**, move it, click **Lock**, then **Record** the position. **Save** writes all positions to disk and lets you give the copy a name. **Open backups** restores an older copy. The screen is locked during an automatic cycle.

### Arm settings

Pause between cycles, arm speed, and restarting the arm. Restarting the panel server resets these values.

---

## 5. Full delivery

The arm finds and picks up a can, the TurtleBot delivers it. The start button is available only when both robots are ready; the list on the screen shows what is missing. After the camera confirms a can, the panel asks you to confirm before the arm moves.

A full delivery opens no simulation window. Use **View in 3D** or **Open RViz** to follow it on the PC monitor.

---

## 6. Diagnostics

![Diagnostics screen](../assets/dashboard_tb_diagnose.png)

Shows each part, what it does, its state and what to check if it fails. Choose **Computer**, **TurtleBot**, **Navigation** or **Robot arm**. Test tools and technical logs are at the bottom.

---

## 7. Messages that cover the screen

| Message | When it appears | What to do |
| :--- | :--- | :--- |
| **Arm paused** | The arm was frozen in the middle of a movement. | Continue, or abort and return the arm home. |
| **System locked** | A full stop was triggered. | Make sure the area is safe, then restart the system. |
| Notification in the corner | After an action or an error. | Read the result; it closes by itself. |
