import React from 'react';
import { CanShape } from './cans';

/* Desenhos esquemáticos. Mostram a etapa atual, não a posição exata das juntas. */

const SHOULDER = { x: 160, y: 138 };
const LINK = 64;
const WRIST = {
  home: [172, 44],
  scan: [92, 84],
  pick_approach: [68, 96],
  pick: [68, 127],
  place_approach: [252, 96],
  place: [252, 121]
};

// Arredondado: servidor e navegador precisam gerar o mesmo texto.
const deg = (r) => Math.round((r * 18000) / Math.PI) / 100;
const wrap = (a) => Math.round((((a + 540) % 360) - 180) * 100) / 100;

// Cinemática inversa de dois elos, sempre com o cotovelo para cima.
function solve([wx, wy]) {
  const dx = wx - SHOULDER.x;
  const dy = wy - SHOULDER.y;
  const d = Math.min(Math.hypot(dx, dy), LINK * 2 - 1);
  const base = Math.atan2(dy, dx);
  const open = Math.acos(d / (2 * LINK));
  const first = [base + open, base - open].sort((a, b) => Math.sin(a) - Math.sin(b))[0];
  const second = Math.atan2(wy - SHOULDER.y - LINK * Math.sin(first), wx - SHOULDER.x - LINK * Math.cos(first));
  return { a: deg(first), b: wrap(deg(second - first)), c: wrap(90 - deg(second)) };
}

const turn = (x, angle) => ({ transform: `translate(${x}px, 0px) rotate(${angle}deg)`, transition: 'transform .9s ease-in-out' });

export function ArmFigure({ pose = 'home', can = null, dim = false, label }) {
  const name = WRIST[pose] ? pose : 'home';
  const { a, b, c } = solve(WRIST[name]);
  const holding = name.startsWith('place');
  return (
    <svg viewBox="10 4 300 196" role="img" aria-label={label} className="w-full h-auto" style={{ opacity: dim ? 0.45 : 1 }}>
      <line x1="14" y1="192" x2="306" y2="192" stroke="var(--line-strong)" strokeWidth="3" strokeLinecap="round" />
      {/* mesa de coleta */}
      <path d="M36 168h64M44 168v24M92 168v24" stroke="var(--muted)" strokeWidth="5" strokeLinecap="round" fill="none" />
      {!holding && <CanShape kind={can} x={68} y={155} size={20} />}
      {/* TurtleBot esperando a lata */}
      <rect x="218" y="166" width="68" height="18" rx="8" fill="var(--figure)" />
      <path d="M232 166v-6M272 166v-6M226 160h52" stroke="var(--figure)" strokeWidth="5" strokeLinecap="round" />
      <circle cx="232" cy="186" r="6" fill="var(--muted)" /><circle cx="272" cy="186" r="6" fill="var(--muted)" />
      {/* campo da câmera */}
      <path d="M92 108L48 166h60z" fill="var(--accent)" style={{ opacity: name === 'scan' ? 0.28 : 0, transition: 'opacity .5s .5s' }} />
      {/* braço */}
      <path d="M140 192v-28q0-8 8-8h24q8 0 8 8v28z" fill="var(--figure)" />
      <g style={{ transform: `translate(${SHOULDER.x}px, ${SHOULDER.y}px)` }}>
        <line x1="0" y1="0" x2="0" y2="22" stroke="var(--figure)" strokeWidth="18" />
        <g style={turn(0, a)}>
          <line x1="0" y1="0" x2={LINK} y2="0" stroke="var(--figure-light)" strokeWidth="17" strokeLinecap="round" />
          <g style={turn(LINK, b)}>
            <line x1="0" y1="0" x2={LINK} y2="0" stroke="var(--figure-light)" strokeWidth="13" strokeLinecap="round" />
            <circle r="7" fill="var(--panel)" />
            <g style={turn(LINK, c)}>
              <line x1="0" y1="0" x2="13" y2="0" stroke="var(--figure)" strokeWidth="8" strokeLinecap="round" />
              <line x1="16" y1="-8" x2="16" y2="8" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round" />
              {/* girada de volta: a forma fica em pé, como a lata na mesa */}
              {holding && <g transform="translate(29 0) rotate(-90)"><CanShape kind={can} size={20} /></g>}
            </g>
          </g>
        </g>
        <circle r="8" fill="var(--panel)" />
      </g>
    </svg>
  );
}

/* Robô visto de cima, encaixado na base ou livre. */
export function DockFigure({ docked, charging, label }) {
  const known = docked === true || docked === false;
  return (
    <svg viewBox="0 0 360 150" role="img" aria-label={label} className="w-full h-auto">
      <line x1="30" y1="75" x2="262" y2="75" stroke="var(--line-strong)" strokeWidth="3" strokeDasharray="3 11" strokeLinecap="round" />
      <path d="M300 34h30q8 0 8 8v66q0 8-8 8h-30l-16-16V50z" fill="var(--figure)" />
      <path d="M320 58l-10 19h12l-6 17" stroke={charging ? 'var(--ok)' : 'var(--muted)'} strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <g style={{ transform: `translate(${docked === false ? 92 : 238}px, 75px) rotate(${docked === false ? 180 : 0}deg)`, transition: 'transform 1.4s ease-in-out', opacity: known ? 1 : 0.35 }}>
        <rect x="-26" y="-56" width="36" height="112" rx="10" fill="var(--muted)" />
        <circle r="51" fill="var(--figure-light)" />
        <circle r="40" fill="var(--panel)" opacity=".28" />
        <circle cx="-9" r="17" fill="var(--panel)" /><circle cx="-9" r="7" fill="var(--accent)" />
        <rect x="26" y="-15" width="13" height="30" rx="5" fill="var(--panel)" />
        <path d="M44 -8l10 8-10 8z" fill="var(--accent)" />
      </g>
    </svg>
  );
}

export function Battery({ pct, charging }) {
  const level = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  const color = pct == null ? 'var(--line-strong)' : level <= 15 ? 'var(--bad)' : level <= 35 ? 'var(--warn)' : 'var(--ok)';
  return (
    <svg viewBox="0 0 64 34" className="w-16 h-auto flex-none" aria-hidden="true">
      <rect x="2" y="2" width="54" height="30" rx="7" fill="none" stroke="var(--line-strong)" strokeWidth="3" />
      <rect x="58" y="11" width="5" height="12" rx="2" fill="var(--line-strong)" />
      <rect x="7" y="7" width={(44 * level) / 100} height="20" rx="3" fill={color} />
      {charging && <path d="M32 6l-8 12h8l-4 10 11-13h-8z" fill="var(--ink)" stroke="var(--panel)" strokeWidth="1.5" />}
    </svg>
  );
}
