import React, { useEffect, useState } from 'react';
import { Bot, Map, Monitor, RefreshCw, RotateCw, Truck } from 'lucide-react';
import { Btn, Fold, Notice, Panel, Row, State } from './ui';
import { ConnState, RestartProgress } from './connection';
import LogsPanel from './LogsPanel';
import { useLanguage } from '../context/LanguageContext';
import { PARTS, lidarState } from '../utils/diagnostics';
import { getJson, send } from '../utils/api';

/* Estados: ok, bad (com defeito), wait (parado por causa de outra peça), off (desligado, sem defeito), unknown. */
const TONE = { ok: 'ok', bad: 'bad', wait: 'warn', off: 'off', unknown: 'off' };

// Nomes inteiros: o Tailwind descarta classes montadas em pedaços.
const MARK = { ok: '', bad: 'module-mark-bad', off: 'module-mark-off' };

const MODULES = [
  { id: 'pc', label: 'modPc', icon: Monitor, parts: ['server', 'agent', 'docker', 'front', 'bridgePc', 'screen'] },
  { id: 'tb', label: 'turtlebot4', icon: Truck, parts: ['tbNet', 'bridgeTb', 'base', 'service', 'lidar', 'tbCam'], chain: ['base', 'bridgeTb', 'tbNet', 'bridgePc', 'server'] },
  { id: 'nav', label: 'nav2Status', icon: Map, parts: ['loc', 'pose', 'nav2', 'manager'], chain: ['loc', 'pose', 'nav2', 'manager'] },
  { id: 'arm', label: 'tabCellControl', icon: Bot, parts: ['armNet', 'armBridge', 'armCam', 'vision', 'positions', 'discovery'], chain: ['armBridge', 'armNet', 'server'] }
];

// De quem cada peça depende: se a de cima caiu, esta só está esperando.
const NEEDS = {
  agent: ['server'], docker: ['server', 'agent'], front: ['server', 'agent'], bridgePc: ['server', 'agent'], screen: ['server', 'agent'],
  tbNet: ['server'], bridgeTb: ['tbNet'], base: ['bridgeTb', 'bridgePc'], service: ['tbNet', 'bridgePc'], lidar: ['service'], tbCam: ['service'],
  loc: ['server'], pose: ['server'], nav2: ['server'], manager: ['server'],
  armNet: ['server'], armBridge: ['armNet'], armCam: ['armNet'], vision: ['server'], positions: ['server'], discovery: ['server', 'agent']
};

function readParts({ serverOk, inventory, health, tbStatus, cellStatus, poses, checks, processes, amcl }) {
  const inv = (id) => {
    if (inventory === 'failed') return 'unknown';
    const item = Array.isArray(inventory) && inventory.find((i) => i.id === id);
    return item ? (item.ok ? 'ok' : 'bad') : 'unknown';
  };
  const is = (value) => (value === true ? 'ok' : value === false ? 'bad' : 'unknown');
  const on = (value) => (value === true ? 'ok' : 'off');
  const raw = {
    server: serverOk ? 'ok' : 'bad',
    agent: inventory === 'failed' ? 'bad' : inventory ? 'ok' : 'unknown',
    docker: inv(1), front: inv(3), bridgePc: inv(11), screen: inv(6),
    tbNet: is(tbStatus?.ping_ok), bridgeTb: inv(8), base: is(tbStatus?.telemetry_ok), service: inv(7),
    lidar: lidarState(tbStatus, checks),
    tbCam: on(tbStatus?.oakd_streaming),
    loc: on(processes?.localization?.running && checks?.map), pose: on(amcl?.amcl_ok),
    nav2: on(processes?.nav2?.running), manager: on(processes?.mission_manager?.running),
    armNet: is(health?.devices?.jetson_nano?.online),
    armBridge: cellStatus ? is(cellStatus.hardware != null) : 'unknown',
    armCam: is(health?.devices?.jetson_nano?.camera_stream_online),
    vision: on(cellStatus?.yolo_test_active),
    positions: poses?.poses ? is(poses.poses.filter((p) => p.required).every((p) => p.recorded)) : 'unknown',
    discovery: inv(4)
  };
  const stuck = (id) => (NEEDS[id] || []).some((dep) => raw[dep] === 'bad' || stuck(dep));
  return Object.fromEntries(Object.entries(raw).map(([id, value]) => [id, value !== 'ok' && stuck(id) ? 'wait' : value]));
}

export default function DiagnosticsPanel({
  visible, go, serverOk, conns, health, tbStatus, cellStatus, poses, readiness, processes, amclStatus,
  tbDiag, onDiagnose, onRestartDaemon, onRestart, onOpenBackups, notify
}) {
  const { t, tb, lang } = useLanguage();
  const [inventory, setInventory] = useState(null);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(null);
  const [testing, setTesting] = useState(null); // 'tb' ou 'arm'
  const [armDiag, setArmDiag] = useState(null);
  const [logSource, setLogSource] = useState('arm');

  useEffect(() => {
    if (!visible) return undefined;
    const load = async () => setInventory((await getJson('turtlebot/system/inventory')) || 'failed');
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [visible]);

  const checks = readiness?.checks;
  const parts = readParts({ serverOk, inventory, health, tbStatus, cellStatus, poses, checks, processes, amcl: amclStatus });
  const text = (id) => {
    const [name, does, stops, steps] = PARTS[lang === 'en' ? 'en' : 'pt'][id];
    return { name, does, stops, steps };
  };
  const broken = MODULES.flatMap((m) => m.parts).filter((id) => parts[id] === 'bad');
  const moduleOf = (id) => MODULES.find((m) => m.parts.includes(id));
  const current = MODULES.find((m) => m.id === picked) || (broken.length ? moduleOf(broken[0]) : MODULES[1]);

  const test = async (who, run) => { setTesting(who); await run(); setTesting(null); };
  const diagnoseArm = async () => {
    const [devices, cell] = await Promise.all([getJson('health/'), getJson('cell/status')]);
    const nano = devices?.devices?.jetson_nano;
    if (!nano || !cell) {
      setArmDiag(null);
      notify({ type: 'error', title: t('diagArmTitle'), message: t('connFailedMsg') });
      return;
    }
    const hw = cell.hardware;
    setArmDiag({
      ip: nano.ip,
      online: nano.online === true,
      checks: [
        ['armBridgeCheck', hw != null && hw.mock !== true],
        ['armJointsCheck', cell.joints_source === 'nano_get_angles'],
        ['armPumpCheck', hw?.gpio_ready === true],
        ['armCamCheck', nano.camera_stream_online === true]
      ],
      joints: hw?.joints
    });
  };

  const system = async (id, path) => {
    if (path.endsWith('restart_backend') && !window.confirm(t('confirmRestartBackend'))) return;
    setBusy(id);
    const { ok, message } = await send(`turtlebot/system/${path}`);
    // O servidor cai antes de responder ao próprio reinício.
    if (!ok && id !== 'server') notify({ type: 'warning', title: text(id).name, message: tb(message) || t('connFailedMsg') });
    setTimeout(() => setBusy(null), 4000);
  };

  // O botão que resolve cada peça, quando existe um.
  const restartTb = [t('restartTbBtn'), RotateCw, () => onRestart('tb'), conns.tb.state === 'restarting'];
  const restartArm = [t('restartArmBtn'), RotateCw, () => onRestart('arm'), conns.arm.state === 'restarting'];
  const open = (view) => [t('openScreen'), null, () => go(view)];
  const ACTIONS = {
    server: [t('restartBtn'), RefreshCw, () => system('server', 'restart_backend')],
    discovery: [t('restartBtn'), RefreshCw, () => system('discovery', 'restart_cobot_discovery')],
    bridgeTb: restartTb, base: restartTb, service: restartTb, lidar: restartTb,
    tbCam: open('tb-drive'), loc: open('tb-navigate'), pose: open('tb-navigate'), nav2: open('tb-navigate'), manager: open('tb-missions'),
    armBridge: restartArm, armCam: open('arm-operate'), vision: open('arm-operate'),
    positions: [t('openBackups'), null, onOpenBackups]
  };
  const action = (id, kind) => {
    if (!ACTIONS[id]) return null;
    const [label, Icon, onClick, working] = ACTIONS[id];
    const loading = busy === id || working === true;
    return <Btn kind={kind} icon={Icon} busy={loading} disabled={loading || parts[id] === 'wait'} tip={parts[id] === 'wait' ? t('waitTip') : null} onClick={onClick}>{label}</Btn>;
  };

  const summary = (m) => {
    const bad = m.parts.filter((id) => parts[id] === 'bad').length;
    const waiting = m.parts.some((id) => parts[id] === 'wait');
    if (bad) return ['bad', `${bad} ${t(bad === 1 ? 'problemWord' : 'problemsWord')}`];
    if (waiting) return ['off', t('waitingOther')];
    if (m.parts.every((id) => parts[id] === 'off')) return ['off', t('allOff')];
    return ['ok', m.parts.some((id) => parts[id] === 'off' && m.id === 'nav') ? t('partlyOn') : t('allFine')];
  };

  return (
    <div className={visible ? 'space-y-6' : 'hidden'}>
      {/* 1. Por onde começar */}
      {broken.length ? (
        <Panel title={t('startHere')} info={t('startHereInfo')}>
          <div className="divided">
            {broken.slice(0, 3).map((id) => {
              const { name, stops, steps } = text(id);
              return (
                <div key={id} className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4 first:pt-0 last:pb-0">
                  <div className="flex-1 min-w-[260px]">
                    <p className="text-[20px] font-semibold"><State tone="bad"><span className="text-[20px] font-semibold">{name}</span></State></p>
                    <p className="mt-1">{steps[0]}</p>
                    <p className="muted small mt-1">{t('affects')} {stops}</p>
                  </div>
                  <Btn onClick={() => setPicked(moduleOf(id).id)}>{t('seeSteps')}</Btn>
                </div>
              );
            })}
          </div>
        </Panel>
      ) : (
        <Notice tone="ok" title={t('nothingBroken')} />
      )}

      {/* 2. Conexão dos robôs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {[['tb', 'turtlebot4', Truck], ['arm', 'tabCellControl', Bot]].map(([who, label, Icon]) => (
          <section key={who} className="panel flex flex-wrap items-center gap-x-5 gap-y-4">
            <span className="row-mark !w-14 !h-14" aria-hidden="true"><Icon className="w-7 h-7" /></span>
            <div className="flex-1 min-w-[150px]">
              <h2 className="text-[20px] font-semibold">{t(label)}</h2>
              <ConnState conn={conns[who]} />
            </div>
            <Btn icon={RotateCw} busy={conns[who].state === 'restarting'} disabled={conns[who].state === 'restarting'} onClick={() => onRestart(who)}>{t(who === 'tb' ? 'restartTbBtn' : 'restartArmBtn')}</Btn>
            {conns[who].state === 'restarting' && <RestartProgress who={who} restart={conns[who].restart} />}
            {conns[who].state === 'failed' && <Notice tone="bad" className="w-full">{tb(conns[who].restart?.error) || t('restartFailed')}</Notice>}
          </section>
        ))}
      </div>

      {/* 3. Módulos */}
      <div role="tablist" aria-label={t('viewTbDiagnose')} className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-4 gap-4">
        {MODULES.map((m) => {
          const [tone, words] = summary(m);
          const Icon = m.icon;
          return (
            <button key={m.id} id={`tab-${m.id}`} type="button" role="tab" aria-selected={current.id === m.id} aria-controls="diag-module" className="module" onClick={() => setPicked(m.id)}>
              <span className={`module-mark ${MARK[tone]}`} aria-hidden="true"><Icon className="w-7 h-7" /></span>
              <span><span className="block text-[20px] font-semibold">{t(m.label)}</span><span className="block muted">{words}</span></span>
            </button>
          );
        })}
      </div>

      <div id="diag-module" role="tabpanel" aria-labelledby={`tab-${current.id}`} className="panel space-y-6">
        {current.chain && (
          <div>
            <h3 className="subhead mb-3">{t(current.id === 'nav' ? 'chainNav' : 'chainData')}</h3>
            <div className="chain">
              {current.chain.map((id, i) => (
                <React.Fragment key={id}>
                  {i > 0 && <span aria-hidden="true" className={`chain-link ${parts[current.chain[i - 1]] === 'ok' && parts[id] === 'ok' ? '' : 'chain-cut'}`} />}
                  <span className="chain-node"><State tone={TONE[parts[id]]}>{text(id).name}</State></span>
                </React.Fragment>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {current.parts.map((id) => {
            const { name, does, stops, steps } = text(id);
            const state = parts[id];
            const help = (
              <>
                <p><span className="muted">{t('affects')}</span> {stops}</p>
                <p className="font-semibold mt-3 mb-1">{t('whatToCheck')}</p>
                <ol className="steps-list">{steps.map((s) => <li key={s}>{s}</li>)}</ol>
              </>
            );
            return (
              <article key={`${current.id}-${id}`} className={`part ${state === 'bad' ? 'part-bad' : ''}`}>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <h3 className="text-[20px] font-semibold">{name}</h3>
                  <State tone={TONE[state]}>{t(`part_${state}`)}</State>
                </div>
                <p>{does}</p>
                {state === 'bad' ? <div>{help}</div> : state === 'wait'
                  ? <p className="muted">{t('waitingFor')} {NEEDS[id].filter((d) => parts[d] !== 'ok').map((d) => text(d).name).join(', ')}.</p>
                  : <Fold title={t('ifItFails')} className="-ml-1.5">{help}</Fold>}
                {/* o pedido de reinício passa pelo próprio servidor: com ele fora, o botão não adianta */}
                {!(id === 'server' && state === 'bad') && (state === 'bad' || (state === 'off' && id !== 'lidar') || id === 'server' || id === 'discovery') && ACTIONS[id] && <div>{action(id, state === 'bad' ? 'primary' : 'default')}</div>}
              </article>
            );
          })}
        </div>

        {current.id === 'nav' && checks && (
          <Fold title={t('navReadinessLabel')}>
            <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-2">
              {Object.entries(checks).map(([key, ok]) => {
                const label = t(`check_${key}`) === `check_${key}` ? key : t(`check_${key}`);
                return <li key={key}><State tone={ok ? 'ok' : 'off'} tip={key}><span className={ok ? '' : 'muted'}>{label}</span></State></li>;
              })}
            </ul>
          </Fold>
        )}
      </div>

      {/* 4. Ferramentas */}
      <Panel title={t('toolsTitle')}>
        <Row icon={Bot} title={t('diagArmTitle')} info={t('diagArmSub')}>
          <Btn busy={testing === 'arm'} disabled={testing !== null} onClick={() => test('arm', diagnoseArm)}>{t(testing === 'arm' ? 'testingConn' : 'btnAuditConn')}</Btn>
        </Row>
        {armDiag && (
          <div className="inset-card mb-4 space-y-3">
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <State tone={armDiag.online ? 'ok' : 'bad'}>Jetson {armDiag.ip}: {t(armDiag.online ? 'respondsPing' : 'noPing')}</State>
              {armDiag.checks.map(([label, ok]) => <State key={label} tone={ok ? 'ok' : 'bad'}>{t(label)}</State>)}
            </div>
            {armDiag.joints?.length > 0 && <p className="small">{t('armJointsNow')} {armDiag.joints.map((j) => `${Math.round(j)}°`).join('  ')}</p>}
          </div>
        )}
        <Row icon={Truck} title={t('diagTitle')} info={t('diagSub')}>
          <Btn busy={testing === 'tb'} disabled={testing !== null} onClick={() => test('tb', onDiagnose)}>{t(testing === 'tb' ? 'testingConn' : 'btnAuditConn')}</Btn>
        </Row>
        {tbDiag && (
          <div className="inset-card mb-4 space-y-3">
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <State tone={tbDiag.ping_ok ? 'ok' : 'bad'}>{tbDiag.tb_ip}: {t(tbDiag.ping_ok ? 'respondsPing' : 'noPing')}</State>
              <State tone={tbDiag.bridge_ok ? 'ok' : 'bad'}>{t('bridgeWord')} (Zenoh :7447): {t(tbDiag.bridge_ok ? 'connectedWord' : 'disconnected')}</State>
              <span className="small">{tbDiag.topics_count} {t('topicsFoundSuffix')}</span>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {Object.entries(tbDiag.key_topics || {}).map(([topic, present]) => (
                <State key={topic} tone={present ? 'ok' : 'bad'}><code className="small">{topic}</code></State>
              ))}
            </div>
          </div>
        )}
        <Row icon={RefreshCw} title={t('daemonTitle')} info={t('daemonText')}><Btn onClick={onRestartDaemon}>{t('btnRestartDaemon')}</Btn></Row>
      </Panel>
      <LogsPanel arm source={logSource} onSource={setLogSource} />
    </div>
  );
}
