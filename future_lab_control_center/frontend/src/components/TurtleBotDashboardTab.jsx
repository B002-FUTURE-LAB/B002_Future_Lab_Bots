import React, { useState } from 'react';
import {
  ArrowDown, ArrowUp, Box, Check, Eraser, LogOut, Map, MapPin, PackagePlus, PackageX, RotateCcw, RotateCw, Route, Send, Square
} from 'lucide-react';
import { Btn, Fold, Info, Locked, Moves, Notice, Panel, Row, State, Tip } from './ui';
import { CanIcon } from './cans';
import { ConnState, Gate } from './connection';
import LogsPanel from './LogsPanel';
import TurtleCamera from './TurtleCamera';
import { Battery, DockFigure } from './figures';
import LabMap from './LabMap';
import { useLanguage } from '../context/LanguageContext';

// Nome legível de cada verificação do backend; o identificador técnico fica na dica.
const checkName = (t, key) => {
  const label = t(`check_${key}`);
  return label === `check_${key}` ? key : label;
};

// Paradas de cada missão, como em turtlebot4_jazzy/scripts/*_routine.py.
const MISSIONS = [
  { id: 'blue', can: 'blue', label: 'missionBlue', info: 'missionDeliveryInfo', stops: ['dock_station', 'pickup_point', 'delivery_blue', 'dock_station'] },
  { id: 'red', can: 'red', label: 'missionRed', info: 'missionDeliveryInfo', stops: ['dock_station', 'pickup_point', 'delivery_red', 'dock_station'] },
  { id: 'restock', icon: PackagePlus, label: 'restockLabel', info: 'restockText', stops: ['dock_station', 'inventory_point', 'supply_point', 'dock_station'] },
  { id: 'failure', icon: PackageX, label: 'failureLabel', info: 'failureText', stops: ['dock_station', 'failure_pickup', 'failure_zone', 'dock_station'] }
];

// Resumo do robô usado aqui e na tela inicial. Sem leitura recente, nada é presumido.
export const readRobot = (tbStatus, readiness, t) => {
  const telemetryOk = tbStatus?.telemetry_ok === true;
  const online = tbStatus != null && tbStatus.ping_ok !== false && tbStatus.status !== 'offline';
  const checks = readiness?.checks;
  const navLabel = !online ? t('disconnected')
    : readiness?.ready === true && checks?.undocked === true ? t('readyWaypoints')
    : checks?.nav2_paused_standby === true ? t('nav2Paused')
    : telemetryOk && checks?.navigate_to_pose === true ? t('nav2NotReady')
    : t('nav2Stopped');
  return {
    telemetryOk,
    online,
    navLabel,
    docked: telemetryOk ? tbStatus.is_docked : null,
    battery: telemetryOk && tbStatus.battery_percentage != null ? tbStatus.battery_percentage : null,
    current: telemetryOk && tbStatus.battery_current != null ? tbStatus.battery_current : null,
    charging: telemetryOk && tbStatus.charging === true,
    odom: telemetryOk ? tbStatus.current_pose : null
  };
};

// Posição no mapa: a da base, se encaixado; senão a calculada pela localização.
export const robotOnMap = (robot, amclStatus, navPoses) => {
  if (robot.docked && navPoses?.dock_pose) return navPoses.dock_pose;
  return robot.docked === false && amclStatus?.amcl_ok && amclStatus.pose ? amclStatus.pose : null;
};

export default function TurtleBotDashboardTab({
  view,
  go,
  robot,
  conn,
  onRestart,
  navPoses,
  amclStatus,
  refreshPoses,
  tbStatus,
  tbNavReadiness,
  tbProcesses,
  onDock, 
  onUndock, 
  onLaunchLocalization, 
  onLaunchNav2, 
  onLaunchViz, 
  onLaunchMissionManager, 
  onMissionTestStartDelivery,
  onMissionTestItemReleased,
  onTriggerFailure,
  onTriggerRestock, 
  onLaunchIntegrated3D,
  onTeleop,
  onStartOakdCamera,
  onStopLocalization,
  onStopNav2,
  onStopViz,
  onStopMissionManagerProcess
}) {
  const { t, tb } = useLanguage();
  const { telemetryOk, docked: isDocked, battery, current, charging, navLabel } = robot;
  const oakdStreaming = tbStatus?.oakd_streaming === true;
  const navReady = tbNavReadiness?.ready === true;
  const missionReady = tbNavReadiness?.mission_ready === true;
  const deliveryAllowed = telemetryOk && missionReady && tbNavReadiness?.checks?.start_delivery === true;
  const failureAllowed = telemetryOk && missionReady && tbNavReadiness?.checks?.start_failure === true;
  const restockAllowed = telemetryOk && missionReady && tbNavReadiness?.checks?.start_restock === true;
  const missionManagerRunning = tbProcesses?.mission_manager?.running === true &&
    tbProcesses?.mission_manager?.instances === 1 &&
    tbProcesses?.mission_manager?.visible_on_ros_graph === true;

  const [logSource, setLogSource] = useState('localization');

  const [draft, setDraft] = useState(null); // posição marcada no mapa, ainda não enviada
  const [mission, setMission] = useState('blue');
  const [sending, setSending] = useState(null);
  const [dockBusy, setDockBusy] = useState(null);
  const [settingPose, setSettingPose] = useState(false);
  const [poseMsg, setPoseMsg] = useState(null);
  const [costmapMsg, setCostmapMsg] = useState(null);
  const [startingLocalization, setStartingLocalization] = useState(false);
  const [startingNav2, setStartingNav2] = useState(false);

  const [savingDockPose, setSavingDockPose] = useState(false);
  const [clearingCostmaps, setClearingCostmaps] = useState(false);
  const [missionSignalLoading, setMissionSignalLoading] = useState(null);

  const [slow, setSlow] = useState(false);

  const handleClearCostmaps = async () => {
    setClearingCostmaps(true);
    setCostmapMsg(null);
    try {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
      const res = await fetch(`http://${host}:8000/api/v1/turtlebot/clear_costmaps`, {
        method: 'POST'
      });
      const data = await res.json();
      if (res.ok) {
        setCostmapMsg({ type: 'success', text: tb(data.message) || t('costmapsClearedMsg') });
      } else {
        setCostmapMsg({ type: 'error', text: tb(data.detail) || t('costmapsClearFailedMsg') });
      }
    } catch (e) {
      setCostmapMsg({ type: 'error', text: e.message });
    } finally {
      setClearingCostmaps(false);
    }
  };

  const handleUseDockPose = () => {
    if (navPoses?.dock_pose) {
      const { x, y, yaw } = navPoses.dock_pose;
      setDraft({ x, y, yaw });
    }
  };

  const withDock = async (which, action) => {
    setDockBusy(which);
    try { await action(); } finally { setDockBusy(null); }
  };

  const sendMission = async () => {
    if (mission === 'blue' || mission === 'red') {
      await startMissionTestDelivery(mission);
      return;
    }
    setSending(mission);
    handleSelectLogSource('mission');
    try { await (mission === 'restock' ? onTriggerRestock : onTriggerFailure)(); } finally { setSending(null); }
  };

  const startMissionTestDelivery = async (item) => {
    if (!onMissionTestStartDelivery || missionSignalLoading) return;
    setMissionSignalLoading(item);
    try {
      await onMissionTestStartDelivery(item);
      handleSelectLogSource('mission');
    } finally {
      setMissionSignalLoading(null);
    }
  };

  const publishMissionTestRelease = async () => {
    if (!onMissionTestItemReleased || missionSignalLoading) return;
    setMissionSignalLoading('release');
    try {
      await onMissionTestItemReleased();
      handleSelectLogSource('mission');
    } finally {
      setMissionSignalLoading(null);
    }
  };

  const handleSaveDockPose = async () => {
    setSavingDockPose(true);
    setPoseMsg(null);
    try {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
      const res = await fetch(`http://${host}:8000/api/v1/turtlebot/save_dock_pose`, {
        method: 'POST'
      });
      const data = await res.json();
      if (res.ok) {
        setPoseMsg({ type: 'success', text: tb(data.message) || t('dockPoseSavedMsg') });
        refreshPoses();
      } else {
        setPoseMsg({ type: 'error', text: tb(data.detail) || t('dockPoseSaveFailedMsg') });
      }
    } catch (e) {
      setPoseMsg({ type: 'error', text: e.message });
    } finally {
      setSavingDockPose(false);
    }
  };

  const handleSetInitialPose = async () => {
    setSettingPose(true);
    setPoseMsg(null);
    try {
      const [x, y, yaw] = [draft?.x, draft?.y, draft?.yaw].map((v) => (v === '' || v == null ? NaN : Number(v)));
      if (![x, y, yaw].every(Number.isFinite)) {
        setPoseMsg({ type: 'error', text: t('invalidXYYawMsg') });
        return;
      }
      const res = await fetch(`http://${window.location.hostname}:8000/api/v1/turtlebot/set_initial_pose`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ x, y, yaw })
      });
      const data = await res.json();
      if (res.ok) {
        setPoseMsg({ type: 'success', text: tb(data.message) || t('initialPoseSentMsg') });
        setDraft(null);
        await refreshPoses();
      } else {
        setPoseMsg({ type: 'error', text: tb(data.detail) || t('initialPoseSendFailedMsg') });
      }
    } catch (e) {
      setPoseMsg({ type: 'error', text: e.message });
    } finally {
      setSettingPose(false);
    }
  };

  const handleSelectLogSource = setLogSource;

  const handleSendTeleop = (lx, az) => {
    if (onTeleop) {
      onTeleop(slow ? lx / 2 : lx, slow ? az / 2 : az);
    }
  };

  const canDrive = isDocked === false; // na base, primeiro Sair da base
  const checks = tbNavReadiness?.checks;
  const mapLoaded = checks?.map === true;
  const canClearObstacles = checks?.navigate_to_pose === true;
  const canSaveDockPose = isDocked && (amclStatus?.converged_dock ?? amclStatus?.converged);
  // Os quatro serviços do gerenciador aparecem como uma única pendência.
  const missionMissing = [...new Set((tbNavReadiness?.mission_missing || []).map((key) => (
    /^(start|stop)_/.test(key) ? t('managerOn') : checkName(t, key)
  )))];
  const poseText = (p) => `x ${p?.x} m, y ${p?.y} m, ${t('yawWord')} ${p?.yaw} rad`;
  const mapRobot = robotOnMap(robot, amclStatus, navPoses);

  // Etapas da navegação
  const locOn = tbProcesses?.localization?.running === true;
  const navOn = tbProcesses?.nav2?.running === true;
  const done = [locOn && mapLoaded, isDocked === false, amclStatus?.amcl_ok === true, navOn];
  const now = navOn ? -1 : done.findIndex((d) => !d);
  const placing = view === 'tb-navigate' && locOn && mapLoaded;

  // Requisitos das missões
  const navForMission = checks?.nav2_paused_standby === true || (checks?.navigate_to_pose === true && checks?.global_costmap === true);
  const missionAllowed = { blue: deliveryAllowed, red: deliveryAllowed, restock: restockAllowed, failure: failureAllowed }[mission];
  const missionBusy = Boolean(missionSignalLoading) || Boolean(sending);
  const chosen = MISSIONS.find((m) => m.id === mission);
  const missingText = `${t('missionsBlockedPrefix')}\n${missionMissing.map((m) => `• ${m}`).join('\n')}`;
  const isDelivery = mission === 'blue' || mission === 'red';

  return (
    <div className="space-y-6">
      {/* Estado do robô, em todas as telas do TurtleBot */}
      <section className="panel !py-4 flex flex-wrap items-center gap-x-10 gap-y-3">
        <Tip text={telemetryOk ? `${charging ? t('chargingBadge') : t('dischargingBadge')}${current != null ? ` (${current} A)` : ''}` : t('noTelemetry')}>
          <span className="flex items-center gap-3" tabIndex={0}>
            <Battery pct={battery} charging={charging} />
            <span className="sr-only">{t('batteryCreate3')}</span>
            <strong className="text-2xl font-semibold">{battery == null ? '—' : `${battery}%`}</strong>
          </span>
        </Tip>
        <State tone={!telemetryOk ? 'bad' : isDocked ? 'off' : 'ok'} tip={!telemetryOk ? null : isDocked ? t('dockedDetail') : t('undockedDetail')}>
          <strong className="font-semibold">{!telemetryOk ? t('noTelemetry') : isDocked ? t('dockedRec') : t('undockedField')}</strong>
        </State>
        <State tone={navReady || checks?.nav2_paused_standby ? 'ok' : checks?.navigate_to_pose ? 'warn' : 'off'} tip={tb(tbNavReadiness?.hint)}>
          <span>{t('nav2Status')}: <strong className="font-semibold">{navLabel}</strong></span>
        </State>
        {telemetryOk && missionReady && <State tone="ok"><strong className="font-semibold">{t('missionsReadyPrefix')}</strong></State>}
        <span className="ml-auto flex items-center gap-4">
          <ConnState conn={conn} />
          <Btn kind="quiet" icon={RotateCw} disabled={conn.state === 'restarting'} onClick={onRestart}>{t('btnRestartNanoHw')}</Btn>
        </span>
      </section>
      {battery != null && battery <= 20 && !charging && <Notice tone="warn" title={t('lowBattery')}>{t('lowBatteryText')}</Notice>}

      {/* Dirigir */}
      <div className={view === 'tb-drive' ? 'grid grid-cols-1 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-6 items-start' : 'hidden'}>
        <TurtleCamera streaming={oakdStreaming} active={view === 'tb-drive'} onStart={onStartOakdCamera}>
          <Btn icon={Box} tip={t('integrated3dSub')} onClick={onLaunchIntegrated3D}>{t('integrated3dTitle')}</Btn>
        </TurtleCamera>

        <div className="min-w-0"><Gate who="tb" conn={conn} onRestart={onRestart} onDiagnose={() => go('tb-diagnose')}><div className="space-y-6">
          <Panel title={t('dockingControlTitle')} info={t('dockingControlSub')} aside={<Moves>{t('movesTurtle')}</Moves>}>
            <div className="max-w-[360px] mx-auto mb-4"><DockFigure docked={isDocked} charging={charging} label={isDocked ? t('dockedRec') : t('undockedField')} /></div>
            <div className="grid grid-cols-2 gap-3">
              <Btn className="!px-3" kind={isDocked ? 'primary' : 'default'} busy={dockBusy === 'undock'} disabled={Boolean(dockBusy)} onClick={() => withDock('undock', onUndock)}>{t('btnUndockShort')}</Btn>
              <Btn className="!px-3" kind={isDocked === false ? 'primary' : 'default'} busy={dockBusy === 'dock'} disabled={Boolean(dockBusy)} onClick={() => withDock('dock', onDock)}>{t('btnDockShort')}</Btn>
            </div>
          </Panel>

          <Panel title={t('teleopDpadTitle')} info={t('drivePulse')}>
            <div className="grid grid-cols-3 gap-3 w-[300px] max-w-full mx-auto">
              <span />
              <DriveBtn label={t('driveForward')} disabled={!canDrive} onClick={() => handleSendTeleop(0.25, 0.0)}><ArrowUp className="w-10 h-10" /></DriveBtn>
              <span />
              <DriveBtn label={t('driveLeft')} disabled={!canDrive} onClick={() => handleSendTeleop(0.0, 0.6)}><RotateCcw className="w-9 h-9" /></DriveBtn>
              <DriveBtn label={t('driveStop')} kind="stop" disabled={isDocked === true} onClick={() => handleSendTeleop(0.0, 0.0)}><Square className="w-9 h-9 fill-current" /></DriveBtn>
              <DriveBtn label={t('driveRight')} disabled={!canDrive} onClick={() => handleSendTeleop(0.0, -0.6)}><RotateCw className="w-9 h-9" /></DriveBtn>
              <span />
              <DriveBtn label={t('driveBack')} disabled={!canDrive} onClick={() => handleSendTeleop(-0.25, 0.0)}><ArrowDown className="w-10 h-10" /></DriveBtn>
              <span />
            </div>
            <div role="radiogroup" aria-label={t('driveSpeed')} className="flex justify-center gap-1 mt-5">
              {[[true, 'driveSlow'], [false, 'driveNormal']].map(([value, label]) => (
                <button key={label} type="button" role="radio" aria-checked={slow === value} className="chip" disabled={!canDrive} onClick={() => setSlow(value)}>{t(label)}</button>
              ))}
            </div>
          </Panel>
        </div></Gate></div>
      </div>

      {/* Navegação e missões: o mesmo mapa ao lado do que se está fazendo */}
      <div className={view === 'tb-navigate' || view === 'tb-missions' ? 'grid grid-cols-1 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-6 items-start' : 'hidden'}>
        <Panel
          title={t('mapTitle')}
          info={view === 'tb-missions' ? t('mapRouteInfo') : mapRobot ? t('mapInfo') : t('mapUnknownInfo')}
          aside={view === 'tb-navigate' && (
            tbProcesses?.viz?.running
              ? <Btn onClick={onStopViz}>{t('closeRviz')}</Btn>
              : <Btn tip={t('step3RvizText')} disabled={startingLocalization} onClick={() => { onLaunchViz(); handleSelectLogSource('viz'); }}>{t('openRvizMap')}</Btn>
          )}
        >
          <LabMap
            poses={navPoses}
            t={t}
            robot={mapRobot}
            draft={view === 'tb-navigate' && draft && [draft.x, draft.y, draft.yaw].every((v) => v !== '' && Number.isFinite(Number(v))) ? { x: Number(draft.x), y: Number(draft.y), yaw: Number(draft.yaw) } : null}
            onDraft={placing ? setDraft : undefined}
            route={view === 'tb-missions' ? chosen.stops : undefined}
          />
        </Panel>

        {view === 'tb-navigate' ? (
          <div className="min-w-0"><Gate who="tb" conn={conn} onRestart={onRestart} onDiagnose={() => go('tb-diagnose')}>
          <Panel title={t('nav2SeqTitle')} aside={<span className="muted">{done.filter(Boolean).length} {t('ofWord')} 4</span>}>
            <div className="segments mb-7" aria-hidden="true">{done.map((d, k) => <span key={k} className={d ? 'on' : ''} />)}</div>
            {navOn && (
              <Notice tone={isDocked && checks?.navigate_to_pose ? 'warn' : 'ok'} className="mb-6" title={isDocked && checks?.navigate_to_pose ? t('dockedRobotWarning') : t('navOnTitle')}>
                <Btn className="mt-3" onClick={() => go('tb-missions')}>{t('chooseMission')}</Btn>
              </Notice>
            )}
            <div>
              <Step n={1} icon={Map} done={done[0]} now={now === 0} title={t('step1Loc')} text={t('step1LocText')}>
                {locOn ? (
                  <Btn kind="quiet" onClick={onStopLocalization}>{t('btnStop')}</Btn>
                ) : (
                  <Btn
                    kind={now === 0 ? 'primary' : 'default'}
                    busy={startingLocalization}
                    disabled={startingLocalization}
                    onClick={async () => {
                      setStartingLocalization(true);
                      handleSelectLogSource('localization');
                      try {
                        if (onLaunchLocalization) await onLaunchLocalization();
                      } finally {
                        setStartingLocalization(false);
                      }
                    }}
                  >
                    {startingLocalization ? t('startingBtn') : t('btnStart')}
                  </Btn>
                )}
              </Step>

              <Step n={2} icon={LogOut} done={done[1]} now={now === 1} title={t('step3Undock')} text={t('step3UndockText')} moves={t('movesTurtle')}>
                {isDocked !== false && (
                  <Btn kind={now === 1 ? 'primary' : 'default'} busy={dockBusy === 'undock'} disabled={Boolean(dockBusy)} onClick={() => withDock('undock', onUndock)}>{t('btnUndockShort')}</Btn>
                )}
              </Step>

              <Step n={3} icon={MapPin} done={done[2]} now={now === 2} title={t('step4Pose')} text={t('step4PoseText')}>
                {amclStatus?.amcl_ok && (
                  <State
                    tone={amclStatus.converged ? 'ok' : 'warn'}
                    tip={`${t('realAmclPoseTitle')} ${poseText(amclStatus.pose)}\n${t('covarianceTitle')} σ²x=${amclStatus.covariance?.x} σ²y=${amclStatus.covariance?.y} σ²yaw=${amclStatus.covariance?.yaw}`}
                  >
                    {amclStatus.converged ? t('amclConvergedBadge') : t('amclNotConvergedBadge')}
                  </State>
                )}
                <div className="w-full space-y-3">
                  {now === 2 && checks?.scan === false && (
                    <p style={{ color: 'var(--warn)' }}>
                      {isDocked
                        ? t('lidarPausedDockedWarning')
                        : t(amclStatus?.auto_phase === 'failed' ? 'laserFailed' : 'laserStarting')}
                    </p>
                  )}
                  {now === 2 && checks?.scan !== false && amclStatus?.auto_phase === 'locating' && (
                    <p>{t('autoLocating')}</p>
                  )}
                  {now > 2 && amclStatus?.auto_phase === 'located' && <p>{t('autoLocated')}</p>}
                  {(now === 2 || draft) && (
                    <Btn
                      kind="primary"
                      busy={settingPose}
                      tip={!telemetryOk ? t('needTelemetry') : !mapLoaded ? t('needMap') : !draft ? t('needDraft') : null}
                      disabled={!telemetryOk || !mapLoaded || !draft || settingPose}
                      onClick={handleSetInitialPose}
                    >
                      {settingPose ? t('sendingBtn') : t('setInitialPoseBtn')}
                    </Btn>
                  )}
                  {poseMsg && <Notice tone={poseMsg.type === 'success' ? 'ok' : 'bad'}>{poseMsg.text}</Notice>}
                  {locOn && <Fold title={t('fineTune')}>
                    <div className="grid grid-cols-3 gap-3 max-w-md mb-4">
                      {[['X (m)', 'x', '0.05'], ['Y (m)', 'y', '0.05'], [t('yawLabel'), 'yaw', '0.1']].map(([label, key, step]) => (
                        <label key={key} className="small">
                          {label}
                          <input
                            type="number"
                            step={step}
                            value={draft?.[key] ?? ''}
                            onChange={(e) => setDraft({ x: 0, y: 0, yaw: 0, ...draft, [key]: e.target.value })}
                            className="field mt-1"
                          />
                        </label>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <Btn onClick={handleUseDockPose} disabled={!navPoses?.dock_pose} tip={t('useDockPoseInfo')}>
                        {navPoses?.dock_pose?.measured ? t('useDockPoseBtn') : t('useDockPoseSeedBtn')}
                      </Btn>
                      <Btn
                        onClick={handleSaveDockPose}
                        disabled={!canSaveDockPose || savingDockPose}
                        tip={canSaveDockPose ? t('saveDockPoseTitleReady') : t('saveDockPoseTitleNotReady')}
                      >
                        {savingDockPose ? t('savingBtn') : t('saveDockPoseBtn')}
                      </Btn>
                    </div>
                  </Fold>}
                </div>
              </Step>

              <Step n={4} icon={Route} done={done[3]} now={now === 3} title={t('step2Nav')} text={t('step2NavText')}>
                {navOn ? (
                  <Btn kind="quiet" onClick={onStopNav2}>{t('btnStop')}</Btn>
                ) : (
                  <Btn
                    kind={now === 3 ? 'primary' : 'default'}
                    busy={startingNav2}
                    disabled={startingNav2}
                    tip={isDocked ? t('needUndock') : null}
                    onClick={async () => {
                      setStartingNav2(true);
                      handleSelectLogSource('nav2');
                      try {
                        if (onLaunchNav2) await onLaunchNav2();
                      } finally {
                        setStartingNav2(false);
                      }
                    }}
                  >
                    {startingNav2 ? t('startingBtn') : t('btnStart')}
                  </Btn>
                )}
              </Step>
            </div>

            <div className="mt-4" style={{ borderTop: '1px solid var(--line)' }}>
              <Row icon={Eraser} title={t('costmapTitle')} info={t('costmapText')}>
                <Btn busy={clearingCostmaps} tip={!canClearObstacles ? t('clearCostmapsTitleNotReady') : null} disabled={!canClearObstacles || clearingCostmaps} onClick={handleClearCostmaps}>
                  {t('btnClearCostmaps')}
                </Btn>
              </Row>
              {costmapMsg && <Notice tone={costmapMsg.type === 'success' ? 'ok' : 'bad'}>{costmapMsg.text}</Notice>}
            </div>
          </Panel>
          </Gate></div>
        ) : (
          <div className="min-w-0"><Gate who="tb" conn={conn} onRestart={onRestart} onDiagnose={() => go('tb-diagnose')}><div className="space-y-6">
            <Panel title={t('beforeStart')} info={t('managerRowText')}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="step !p-0">
                  <span className={navForMission && mapLoaded ? 'step-done contents' : 'contents'}><span className="step-mark">{navForMission && mapLoaded ? <Check className="w-6 h-6" /> : 1}</span></span>
                  <span className="font-semibold flex-1">{t('nav2Status')}</span>
                  {!(navForMission && mapLoaded) && <Btn onClick={() => go('tb-navigate')}>{t('prepareBtn')}</Btn>}
                </div>
                <div className="step !p-0">
                  <span className={missionManagerRunning ? 'step-done contents' : 'contents'}><span className="step-mark">{missionManagerRunning ? <Check className="w-6 h-6" /> : 2}</span></span>
                  <span className="font-semibold flex-1">{t('managerShort')}</span>
                  {tbProcesses?.mission_manager?.running ? (
                    <Btn kind="quiet" onClick={onStopMissionManagerProcess}>{t('btnStop')}</Btn>
                  ) : (
                    <Btn onClick={() => { onLaunchMissionManager(); handleSelectLogSource('mission'); }}>{t('btnStart')}</Btn>
                  )}
                </div>
              </div>
            </Panel>

            <Panel title={t('chooseMission')} aside={<Moves>{t('movesTurtle')}</Moves>}>
              <div role="radiogroup" aria-label={t('chooseMission')} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {MISSIONS.map(({ id, icon: Icon, can, label, info }) => (
                  <Tip key={id} text={t(info)} className="w-full">
                    <button type="button" role="radio" aria-checked={mission === id} className="choice" onClick={() => setMission(id)}>
                      {can ? <CanIcon kind={can} /> : <Icon className="w-8 h-8 flex-none" style={{ color: 'var(--warn)' }} aria-hidden="true" />}
                      {t(label)}
                    </button>
                  </Tip>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-4 mt-6">
                <Btn kind="primary" icon={Send} busy={missionBusy && missionSignalLoading !== 'release'} tip={!missionAllowed ? missingText : null} disabled={!missionAllowed || missionBusy} onClick={sendMission}>
                  {t('btnSend')}
                </Btn>
                {!missionAllowed && <Locked label={t('lockedWord')} why={missingText} />}
              </div>

              {isDelivery && (
                <div className="mt-5 pt-5 flex flex-wrap items-center justify-between gap-3" style={{ borderTop: '1px solid var(--line)' }}>
                  <p className="inline-flex items-center">{t('releaseHelp')}<Info text={t('tbMissionSignalSubtitle')} /></p>
                  <Btn busy={missionSignalLoading === 'release'} tip={!missionManagerRunning ? t('needManagerOn') : null} disabled={!missionManagerRunning || missionBusy} onClick={publishMissionTestRelease}>
                    {t('tbSimulateItemReleased')}
                  </Btn>
                </div>
              )}
            </Panel>
          </div></Gate></div>
        )}
      </div>

      {view !== 'tb-drive' && <LogsPanel source={logSource} onSource={setLogSource} />}
    </div>
  );
}

/* Etapa da preparação. Só a atual mostra a explicação; as feitas ficam resumidas. */
function Step({ n, icon: Icon, done, now, title, text, moves, children }) {
  return (
    <div className={`trail ${now ? 'trail-now' : done ? 'trail-done' : ''}`} aria-current={now ? 'step' : undefined}>
      <span className="trail-mark">{done ? <Check className="w-7 h-7" aria-hidden="true" /> : <Icon className="w-7 h-7" aria-hidden="true" />}</span>
      <div className="trail-body">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-h-[46px]">
          <h3 className="flex-1 min-w-[190px] text-[21px] font-semibold flex flex-wrap items-center gap-x-3">
            <span className="inline-flex items-center">{n}. {title}{!now && <Info text={text} />}</span>
            {moves && !done && <Moves>{moves}</Moves>}
          </h3>
          {!now && children}
        </div>
        {now && <><p className="mt-1 mb-4">{text}</p><div className="flex flex-wrap items-center gap-3">{children}</div></>}
      </div>
    </div>
  );
}

function DriveBtn({ label, children, ...props }) {
  return <Btn className="w-full h-[88px] !px-0" aria-label={label} title={label} {...props}>{children}</Btn>;
}
