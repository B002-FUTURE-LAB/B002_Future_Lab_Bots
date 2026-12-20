import React from 'react';

/* As latas do laboratório: blue can (quadrado azul) e red can (triângulo vermelho). */
export const CAN_COLOR = { blue: 'var(--can-blue)', red: 'var(--can-red)' };

// O nome do modelo junta cor e forma (tin_valid_red_triangle); a cor decide o destino.
export const canKind = (cls) => {
  const name = String(cls || '').toLowerCase();
  if (!name || name === 'none' || name.includes('invalid')) return null;
  if (/red|vermelh/.test(name)) return 'red';
  if (/blue|azul/.test(name)) return 'blue';
  if (name.includes('triangle')) return 'red';
  return name.includes('square') ? 'blue' : null;
};

/* Forma dentro de um SVG, centrada em (x, y). Sem tipo conhecido, um cilindro neutro. */
export function CanShape({ kind, x = 0, y = 0, size = 20 }) {
  const h = size / 2;
  if (kind === 'red') return <path d={`M${x} ${y - h}L${x + h * 1.1} ${y + h}H${x - h * 1.1}Z`} fill={CAN_COLOR.red} stroke={CAN_COLOR.red} strokeWidth={size * 0.1} strokeLinejoin="round" />;
  if (kind === 'blue') return <rect x={x - h} y={y - h} width={size} height={size} rx={size * 0.1} fill={CAN_COLOR.blue} />;
  return <rect x={x - h * 0.8} y={y - h} width={size * 0.8} height={size} rx={size * 0.2} fill="var(--figure-light)" />;
}

export function CanIcon({ kind, className = 'w-8 h-8' }) {
  return <svg viewBox="0 0 32 32" className={`flex-none ${className}`} aria-hidden="true"><CanShape kind={kind} x={16} y={16} size={24} /></svg>;
}

export const canLabel = (t, cls) => {
  const kind = canKind(cls);
  if (kind) return t(kind === 'red' ? 'redTin' : 'blueTin');
  return String(cls || '').includes('invalid') ? t('invalidTin') : t('objectDetected');
};
