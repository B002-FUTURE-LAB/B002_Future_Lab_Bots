# Frontend Dashboard: Internal Architecture & Source Code Developer Guide

The **Control Center Web Dashboard** (`future_lab_control_center/frontend/`) is a **Next.js 14** (Pages Router, React 18, Tailwind CSS 3) web application served on port `<FRONTEND_PORT>`. It acts as the unified graphical layer over the FastAPI + ROS 2 backend (`:<BACKEND_PORT>`).

For an operator walkthrough of every screen, button, and modal, see [Using the Web Control Center Dashboard](../guides/using-the-dashboard.md).

---

## 1. Directory Structure

```text
future_lab_control_center/frontend/
├── Dockerfile                       # node:18-slim image running `npm run dev` on :<FRONTEND_PORT>
├── package.json                     # Next.js 14, React 18, lucide-react, Tailwind CSS 3
└── src/
    ├── pages/
    │   ├── _app.js                  # Wraps the app in <LanguageProvider> + globals.css
    │   └── index.js                 # Central state hub, polling loops & all API handlers
    ├── components/
    │   ├── NetworkStatusHeader.jsx  # Side menu footer: connections + EN/PT toggle
    │   ├── CellControlPanel.jsx     # Arm work: automatic cycle (count, camera) and step by step
    │   ├── CameraVisionPanel.jsx    # Wrist camera, can bounding box, live confidence, pump
    │   ├── TeachModePanel.jsx       # Servo release/lock, 6-pose table, playback, backup/restore
    │   ├── TurtleBotDashboardTab.jsx# Drive, Navigation and Missions screens
    │   ├── DeliveryPanel.jsx        # Full delivery, available only with both robots active
    │   ├── DiagnosticsPanel.jsx     # What each part does, its state and what to check
    │   ├── HomePanel.jsx            # Start screen: map, robot state and shortcuts
    │   ├── LabMap.jsx               # Lab map with waypoints and robot position
    │   ├── LogsPanel.jsx            # Technical logs of both robots
    │   ├── TurtleCamera.jsx         # OAK-D video
    │   ├── ui.jsx                   # Shared pieces: Btn, Panel, Tip, Info, Notice, Stream
    │   ├── cans.jsx, figures.jsx    # Can icons and robot drawings
    │   ├── PoseBackupsModal.jsx     # Named and dated copies of the arm positions
    │   ├── connection.jsx           # Restart dialogs and locking while a robot is offline
    │   ├── PanicOverlayModal.jsx    # Full-screen blocking modal when panic_locked === true
    │   ├── InterruptOverlayModal.jsx# Pause decision modal (abort: true vs. abort: false)
    │   └── NotificationToast.jsx    # Auto-dismissing (15 s) status/error toast banner
    ├── context/
    │   └── LanguageContext.js       # Bilingual React Context (`lang`, `toggleLanguage`, `t`, `tb`)
    ├── styles/
    │   └── globals.css              # Dark theme as CSS variables
    └── utils/
        ├── api.js                   # `getJson` and `send` helpers
        ├── diagnostics.js           # State and advice for each part
        └── translations.js          # `translations.{pt,en}` + `BACKEND_EXACT_EN` / `translateBackendText`
```

---

## 2. How the Dashboard Works Internally

### 2.1 Dynamic API Resolution (`getApiBase()`)

In `future_lab_control_center/frontend/src/pages/index.js` (and directly in `TurtleBotDashboardTab.jsx`), the backend URL is computed dynamically from the browser's hostname:

```javascript
const getApiBase = () => {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname || 'localhost';
    return `http://${host}:<BACKEND_PORT>/api/v1`;
  }
  return 'http://localhost:<BACKEND_PORT>/api/v1';
};
```

Because it avoids hardcoding `localhost`, accessing the dashboard over Lab Wi-Fi (`<TURTLEBOT_IP>:<FRONTEND_PORT>`) or Tailscale VPN (`<TAILSCALE_HOST_IP>:<FRONTEND_PORT>`) automatically targets the backend on `:<BACKEND_PORT>` at that same IP address.

### 2.2 Dual-Frequency Polling Architecture

Instead of fragile browser WebSockets that drop on Wi-Fi roaming, the dashboard uses two resilient HTTP polling intervals initialized in `useEffect` inside `src/pages/index.js`:

| Loop | Interval | Endpoints Polled | State Updated |
| :--- | :---: | :--- | :--- |
| **`refreshFastStatus()`** (`index.js`) | `2000 ms` | `/health/`, `/cell/status`, `/cobot/poses`, `/turtlebot/status` | `health`, `cellStatus`, `poses`, `tbStatus` (and resets optimistic flags) |
| **`refreshSlowStatus()`** (`index.js`) | `10000 ms` | `/turtlebot/nav_readiness`, `/turtlebot/processes` | `tbNavReadiness`, `tbProcesses` |
| **`refreshPoses()`** (`index.js`) | `2000 ms` | `/turtlebot/amcl_status`, `/turtlebot/nav_poses` | `amclStatus`, `navPoses` |

Every operator action handler in `index.js` calls `refreshStatus()` immediately after the `POST` completes so the UI reflects backend state changes without waiting up to 2 seconds for the next tick.

### 2.3 Safe API Error Wrapper & Optimistic UI

- **`safeApiCall(url, options, warningTitle)`**: Wraps `fetch()` in a `try/catch`, parses JSON safely (`.catch(() => ({}))`), translates backend error details via `tb(data.detail || data.message)`, and triggers a `NotificationToast` on HTTP errors or network failures without throwing unhandled React exceptions.
- **Optimistic State (`optimisticPump`, `optimisticYoloTest`)**: Buttons like **Pump ON/OFF** and **Test YOLO** update visually in `0 ms` on click and automatically sync back to authoritative `cellStatus` on the next `refreshFastStatus()` response.

### 2.4 Screens and safety interlocks

- **One screen per task**: `MENU` in `index.js` lists the screens. The current one (`view`) is kept in the URL hash, so reloading the page does not lose it.
- **Stop mission**: `index.js` shows it on the TurtleBot and delivery screens, and everywhere while a mission runs. It calls `POST /turtlebot/stop` and is enabled when a mission is running or its state is unknown.
- **Driving** is disabled unless the robot is confirmed off the dock.
- **Teach positions** is locked while `cellState.auto_running` is `true`.
- **Full delivery** starts only when both robots are online, navigation is ready and exactly one Mission Manager runs.
- **Blocking overlays**: `PanicOverlayModal` (`panic_locked === true`) and `InterruptOverlayModal` (paused arm) render above the entire page.

### 2.5 Bilingual Internationalization (`LanguageContext.js` + `translations.js`)

The `LanguageProvider` in `_app.js` manages `lang` (`'en'` default, persisted in `localStorage.getItem('future_lab_lang')`):

- **`t(key)`**: Looks up `translations[lang][key]` with automatic fallback to `translations.pt[key]`.
- **`tb(backendText)`**: Calls `translateBackendText(text, lang)` in `src/utils/translations.js` to translate exact FastAPI Portuguese strings (`BACKEND_EXACT_EN` lookup + phrase `.replace(...)` rules) into English whenever `lang === 'en'`.

---

## 3. Component Props & API Mapping Summary

| Component | Key Props / State | Backend Endpoints Used |
| :--- | :--- | :--- |
| **`NetworkStatusHeader`** | `healthData` | `GET /api/v1/health/` |
| **`CellControlPanel`** | `cellState`, `tbNavReadiness`, `tbProcesses`, `tbStatus` | `POST /cell/mode`, `/cell/auto/{start,stop}`, `/cell/integrated_real/{start,stop,confirm_detection}`, `/cell/manual/{start_scan,authorize_pick,authorize_place}`, `/cell/interrupt`, `/cell/interrupt/confirm`, `/cell/stop`, `/cell/panic`, `/cell/test_handshake` |
| **`CameraVisionPanel`** | `streamUrl`, `cameraOnline`, `lastYolo`, `pumpActive`, `yoloTestActive` | `GET <nano>:<CAMERA_STREAM_PORT>/stream.mjpg`, `POST /cobot/pump`, `/cobot/yolo_test`, `/health/restart_camera`, `/health/stop_camera` |
| **`TeachModePanel`** | `cellState`, `posesData` | `GET /cobot/poses`, `POST /cobot/teach/{release,lock,record/<name>,save,playback,restore}`, `DELETE /cobot/teach/clear`, `POST /cobot/move/<name>`, `POST /health/launch_rviz` |
| **`TurtleBotDashboardTab`** | `tbStatus`, `tbDiag`, `tbNavReadiness`, `tbProcesses` | `GET /turtlebot/{diagnose,amcl_status,nav_poses,logs,camera_feed,system/inventory}`, `POST /turtlebot/{dock,undock,teleop,set_initial_pose,save_dock_pose,clear_costmaps,launch_*,stop_*,trigger_*,mission_test/*}` |

---

## 4. How to Run, Modify & Extend the Dashboard Source Code

### 4.1 Running in Hot-Reload Development Mode

You can run the Next.js dev server directly on the Host Control PC for instant hot-reload while editing `.jsx` files (make sure the FastAPI backend is running on `:<BACKEND_PORT>` and stop any conflicting containerized `:<FRONTEND_PORT>` instance first):

```bash
cd ~/B002_Future_Lab_Bots/future_lab_control_center/frontend
npm install
npm run dev
```

To test production compilation and linting before committing:

```bash
npm run lint
npm run build
```

If running via Docker Compose (`future_lab_frontend`), `./frontend/src:/app/src` is bind-mounted in `docker-compose.yml`, so edits in `src/` hot-reload automatically inside the container. Only changes to `package.json` require rebuilding the image:

```bash
cd ~/B002_Future_Lab_Bots/future_lab_control_center
docker compose up -d --build frontend
```

### 4.2 Recipe: Adding a New Control Button End-to-End

Follow these 6 steps whenever you add a new robot action to the dashboard:

1. **Expose the backend route** in `future_lab_control_center/backend/api/<module>_routes.py` and document it in [REST API](rest-api.md) (checked by `check_route_coverage.py`).
2. **Add an async handler in `src/pages/index.js`** using `getApiBase()`, `safeApiCall()`, and `refreshStatus()`:

   ```javascript
   const handleMyNewAction = async (param) => {
     const apiBase = getApiBase();
     const { ok, data } = await safeApiCall(
       `${apiBase}/cell/my_new_action`,
       {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ param })
       },
       t('myNewActionTitle')
     );
     if (ok) {
       setNotification({
         type: 'success',
         title: t('myNewActionSuccessTitle'),
         message: tb(data.message)
       });
     }
     refreshStatus();
   };
   ```

3. **Pass the handler prop** from `index.js` into the target component (`CellControlPanel`, `TeachModePanel`, `CameraVisionPanel`, or `TurtleBotDashboardTab`).
4. **Render the button with `Btn` from `ui.jsx`**, honoring safety lock conditions (`disabled={isCycleRunning}` or `isAutoRunning`) and `lucide-react` icons.
5. **Add bilingual keys in `src/utils/translations.js`**:
   - Add the new keys under both `translations.pt` and `translations.en`.
   - If the FastAPI backend returns a Portuguese `message` or `detail` string, add an exact translation entry in `BACKEND_EXACT_EN` at the bottom of `translations.js` so `tb(data.message)` translates it automatically in English mode.
6. **Verify locally** with `npm run build` and check browser DevTools Console for runtime or missing-key warnings.

### 4.3 Common Pitfalls When Editing Frontend Code

- **Showing a live video with a plain `<img>`**: use `Stream` from `ui.jsx`. Firefox keeps downloading an MJPEG image after it leaves the page and allows only 6 connections per server, so after a few screen changes the video stops opening. `Stream` releases the connection.
- **Hardcoding `localhost` in `fetch()`**: Always call `getApiBase()` (`window.location.hostname:<BACKEND_PORT>`) so remote operators on LAN or Tailscale can trigger actions.
- **Unwrapping raw `data.detail` without `tb()`**: Always wrap backend messages in `tb(...)` so English-mode users do not see raw Portuguese exceptions.
- **Leaving a modal unguarded**: Global overlays (`PanicOverlayModal`, `InterruptOverlayModal`) must always take priority over normal tabs; render them outside `<main>` in `src/pages/index.js`.
- **Adding large dependencies without checking `Dockerfile`**: If you add a new npm package, update `package.json` and rebuild the frontend Docker image if using Compose.
