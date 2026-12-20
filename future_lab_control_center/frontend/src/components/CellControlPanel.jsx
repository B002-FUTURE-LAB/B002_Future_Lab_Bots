import React, { useEffect, useState } from 'react';
import { Camera, Check, Cpu, EyeOff, Hand, Home, Minus, Play, Plus, Repeat, SlidersHorizontal } from 'lucide-react';
import { Btn, Info, Moves, Notice, Panel, Row } from './ui';
import { ArmFigure } from './figures';
import { CanIcon, canKind, canLabel } from './cans';
import { ConnState, Gate } from './connection';
import { useLanguage } from '../context/LanguageContext';

// Há um ciclo em curso? Decide o bloqueio dos inícios e o botão de congelar o braço.
export const isCellCycleRunning = (cellState) => {
  const status = cellState?.status || 'idle';
  return cellState?.handshake?.active === true
    || (status !== 'idle' && status !== 'stopped' && status !== 'panic_locked');
};

// Etapas do ciclo, na ordem, e a pose que o desenho mostra em cada estado do backend.
const PHASES = [['scan', 'step1Scan'], ['pick', 'step2Pick'], ['place', 'step3Place'], ['home', 'phaseReturn']];
const STATUS_POSE = {
  moving_scan: 'scan',
  at_scan_inspecting: 'scan',
  moving_pick: 'pick_approach',
  picking: 'pick',
  moving_place: 'place_approach',
  at_place_approach_waiting: 'place_approach',
  placing: 'place',
  battery_emergency_rollback: 'pick_approach',
  pickup_timeout_rollback: 'pick_approach',
  place_unconfirmed_rollback: 'pick_approach',
  handshake_moving_scan: 'scan',
  handshake_yolo_detected: 'scan',
  handshake_starting_turtlebot: 'scan',
  handshake_cobot_picking: 'pick',
  handshake_cobot_placing: 'place_approach',
  handshake_waiting_turtlebot_pickup: 'place',
  handshake_releasing_item: 'place',
  integrated_moving_scan: 'scan',
  integrated_waiting_clear_view: 'scan',
  integrated_waiting_real_yolo: 'scan',
  integrated_waiting_detection_confirmation: 'scan',
  integrated_real_yolo_confirmed: 'scan'
};
export const armPose = (cellState) => STATUS_POSE[cellState?.status] || 'home';
export const armCan = (cellState) => canKind(cellState?.yolo_detected_item?.class);

const activePhase = (status) => {
  if (status === 'moving_home') return 'home';
  return STATUS_POSE[status]?.split('_')[0];
};

// Etapas da entrega completa já têm nome próprio nos textos dela.
const PHASE_KEYS = { handshake_: 'hs_', integrated_: 'ir_' };
export const cellStatusLabel = (t, cellState) => {
  const status = cellState?.status || 'idle';
  const prefix = Object.keys(PHASE_KEYS).find((p) => status.startsWith(p));
  const key = prefix ? PHASE_KEYS[prefix] + status.slice(prefix.length) : `cellStatus_${status}`;
  return t(key) === key ? status : t(key);
};

export default function CellControlPanel({
  view,
  aside,
  conn,
  cellState,
  minConf,
  onUpdateMode,
  onAutoStart,
  onAutoFinish,
  onManualStartScan,
  onManualAuthorizePick,
  onManualAuthorizePlace,
  onEmergencyStop,
  onRestartArm,
  onDiagnose
}) {
  const { t } = useLanguage();
  const [mode, setMode] = useState(cellState?.mode || 'auto');
  const [count, setCount] = useState(3);
  const [endless, setEndless] = useState(false);
  const [useCamera, setUseCamera] = useState(true);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (cellState?.mode) setMode(cellState.mode);
  }, [cellState?.mode]);

  const changeMode = (next) => {
    setMode(next);
    onUpdateMode({ mode: next });
  };

  const armReady = conn.state === 'ok';
  const status = cellState?.status || 'idle';
  // Só conta a lata que alcança a certeza mínima escolhida na barra da câmera.
  const item = cellState?.yolo_detected_item;
  const detected = item && Math.round(item.confidence * 100) >= Math.round(minConf * 100) ? item : null;
  const running = isCellCycleRunning(cellState);
  const delivering = cellState?.integrated_real?.active === true || cellState?.handshake?.active === true;
  const autoOn = cellState?.auto_running === true && !delivering;
  const cycle = cellState?.cycle;
  const validCount = Number.isInteger(count) && count >= 1 && count <= 100;
  const phase = activePhase(status);

  const start = async () => {
    setStarting(true);
    try {
      await onAutoStart({ count: endless ? null : count, use_camera: useCamera, with_turtlebot: false });
    } finally {
      setStarting(false);
    }
  };

  return (
    <>
      <div className={view === 'arm-operate' ? 'grid grid-cols-1 2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-6 items-start' : 'hidden'}>
        <div className="space-y-6 min-w-0">
          <Panel
            title={t('cellNowTitle')}
            info={t('figureInfo')}
            aside={<Btn kind="caution" icon={Home} tip={t('emergencyHomeText')} onClick={onEmergencyStop}>{t('emergencyHomeBtn')}</Btn>}
          >
            <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
              <div className="w-[300px] max-w-full mx-auto"><ArmFigure pose={armPose(cellState)} can={armCan(cellState)} dim={!armReady} label={cellStatusLabel(t, cellState)} /></div>
              <div className="flex-1 min-w-[260px]">
                <ConnState conn={conn} />
                <p className="big first-letter:uppercase mt-1 mb-5">{armReady || running ? cellStatusLabel(t, cellState) : t('armOffline')}</p>
                <ol className="flex gap-2">
                  {PHASES.map(([id, label]) => (
                    <li key={id} className={`phase ${phase === id ? 'phase-on' : ''}`} aria-current={phase === id ? 'step' : undefined}>{t(label)}</li>
                  ))}
                </ol>
              </div>
            </div>
          </Panel>

          <Gate who="arm" conn={conn} onRestart={onRestartArm} onDiagnose={onDiagnose}>
            <Panel title={t('cellMasterControl')} info={t('cellMasterSub')} aside={<Moves>{t('movesArm')}</Moves>}>
              {delivering && <Notice tone="warn" className="mb-4">{t('armInDelivery')}</Notice>}
              <div role="radiogroup" aria-label={t('cellMasterControl')} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[['auto', Repeat, 'autoTitle', 'autoShort'], ['manual', Hand, 'manualTitle', 'manualShort']].map(([id, Icon, label, text]) => (
                  <button key={id} type="button" role="radio" aria-checked={mode === id} className="choice disabled:opacity-60" disabled={(running || autoOn) && mode !== id} onClick={() => mode !== id && changeMode(id)}>
                    <Icon className="w-8 h-8 flex-none" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                    <span>{t(label)}<span className="block small muted font-normal">{t(text)}</span></span>
                  </button>
                ))}
              </div>

              {mode === 'auto' && (autoOn
                ? <AutoProgress cycle={cycle} onFinish={onAutoFinish} />
                : (
                  <div className="mt-7 space-y-7">
                    {cycle?.result && <AutoResult cycle={cycle} />}
                    <div>
                      <h3 className="subhead mb-3">{t('howManyCans')}</h3>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="inline-flex items-center gap-2" style={{ opacity: endless ? 0.4 : 1 }}>
                          <Btn aria-label={t('oneLess')} className="!px-4 !min-h-[60px]" icon={Minus} disabled={endless || count <= 1} onClick={() => setCount((c) => Math.max(1, (c || 2) - 1))} />
                          <input
                            type="number" min="1" max="100" inputMode="numeric" aria-label={t('howManyCans')} className="field count"
                            disabled={endless} value={Number.isNaN(count) ? '' : count} onChange={(e) => setCount(parseInt(e.target.value, 10))}
                          />
                          <Btn aria-label={t('oneMore')} className="!px-4 !min-h-[60px]" icon={Plus} disabled={endless || count >= 100} onClick={() => setCount((c) => Math.min(100, (c || 0) + 1))} />
                        </div>
                        <label className="inline-flex items-center gap-3 min-h-[60px] px-3 cursor-pointer">
                          <input type="checkbox" className="w-6 h-6" style={{ accentColor: 'var(--accent)' }} checked={endless} onChange={(e) => setEndless(e.target.checked)} />
                          {t('untilStopped')}
                        </label>
                      </div>
                    </div>

                    <div>
                      <h3 className="subhead mb-3">{t('howToPick')}</h3>
                      <div role="radiogroup" aria-label={t('howToPick')} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {[[true, Camera, 'withCamera', 'withCameraText'], [false, EyeOff, 'withoutCamera', 'withoutCameraText']].map(([value, Icon, label, text]) => (
                          <button key={label} type="button" role="radio" aria-checked={useCamera === value} className="choice" onClick={() => setUseCamera(value)}>
                            <Icon className="w-8 h-8 flex-none" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                            <span>{t(label)}<span className="block small muted font-normal">{t(text)}</span></span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                      <Btn kind="primary" icon={Play} busy={starting} disabled={starting || running || delivering || (!endless && !validCount)} onClick={start}>
                        {t('startAuto')}
                      </Btn>
                      <p className="muted flex-1 min-w-[220px]">{t('armAloneNote')}</p>
                    </div>
                  </div>
                ))}

              {mode === 'manual' && (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mt-7">
                    <ManualStep n="1" title={t('step1Scan')} info={t('step1ScanText')} now={status === 'idle' || status === 'moving_scan'}>
                      <Btn className="w-full" kind={status === 'idle' ? 'primary' : 'default'} busy={status === 'moving_scan'} onClick={onManualStartScan} disabled={status !== 'idle'}>
                        {status === 'moving_scan' ? t('movingToScan') : t('step1Btn')}
                      </Btn>
                    </ManualStep>
                    <ManualStep
                      n="2"
                      title={t('step2Pick')}
                      info={t('step2PickText')}
                      now={status === 'at_scan_inspecting'}
                      note={status === 'at_scan_inspecting' && detected && (
                        <span className="flex items-center gap-2"><CanIcon kind={canKind(detected.class)} className="w-6 h-6" />{t('step2Seen')} {canLabel(t, detected.class)} ({Math.round(detected.confidence * 100)}%)</span>
                      )}
                    >
                      <Btn
                        className="w-full"
                        kind={status === 'at_scan_inspecting' && detected ? 'primary' : 'default'}
                        busy={status === 'at_scan_inspecting' && !detected}
                        onClick={onManualAuthorizePick}
                        disabled={!(status === 'at_scan_inspecting' && detected)}
                      >
                        {status === 'at_scan_inspecting' && !detected ? t('waitingYoloDetection') : t('step2Btn')}
                      </Btn>
                    </ManualStep>
                    <ManualStep n="3" title={t('step3Place')} info={t('step3PlaceText')} now={status === 'at_place_approach_waiting'}>
                      <Btn className="w-full" kind={status === 'at_place_approach_waiting' ? 'primary' : 'default'} onClick={onManualAuthorizePlace} disabled={status !== 'at_place_approach_waiting'}>
                        {t('step3Btn')}
                      </Btn>
                    </ManualStep>
                  </div>
                  <p className="muted mt-5">{t('armAloneNote')}</p>
                </>
              )}
            </Panel>
          </Gate>
        </div>
        {aside}
      </div>

      <div className={view === 'arm-settings' ? 'grid grid-cols-1 xl:grid-cols-2 gap-6 items-start' : 'hidden'}>
        <Panel title={t('settingsTitle')} info={t('settingsSub')}>
          <div className="divided">
            <Slider
              label={t('cooldownTitle')} unit=" s" hint={t('cooldownSub')} min="1" max="20" step="0.5"
              saved={cellState?.cooldown_sec ?? 5} onSave={(v) => onUpdateMode({ cooldown_sec: v })}
            />
            <Slider
              label={t('armSpeedTitle')} unit="%" hint={t('underConstNote')} min="1" max="15" step="1"
              saved={Math.round((cellState?.arm_speed ?? 0.15) * 100)} onSave={(v) => onUpdateMode({ arm_speed: v / 100 })}
            />
          </div>
          <p className="muted mt-3 flex items-center gap-2"><SlidersHorizontal className="w-5 h-5 flex-none" aria-hidden="true" />{t('confMoved')}</p>
        </Panel>

        <Panel title={t('maintenanceTitle')}>
          <Row icon={Cpu} title={t('restartArmBtn')} info={t('restartArmWhat')} state={<ConnState conn={conn} />}>
            <Btn kind="caution" busy={conn.state === 'restarting'} disabled={conn.state === 'restarting'} onClick={onRestartArm}>{t('btnRestartNanoHw')}</Btn>
          </Row>
        </Panel>
      </div>
    </>
  );
}

function AutoProgress({ cycle, onFinish }) {
  const { t } = useLanguage();
  const done = cycle?.done || 0;
  return (
    <div className="inset-card mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="big">{done} {cycle?.count ? `${t('ofWord')} ${cycle.count}` : ''} {t(done === 1 && !cycle?.count ? 'canWord' : 'cansWord')}</p>
          <p className="muted">{t(cycle?.use_camera === false ? 'withoutCamera' : 'withCamera')}{cycle?.with_turtlebot ? `, ${t('withTurtle')}` : ''}</p>
        </div>
        <Btn busy={cycle?.finishing} disabled={cycle?.finishing} tip={t('finishInfo')} onClick={onFinish}>{t(cycle?.finishing ? 'finishingWord' : 'finishAfter')}</Btn>
      </div>
      {cycle?.count && <div className="bar" aria-hidden="true"><span style={{ width: `${(done / cycle.count) * 100}%` }} /></div>}
    </div>
  );
}

const RESULT_TONE = { completed: 'ok', stopped: 'info', failed: 'bad' };
function AutoResult({ cycle }) {
  const { t } = useLanguage();
  return (
    <Notice tone={RESULT_TONE[cycle.result]}>
      <span className="flex items-center gap-2 font-semibold">
        {cycle.result === 'completed' && <Check className="w-6 h-6" aria-hidden="true" />}
        {t(`autoResult_${cycle.result}`)} {cycle.done}{cycle.count ? ` ${t('ofWord')} ${cycle.count}` : ''}.
      </span>
    </Notice>
  );
}

function ManualStep({ n, title, info, now, note, children }) {
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-3 font-semibold">
        <span className={now ? 'step-now contents' : 'contents'}><span className="step-mark">{n}</span></span>
        {title}<Info text={info} />
      </p>
      {note && <div className="small">{note}</div>}
      {children}
    </div>
  );
}

function Slider({ label, unit, hint, min, max, step, saved, onSave }) {
  const [value, setValue] = useState(null); // preenchido só enquanto alguém mexe
  useEffect(() => {
    if (value === null) return undefined;
    const save = setTimeout(() => onSave(value), 200);
    const release = setTimeout(() => setValue(null), 3000);
    return () => { clearTimeout(save); clearTimeout(release); };
  }, [value]);
  const shown = value ?? saved;
  return (
    <div className="py-4">
      <span className="flex justify-between gap-3">
        <span className="font-semibold inline-flex items-center">{label}<Info text={hint} /></span>
        <span className="text-xl font-semibold">{shown}{unit}</span>
      </span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={shown} onChange={(e) => setValue(parseFloat(e.target.value))} />
    </div>
  );
}
