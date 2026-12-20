import React, { useEffect, useRef } from 'react';
import { Loader2, Lock, RotateCw } from 'lucide-react';
import { Btn, Notice, State } from './ui';
import { DockFigure } from './figures';
import { useLanguage } from '../context/LanguageContext';

/* Conexão medida de cada robô: 'ok', 'restarting', 'failed' (não voltou a tempo) ou 'off'. */
const stateOf = (connected, restart) => {
  if (restart?.phase === 'sending' || restart?.phase === 'waiting') return 'restarting';
  if (connected) return 'ok';
  return restart?.phase === 'failed' ? 'failed' : 'off';
};

export const readConnections = ({ serverOk, health, cellStatus, tbStatus }) => {
  const net = { tb: tbStatus?.ping_ok === true, arm: health?.devices?.jetson_nano?.online === true };
  const make = (connected, restart, online, known) => ({
    state: !serverOk || !known ? 'off' : stateOf(connected, restart),
    reason: !known && serverOk ? 'connLoading' : !serverOk ? 'connServer' : !online ? 'connNetwork' : 'connNoData',
    restart
  });
  return {
    tb: make(tbStatus?.telemetry_ok === true, tbStatus?.restart, net.tb, tbStatus != null),
    // O Jetson responder na rede não basta: a ponte do braço precisa devolver dados.
    arm: make(net.arm && cellStatus?.hardware != null, cellStatus?.restart, net.arm, cellStatus != null && health != null)
  };
};

const TONES = { ok: 'ok', restarting: 'warn', failed: 'bad', off: 'bad' };
export function ConnState({ conn }) {
  const { t } = useLanguage();
  return <State tone={TONES[conn.state]}>{t(`conn_${conn.state}`)}</State>;
}

export function RestartProgress({ who, restart }) {
  const { t } = useLanguage();
  if (!restart?.elapsed_s && restart?.elapsed_s !== 0) return null;
  const pct = Math.min(96, (restart.elapsed_s / restart.expected_s) * 100);
  return (
    <div className="w-full">
      <p className="flex items-center gap-3 font-semibold">
        <Loader2 className="w-6 h-6 animate-spin flex-none" aria-hidden="true" />
        {t(restart.phase === 'sending' ? 'restartSending' : 'restartWaiting')}
        <span className="muted font-normal">{restart.elapsed_s} s</span>
      </p>
      <div className="bar mt-3" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
      <p className="muted small mt-2">{t(who === 'tb' ? 'restartHintTb' : 'restartHintArm')}</p>
    </div>
  );
}

/* Bloqueia uma parte da tela até o robô dela voltar. O conteúdo continua visível, sem aceitar cliques. */
export function Gate({ who, conn, onRestart, onDiagnose, children }) {
  const { t, tb } = useLanguage();
  if (conn.state === 'ok') return children;
  const name = t(who === 'tb' ? 'turtlebot4' : 'tabCellControl');
  return (
    <div className="space-y-6">
      <section className="panel gate" role="status">
        <span className="gate-mark" aria-hidden="true"><Lock className="w-8 h-8" /></span>
        <div className="flex-1 min-w-[240px]">
          <h2 className="panel-title">{conn.state === 'restarting' ? `${t('restartingWho')} ${name}` : `${name}: ${t('gateTitle')}`}</h2>
          {conn.state === 'restarting' ? (
            <div className="mt-3"><RestartProgress who={who} restart={conn.restart} /></div>
          ) : (
            <>
              <p className="muted mt-1">{conn.state === 'failed' ? (tb(conn.restart?.error) || t('restartFailed')) : t(conn.reason)}</p>
              {conn.reason !== 'connLoading' && (
                <div className="flex flex-wrap gap-3 mt-4">
                  <Btn kind="primary" icon={RotateCw} disabled={conn.reason === 'connServer' || conn.reason === 'connNetwork'} tip={conn.reason === 'connNetwork' ? t('restartNeedsNetwork') : null} onClick={onRestart}>{t(who === 'tb' ? 'restartTbBtn' : 'restartArmBtn')}</Btn>
                  <Btn onClick={onDiagnose}>{t('seeDiagnostics')}</Btn>
                </div>
              )}
            </>
          )}
        </div>
      </section>
      <div inert="" aria-hidden="true" className="gated">{children}</div>
    </div>
  );
}

export function Dialog({ title, onClose, wide = false, children }) {
  const ref = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement;
    ref.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') close.current();
      if (e.key !== 'Tab') return;
      const items = [...ref.current.querySelectorAll('button:not(:disabled), input:not(:disabled)')];
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      if (document.activeElement === edge || (e.shiftKey && document.activeElement === ref.current)) {
        e.preventDefault();
        (e.shiftKey ? items[items.length - 1] : items[0])?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} tabIndex={-1} className={`dialog outline-none ${wide ? 'dialog-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function RestartDialog({ who, docked, armBusy, onConfirm, onClose }) {
  const { t } = useLanguage();
  const turtle = who === 'tb';
  return (
    <Dialog title={t(turtle ? 'restartTbTitle' : 'restartArmTitle')} onClose={onClose}>
      {turtle ? (
        <>
          <p className="mt-2">{docked ? t('restartTbDocked') : t('restartTbAskDock')}</p>
          <div className="max-w-[380px] mx-auto my-5"><DockFigure docked charging={Boolean(docked)} label={t('dockedRec')} /></div>
          <p className="muted">{t('restartTbWhat')}</p>
        </>
      ) : (
        <>
          <p className="mt-2">{t('restartArmAsk')}</p>
          {armBusy && <Notice tone="warn" className="mt-4">{t('restartArmBusy')}</Notice>}
          <p className="muted mt-4">{t('restartArmWhat')}</p>
        </>
      )}
      <div className="flex flex-wrap gap-3 mt-6">
        <Btn kind="primary" icon={RotateCw} onClick={onConfirm}>{t(turtle ? (docked ? 'restartNow' : 'restartTbDockedBtn') : 'restartArmSafeBtn')}</Btn>
        <Btn onClick={onClose}>{t('cancelWord')}</Btn>
      </div>
    </Dialog>
  );
}
