import React from 'react';
import { Check, Lock, Play, Truck, X } from 'lucide-react';
import { Btn, Moves, Notice, Panel, State } from './ui';
import { ArmFigure, DockFigure } from './figures';
import { CAN_COLOR, CanIcon, canKind, canLabel } from './cans';
import { ConnState, RestartProgress } from './connection';
import LabMap from './LabMap';
import TurtleCamera from './TurtleCamera';
import { armCan, armPose, cellStatusLabel, isCellCycleRunning } from './CellControlPanel';
import { useLanguage } from '../context/LanguageContext';

// Etapas mostradas ao operador e as fases do servidor que pertencem a cada uma.
const STAGES = [
  ['dsPrepare', ['preflight_passed', 'starting_yolo', 'moving_scan', 'waiting_clear_view']],
  ['dsFind', ['waiting_real_yolo', 'waiting_detection_confirmation', 'real_yolo_confirmed', 'yolo_detected', 'starting_turtlebot']],
  ['dsPick', ['cobot_picking', 'cobot_placing']],
  ['dsLoad', ['waiting_turtlebot_pickup', 'releasing_item', 'cobot_returning_home']],
  ['dsDeliver', ['waiting_delivery_and_dock']]
];

const CAN_NAMES = { blue: 'blueTin', red: 'redTin' };

/* Qual lata está sendo entregue: uma pista por destino, e só a da lata vista fica acesa. */
function CanLanes({ kind, stage, active, finished, confirmed }) {
  const { t } = useLanguage();
  // O caminhão anda da coleta ao destino conforme a etapa.
  const at = finished ? 100 : stage >= 4 ? 60 : stage === 3 ? 12 : 0;
  return (
    <Panel
      title={kind ? `${t(confirmed ? 'delivering' : 'candidateSeen')} ${t(CAN_NAMES[kind])}` : t('whichCan')}
      aside={<State tone={finished ? 'ok' : kind ? 'warn' : 'off'}>{t(finished ? 'laneDone' : kind ? 'laneSeen' : active ? 'laneWaiting' : 'laneIdle')}</State>}
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {['blue', 'red'].map((id) => {
          const on = kind === id;
          return (
            <div key={id} className={`lane ${on ? 'lane-on' : ''}`} style={{ '--lane': CAN_COLOR[id], opacity: kind && !on ? 0.35 : 1 }} aria-current={on ? 'true' : undefined}>
              <p className="flex items-center gap-4"><CanIcon kind={id} className="w-14 h-14" /><span className="big">{t(CAN_NAMES[id])}</span></p>
              <div className="lane-road" aria-hidden="true">
                <span className="lane-fill" style={{ width: on ? `${at}%` : 0 }} />
                {on && <span className="lane-truck" style={{ left: `${at}%` }}><Truck className="w-6 h-6" /></span>}
              </div>
              <p className="flex justify-between gap-3 muted"><span>{t('placePickup')}</span><span>{t('laneTarget')}</span></p>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

/* Entrega completa: os dois robôs trabalhando juntos. */
export default function DeliveryPanel({
  go, conns, cellState, cameraOnline, readiness, processes, robot, navPoses, mapRobot, camera, turtleStreaming,
  onStart, onConfirm, onRestart, onStartTurtleCamera
}) {
  const { t, tb } = useLanguage();
  const real = cellState?.integrated_real || {};
  const handshake = cellState?.handshake || {};
  const active = real.active === true || handshake.active === true;
  const bothOn = conns.tb.state === 'ok' && conns.arm.state === 'ok';

  const manager = processes?.mission_manager;
  const managerReady = manager?.running === true && manager?.instances === 1 && manager?.visible_on_ros_graph === true;
  const needs = [
    [t('needCameraOn'), cameraOnline, 'arm-operate'],
    [t('needNav'), readiness?.mission_ready === true, 'tb-navigate'],
    [t('managerOn'), managerReady, 'tb-missions'],
    [t('needArmFree'), !isCellCycleRunning(cellState) && cellState?.auto_running !== true, 'arm-operate']
  ];
  const ready = bothOn && needs.every(([, ok]) => ok);

  const phase = handshake.active ? handshake.phase : real.phase;
  const finished = !active && real.phase === 'completed';
  const stage = finished ? STAGES.length : STAGES.findIndex(([, phases]) => phases.includes(phase));
  const candidate = real.phase === 'waiting_detection_confirmation' ? real.candidate : null;
  const kind = canKind((real.detection || real.candidate)?.class);
  const route = kind ? ['dock_station', 'pickup_point', `delivery_${kind}`, 'dock_station'] : ['dock_station', 'pickup_point'];
  const error = !active && (real.error || handshake.error);
  const phaseLabel = (() => {
    const key = `${handshake.active ? 'hs' : 'ir'}_${phase}`;
    return t(key) === key ? phase : t(key);
  })();

  if (!bothOn && !active) {
    return (
      <div className="space-y-6">
        <section className="panel gate" role="status">
          <span className="gate-mark" aria-hidden="true"><Lock className="w-8 h-8" /></span>
          <div className="flex-1 min-w-[240px]">
            <h2 className="panel-title">{t('deliveryLocked')}</h2>
            <p className="muted mt-1">{t('deliveryLockedText')}</p>
          </div>
        </section>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {[['tb', 'turtlebot4'], ['arm', 'tabCellControl']].map(([who, label]) => {
            const conn = conns[who];
            return (
              <Panel key={who} title={t(label)} aside={<ConnState conn={conn} />}>
                <div className="max-w-[330px] mx-auto mb-5">
                  {who === 'tb'
                    ? <DockFigure docked={robot.docked} charging={robot.charging} label={t(label)} />
                    : <ArmFigure pose="home" dim={conn.state !== 'ok'} label={t(label)} />}
                </div>
                {conn.state === 'ok' && <p>{t('robotReady')}</p>}
                {conn.state === 'restarting' && <RestartProgress who={who} restart={conn.restart} />}
                {(conn.state === 'off' || conn.state === 'failed') && (
                  <>
                    <p className="muted">{conn.state === 'failed' ? (tb(conn.restart?.error) || t('restartFailed')) : t(conn.reason)}</p>
                    <div className="flex flex-wrap gap-3 mt-4">
                      <Btn kind="primary" disabled={conn.reason === 'connServer' || conn.reason === 'connNetwork' || conn.reason === 'connLoading'} onClick={() => onRestart(who)}>{t(who === 'tb' ? 'restartTbBtn' : 'restartArmBtn')}</Btn>
                      <Btn onClick={() => go('tb-diagnose')}>{t('seeDiagnostics')}</Btn>
                    </div>
                  </>
                )}
              </Panel>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-6 items-start">
      <div className="space-y-6 min-w-0">
        <Panel title={active ? phaseLabel : finished ? t('ir_completed') : t('deliveryHow')} aside={<Moves>{t('movesBoth')}</Moves>}>
          <ol className="grid grid-cols-1 sm:grid-cols-5 gap-2 mb-6">
            {STAGES.map(([label], i) => (
              <li key={label} className={`phase ${active && i === stage ? 'phase-on' : ''}`} style={i < stage ? { borderColor: 'var(--ok)', color: 'var(--ink)' } : undefined} aria-current={active && i === stage ? 'step' : undefined}>{t(label)}</li>
            ))}
          </ol>

          {candidate && (
            <Notice tone="warn" className="mb-5">
              <p className="flex items-center gap-3 text-[20px] font-semibold"><CanIcon kind={canKind(candidate.class)} />{t('candidateSeen')} {canLabel(t, candidate.class)}, {Math.round(candidate.confidence * 100)}%</p>
              <p className="my-3">{t('integratedRealConfirmWarning')}</p>
              <Btn kind="primary" onClick={onConfirm}>{t('integratedRealConfirmButton')}</Btn>
            </Notice>
          )}
          {error && <Notice tone="bad" className="mb-5" title={t('ir_failed')}>{tb(error)}</Notice>}

          {!active && (
            <>
              <p className="mb-5">{t('integratedRealDescription')}</p>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 mb-6">
                {needs.map(([label, ok, view]) => (
                  <li key={label} className="flex items-center gap-3 min-h-[52px]">
                    {ok
                      ? <Check className="w-7 h-7 flex-none" style={{ color: 'var(--ok)' }} aria-label={t('readyWord')} />
                      : <X className="w-7 h-7 flex-none" style={{ color: 'var(--warn)' }} aria-label={t('missingWord')} />}
                    <span className="flex-1">{label}</span>
                    {!ok && <Btn kind="quiet" onClick={() => go(view)}>{t('solveWord')}</Btn>}
                  </li>
                ))}
              </ul>
              <Btn kind="primary" icon={Play} disabled={!ready} tip={!ready ? t('deliveryMissing') : null} onClick={onStart}>{t('startDelivery')}</Btn>
            </>
          )}
        </Panel>

        <CanLanes kind={active || finished ? kind : null} stage={stage} active={active} finished={finished} confirmed={Boolean(real.detection)} />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          <Panel title={t('tabCellControl')} aside={<ConnState conn={conns.arm} />}>
            <ArmFigure pose={armPose(cellState)} can={kind || armCan(cellState)} label={cellStatusLabel(t, cellState)} />
            <p className="text-[20px] font-semibold mt-3 first-letter:uppercase">{cellStatusLabel(t, cellState)}</p>
          </Panel>
          <Panel title={t('turtlebot4')} aside={<State tone={conns.tb.state === 'ok' ? 'ok' : 'bad'}>{robot.battery == null ? t('noTelemetry') : `${robot.battery}%`}</State>}>
            <LabMap poses={navPoses} t={t} robot={mapRobot} route={route} className="!max-h-[420px]" />
          </Panel>
        </div>
      </div>
      <div className="space-y-6 min-w-0">
        {camera}
        <TurtleCamera streaming={turtleStreaming} onStart={onStartTurtleCamera} />
      </div>
    </div>
  );
}
