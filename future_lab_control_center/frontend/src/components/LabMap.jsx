import React, { useRef } from 'react';
import labMap from '../assets/lab-map.png';
import { CanShape } from './cans';

/* Mapa do laboratório. A imagem vem de turtlebot4_jazzy/maps/B002_map.pgm, cortada nas
   200 primeiras linhas; os valores abaixo são os do B002_map.yaml. */
const RES = 0.05;
const ORIGIN = { x: -5.609, y: -3.157 };
const FULL_HEIGHT = 219;
const W = 131;
const H = 200;

const toMap = (x, y) => [(x - ORIGIN.x) / RES, FULL_HEIGHT - (y - ORIGIN.y) / RES];
const toWorld = (px, py) => [ORIGIN.x + px * RES, ORIGIN.y + (FULL_HEIGHT - py) * RES];

// Lado em que cada nome cabe sem cobrir os vizinhos.
const PLACES = {
  dock_station: ['placeDock', 0, 10, 'middle'],
  pickup_point: ['placePickup', -4, -4.5, 'end'],
  delivery_blue: ['placeBlue', 5.5, 2, 'start'],
  delivery_red: ['placeRed', 5.5, 2, 'start'],
  failure_zone: ['placeDiscard', 5.5, 2, 'start'],
  failure_pickup: ['placeDefect', -5, 1, 'end'],
  inventory_point: ['placeStock', 0, 9, 'middle'],
  supply_point: ['placeSupply', -5, 2, 'end']
};
const COLORS = { dock_station: 'var(--ok)' };
const CANS = { delivery_blue: 'blue', delivery_red: 'red' };

function Robot({ x, y, yaw = 0, draft }) {
  const [px, py] = toMap(x, y);
  return (
    <g transform={`translate(${px} ${py}) rotate(${(-yaw * 180) / Math.PI})`}>
      {draft && <line x1="0" y1="0" x2="17" y2="0" stroke="var(--warn)" strokeWidth="1.4" strokeDasharray="2 1.5" />}
      <circle r="4.6" fill={draft ? 'var(--warn)' : 'var(--ink)'} stroke="var(--panel)" strokeWidth="1" />
      <path d="M-1.6 -2.4L3 0l-4.6 2.4z" fill="var(--panel)" />
      {draft && <path d="M17 -2.6L22 0l-5 2.6z" fill="var(--warn)" />}
    </g>
  );
}

export default function LabMap({ poses, t, robot, draft, route, onDraft, showNames = true, className = '' }) {
  const ref = useRef(null);
  const drag = useRef(null);

  const locate = (e) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ref.current.getScreenCTM().inverse());
    return toWorld(Math.max(0, Math.min(W, p.x)), Math.max(0, Math.min(H, p.y)));
  };
  const round = (v) => Math.round(v * 100) / 100;
  const down = (e) => {
    const [x, y] = locate(e);
    drag.current = { x, y, yaw: draft?.yaw ?? 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    onDraft({ x: round(x), y: round(y), yaw: round(drag.current.yaw) });
  };
  const move = (e) => {
    if (!drag.current) return;
    const [x, y] = locate(e);
    const d = drag.current;
    if (Math.hypot(x - d.x, y - d.y) > 0.15) onDraft({ x: round(d.x), y: round(d.y), yaw: round(Math.atan2(y - d.y, x - d.x)) });
  };
  const up = () => { drag.current = null; };

  const stops = (route || []).filter((id) => poses?.[id]);
  const line = stops.map((id) => toMap(poses[id][0], poses[id][1]).join(',')).join(' ');

  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={t('mapTitle')}
      className={`lab-map ${onDraft ? 'placing' : ''} ${className}`}
      {...(onDraft ? { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up } : {})}
    >
      <image href={labMap.src} width={W} height={H} />
      {stops.length > 1 && <polyline key={line} points={line} className="route" />}
      {Object.entries(PLACES).map(([id, [label, dx, dy, anchor]]) => {
        const p = poses?.[id];
        if (!Array.isArray(p)) return null;
        const [px, py] = toMap(p[0], p[1]);
        const on = !route || stops.includes(id);
        const order = route ? stops.indexOf(id) : -1;
        return (
          <g key={id} opacity={on ? 1 : 0.35}>
            <title>{t(label)}</title>
            {CANS[id]
              ? <CanShape kind={CANS[id]} x={px} y={py} size={order > 0 ? 9.5 : 6} />
              : <circle cx={px} cy={py} r={order > 0 ? 4.4 : 2.8} fill={COLORS[id] || 'var(--warn)'} stroke="var(--panel)" strokeWidth=".8" />}
            {order > 0 && <text x={px} y={py + (CANS[id] === 'red' ? 3.6 : 2)} textAnchor="middle" className="map-order">{order}</text>}
            {showNames && on && <text x={px + dx * (order > 0 ? 1.25 : 1)} y={py + dy} textAnchor={anchor} className="map-name">{t(label)}</text>}
          </g>
        );
      })}
      {robot && <Robot {...robot} />}
      {draft && <Robot {...draft} draft />}
    </svg>
  );
}
