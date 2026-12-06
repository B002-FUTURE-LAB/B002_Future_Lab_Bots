import React, { useEffect, useState } from 'react';
import NetworkStatusHeader from '../components/NetworkStatusHeader';
import NotificationToast from '../components/NotificationToast';
import DrawerPickingPanel from '../components/DrawerPickingPanel';

// Cobot-only demo dashboard (drawer picking). The full Cobot + TurtleBot dashboard is on main.
export default function Dashboard() {
  const [health, setHealth] = useState(null);
  const [notification, setNotification] = useState(null);

  useEffect(() => {
    const refreshHealth = async () => {
      const host = window.location.hostname || 'localhost';
      try {
        const res = await fetch(`http://${host}:8000/api/v1/health/`);
        if (res.ok) setHealth(await res.json());
      } catch {
        setHealth(null);   // backend down: header shows OFFLINE, drawer control still works
      }
    };
    refreshHealth();
    const id = setInterval(refreshHealth, 5000);
    return () => clearInterval(id);
  }, []);

  return (
    <main className="min-h-screen p-4 md:p-8 max-w-7xl mx-auto space-y-6 relative">
      <NotificationToast notification={notification} onClose={() => setNotification(null)} />
      <NetworkStatusHeader healthData={health} />
      <DrawerPickingPanel
        cameraUrl={health?.devices?.jetson_nano?.camera_stream_url}
        cameraOnline={Boolean(health?.devices?.jetson_nano?.camera_stream_online)}
        onNotify={setNotification}
      />
    </main>
  );
}
