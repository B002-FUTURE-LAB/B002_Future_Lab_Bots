import React, { useEffect, useState } from 'react';
import { Archive, Hand, Home, Camera, Loader2, AlertTriangle } from 'lucide-react';

// Talks straight to drawer_state_machine (drawer_picking/web.py) on the lab host.
const apiBase = () =>
  `http://${typeof window !== 'undefined' ? window.location.hostname || 'localhost' : 'localhost'}:8765`;

export default function DrawerPickingPanel({ cameraUrl, cameraOnline, onNotify }) {
  const [status, setStatus] = useState(null);
  const [offline, setOffline] = useState(false);
  const [sending, setSending] = useState(null);
  const [showCamera, setShowCamera] = useState(false);

  const refresh = async () => {
    try {
      const res = await fetch(`${apiBase()}/status`);
      setStatus(await res.json());
      setOffline(false);
    } catch {
      setOffline(true);
    }
  };

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 1000);
    return () => clearInterval(id);
  }, []);

  const send = async (cmd, label) => {
    setSending(cmd);
    try {
      const res = await fetch(`${apiBase()}/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cmd }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) onNotify({ type: 'success', title: `✅ ${label}`, message: 'Command sent to the cobot.' });
      else onNotify({ type: 'warning', title: `⚠️ ${label}`, message: data.detail || `HTTP ${res.status}` });
    } catch {
      onNotify({ type: 'error', title: '❌ State machine not reachable', message: `No answer from ${apiBase()}.` });
    } finally {
      setSending(null);
      refresh();
    }
  };

  const busy = offline || !status || status.busy || sending !== null;
  const lastLog = status?.log?.slice(-8).reverse() || [];

  if (offline) {
    return (
      <section className="glass-card p-6 rounded-xl space-y-3">
        <h2 className="text-lg font-bold flex items-center gap-2"><AlertTriangle className="w-5 h-5 text-amber-400" /> Drawer picking: state machine offline</h2>
        <p className="text-sm text-slate-300">Start it on the lab host, then this page connects by itself:</p>
        <pre className="text-xs bg-slate-900/80 p-3 rounded-lg text-slate-200 overflow-x-auto">
{`cd drawer_picking
./scripts/RUN_REAL.sh                              # terminal 1 (MoveIt + bridge + camera)
./scripts/RUN_STATE_MACHINE.sh real --speed 0.1   # terminal 2 (confirm with Enter)`}
        </pre>
      </section>
    );
  }

  return (
    <section className="glass-card p-6 rounded-xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold flex items-center gap-2"><Archive className="w-5 h-5 text-blue-400" /> Drawer picking</h2>
        <div className="flex items-center gap-2 text-sm">
          <span className="px-2 py-0.5 rounded-full bg-slate-700 text-slate-300 font-bold uppercase">{status?.mode || '...'}</span>
          <span className={`px-3 py-1 rounded-full font-bold flex items-center gap-2 ${status?.busy ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'}`}>
            {status?.busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {status?.state || 'CONNECTING'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {(status?.drawers || []).map(({ name, items_left }) => {
          const empty = items_left <= 0;
          return (
            <button
              key={name}
              disabled={busy || empty}
              onClick={() => send(name, `Fetch from container ${name}`)}
              className="p-6 rounded-xl border text-left transition-all btn-hover disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none bg-gradient-to-br from-blue-600/30 to-indigo-700/30 border-blue-400/40 hover:border-blue-300"
            >
              <div className="text-xs text-slate-300 font-semibold">CONTAINER</div>
              <div className="text-5xl font-extrabold my-1">{name}</div>
              <div className={`text-sm font-bold ${empty ? 'text-red-300' : 'text-emerald-300'}`}>
                {empty ? 'Empty: refill and restart' : `${items_left} of ${status.items_per_drawer} items left`}
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-3">
        <button disabled={busy} onClick={() => send('h', 'Go home')}
          className="px-5 py-3 rounded-xl font-bold flex items-center gap-2 bg-slate-700 hover:bg-slate-600 disabled:opacity-40 disabled:cursor-not-allowed">
          <Home className="w-5 h-5" /> Home
        </button>
        <button disabled={busy || !status?.gesture_ready} onClick={() => send('g', 'Choose by gesture')}
          title={status?.gesture_ready ? '' : 'Teach the look pose first: ./scripts/TEACH.sh real look'}
          className="px-5 py-3 rounded-xl font-bold flex items-center gap-2 bg-purple-700/70 hover:bg-purple-600 disabled:opacity-40 disabled:cursor-not-allowed">
          <Hand className="w-5 h-5" /> Gesture ({(status?.drawers || []).map((d, i) => `${i + 1}=${d.name}`).join(', ')})
        </button>
        <button onClick={() => setShowCamera((v) => !v)}
          className="px-5 py-3 rounded-xl font-bold flex items-center gap-2 bg-slate-800 hover:bg-slate-700 border border-slate-600">
          <Camera className="w-5 h-5" /> {showCamera ? 'Hide camera' : 'Show camera'}
        </button>
        <span className="self-center text-sm text-slate-400">Cycles done: {status?.cycles_done ?? 0}{status?.holding ? ' · holding an item' : ''}</span>
      </div>

      {showCamera && (
        cameraUrl && cameraOnline
          ? <img src={cameraUrl} alt="Cobot camera" className="w-full max-w-xl rounded-lg border border-slate-700" />
          : <p className="text-sm text-amber-300">Camera stream offline ({cameraUrl || 'no URL'}).</p>
      )}

      <div>
        <h3 className="text-sm font-bold text-slate-400 mb-2">Recent states (newest first)</h3>
        <ul className="text-xs font-mono bg-slate-900/80 rounded-lg p-3 space-y-1 max-h-56 overflow-y-auto">
          {lastLog.length ? lastLog.map((s, i) => (
            <li key={i} className={s.startsWith('ERROR') ? 'text-red-300' : s.startsWith('RECOVER') ? 'text-amber-300' : 'text-slate-300'}>{s}</li>
          )) : <li className="text-slate-500">No activity yet.</li>}
        </ul>
      </div>
    </section>
  );
}
