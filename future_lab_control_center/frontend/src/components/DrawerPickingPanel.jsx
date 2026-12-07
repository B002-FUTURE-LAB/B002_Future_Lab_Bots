import React, { useEffect, useState } from 'react';
import { Archive, Hand, Home, Camera, Loader2, AlertTriangle, Activity, CheckCircle2, Circle, ListChecks } from 'lucide-react';

// Talks straight to drawer_state_machine (drawer_picking/web.py) on the lab host.
const apiBase = () =>
  `http://${typeof window !== 'undefined' ? window.location.hostname || 'localhost' : 'localhost'}:8765`;

// Same order as CYCLE in drawer_picking/state_machine.py.
const STEPS = [
  ['GO_HOME', 'Home'],
  ['GO_DRAWER', 'To container'],
  ['APPROACH', 'Reach in'],
  ['SUCTION_ON', 'Suction on'],
  ['RETRACT', 'Pull out'],
  ['BACK_TO_HOME', 'Back home'],
  ['GO_DROPOFF', 'To drop-off'],
  ['RELEASE', 'Release'],
  ['RETURN_HOME', 'Return home'],
];

const Card = ({ title, icon: Icon, children, className = '' }) => (
  <section className={`glass-card rounded-2xl p-6 flex flex-col gap-5 ${className}`}>
    <h2 className="text-sm font-bold uppercase tracking-widest text-slate-400 flex items-center gap-2">
      <Icon className="w-4 h-4" /> {title}
    </h2>
    {children}
  </section>
);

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

  if (offline) {
    return (
      <Card title="Drawer picking" icon={AlertTriangle} className="items-center text-center py-12">
        <AlertTriangle className="w-12 h-12 text-amber-400" />
        <div>
          <p className="text-xl font-bold">State machine offline</p>
          <p className="text-sm text-slate-400 mt-1">Start it on the lab host; this page connects by itself.</p>
        </div>
        <pre className="text-xs text-left bg-slate-900/80 p-4 rounded-xl text-slate-200 overflow-x-auto w-full max-w-2xl">
{`cd drawer_picking
./scripts/RUN_REAL.sh                              # terminal 1 (MoveIt + bridge + camera)
./scripts/RUN_STATE_MACHINE.sh real --speed 0.1   # terminal 2 (confirm with Enter)`}
        </pre>
      </Card>
    );
  }

  const drawers = status?.drawers || [];
  const state = status?.state || 'CONNECTING';
  const stateKey = state.split(' ')[0];
  const activeDrawer = state.match(/\(drawer (\w)\)/)?.[1];
  const stepIndex = STEPS.findIndex(([key]) => key === stateKey);
  const inCycle = Boolean(activeDrawer) && stepIndex >= 0;
  const isError = state.startsWith('ERROR') || state.startsWith('RECOVER');
  const busy = !status || status.busy || sending !== null;
  const log = status?.log?.slice(-10).reverse() || [];

  const stateColor = isError
    ? 'bg-red-500/15 text-red-300 border-red-500/40'
    : status?.busy
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';

  return (
    <div className="space-y-6">
      {/* Row 1: containers (2/3) + robot status (1/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card title="Containers" icon={Archive} className="lg:col-span-2">
          <div className="grid gap-5 flex-1" style={{ gridTemplateColumns: `repeat(${Math.max(drawers.length, 1)}, minmax(0, 1fr))` }}>
            {drawers.map(({ name, items_left }) => {
              const empty = items_left <= 0;
              const active = activeDrawer === name;
              return (
                <button
                  key={name}
                  disabled={busy || empty}
                  onClick={() => send(name, `Fetch from container ${name}`)}
                  className={`relative rounded-2xl border-2 p-6 flex flex-col items-center justify-center gap-4 min-h-[15rem] transition-all
                    ${active ? 'border-amber-400 bg-amber-500/10 ring-4 ring-amber-400/20 animate-pulse'
                      : empty ? 'border-slate-700 bg-slate-900/40'
                      : 'border-blue-500/40 bg-gradient-to-b from-blue-600/20 to-indigo-800/20 hover:border-blue-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-blue-500/20'}
                    disabled:cursor-not-allowed ${!active && (busy || empty) ? 'opacity-50' : ''}`}
                >
                  <span className="text-xs font-bold tracking-[0.3em] text-slate-400">CONTAINER</span>
                  <span className="text-7xl font-black leading-none">{name}</span>
                  <div className="flex gap-2">
                    {Array.from({ length: status.items_per_drawer }, (_, i) => (
                      <span key={i} className={`w-4 h-4 rounded-full ${i < items_left ? 'bg-emerald-400 shadow shadow-emerald-400/50' : 'bg-slate-700'}`} />
                    ))}
                  </div>
                  <span className={`text-xs font-bold px-3 py-1 rounded-full
                    ${active ? 'bg-amber-500/20 text-amber-300' : empty ? 'bg-red-500/15 text-red-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
                    {active ? 'Picking…' : empty ? 'Empty: refill and restart' : `${items_left} of ${status.items_per_drawer} items left`}
                  </span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card title="Robot status" icon={Activity}>
          <div className={`rounded-xl border px-4 py-5 text-center ${stateColor}`}>
            <div className="flex items-center justify-center gap-2 text-lg font-extrabold break-words">
              {status?.busy && <Loader2 className="w-5 h-5 animate-spin shrink-0" />}
              {state}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 text-center">
            {[
              ['Mode', (status?.mode || '-').toUpperCase()],
              ['Cycles', status?.cycles_done ?? 0],
              ['Holding', status?.holding ? 'Yes' : 'No'],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-slate-900/60 border border-slate-700/60 py-3">
                <div className="text-2xl font-black">{value}</div>
                <div className="text-[10px] uppercase tracking-widest text-slate-400">{label}</div>
              </div>
            ))}
          </div>
          <ol className="space-y-1.5 text-sm">
            {STEPS.map(([key, label], i) => {
              const done = inCycle && i < stepIndex;
              const current = inCycle && i === stepIndex;
              return (
                <li key={key} className={`flex items-center gap-2 ${current ? 'text-amber-300 font-bold' : done ? 'text-emerald-300' : 'text-slate-500'}`}>
                  {done ? <CheckCircle2 className="w-4 h-4" /> : current ? <Loader2 className="w-4 h-4 animate-spin" /> : <Circle className="w-4 h-4" />}
                  {label}
                </li>
              );
            })}
          </ol>
        </Card>
      </div>

      {/* Row 2: actions (1/3) + activity (2/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card title="Actions" icon={Hand}>
          <div className="grid gap-3">
            <button disabled={busy} onClick={() => send('h', 'Go home')}
              className="w-full py-4 rounded-xl font-bold flex items-center justify-center gap-2 bg-slate-700 hover:bg-slate-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
              <Home className="w-5 h-5" /> Home
            </button>
            <button disabled={busy || !status?.gesture_ready} onClick={() => send('g', 'Choose by gesture')}
              title={status?.gesture_ready ? '' : 'Teach the look pose first: ./scripts/TEACH.sh real look'}
              className="w-full py-4 rounded-xl font-bold flex items-center justify-center gap-2 bg-purple-700/80 hover:bg-purple-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
              <Hand className="w-5 h-5" /> Gesture ({drawers.map((d, i) => `${i + 1}=${d.name}`).join(', ')})
            </button>
            <button onClick={() => setShowCamera((v) => !v)}
              className="w-full py-4 rounded-xl font-bold flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 transition-colors">
              <Camera className="w-5 h-5" /> {showCamera ? 'Hide camera' : 'Show camera'}
            </button>
          </div>
        </Card>

        <Card title="Activity" icon={ListChecks} className="lg:col-span-2">
          <ul className="text-sm font-mono bg-slate-900/70 rounded-xl p-4 space-y-1.5 flex-1 min-h-[12rem] overflow-y-auto">
            {log.length ? log.map((s, i) => (
              <li key={i} className={`flex gap-3 ${i === 0 ? 'font-bold' : 'opacity-80'} ${s.startsWith('ERROR') ? 'text-red-300' : s.startsWith('RECOVER') ? 'text-amber-300' : 'text-slate-300'}`}>
                <span className="text-slate-600 w-5 text-right">{log.length - i}</span>{s}
              </li>
            )) : <li className="text-slate-500">No activity yet. Pick a container to start.</li>}
          </ul>
        </Card>
      </div>

      {showCamera && (
        <Card title="Cobot camera" icon={Camera}>
          {cameraUrl && cameraOnline
            ? <img src={cameraUrl} alt="Cobot camera" className="w-full max-w-3xl mx-auto rounded-xl border border-slate-700" />
            : <p className="text-sm text-amber-300">Camera stream offline ({cameraUrl || 'no URL'}).</p>}
        </Card>
      )}
    </div>
  );
}
