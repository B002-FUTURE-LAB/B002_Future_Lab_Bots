import React, { useState, useEffect, useRef } from 'react';
import { send } from '../utils/api';
import NetworkStatusHeader from '../components/NetworkStatusHeader';
import CellControlPanel, { isCellCycleRunning } from '../components/CellControlPanel';
import CameraVisionPanel from '../components/CameraVisionPanel';
import TeachModePanel, { poseName } from '../components/TeachModePanel';
import TurtleBotDashboardTab, { readRobot, robotOnMap } from '../components/TurtleBotDashboardTab';
import HomePanel from '../components/HomePanel';
import NotificationToast from '../components/NotificationToast';
import PanicOverlayModal from '../components/PanicOverlayModal';
import DeliveryPanel from '../components/DeliveryPanel';
import DiagnosticsPanel from '../components/DiagnosticsPanel';
import PoseBackupsModal from '../components/PoseBackupsModal';
import { readConnections, RestartDialog } from '../components/connection';
import InterruptOverlayModal from '../components/InterruptOverlayModal';
import { Activity, Bot, Gamepad2, GraduationCap, Home, Link2, Lock, Map, SlidersHorizontal, Truck, XOctagon } from 'lucide-react';
import { Btn } from '../components/ui';
import { useLanguage } from '../context/LanguageContext';

// Menu lateral: cada tela reúne uma tarefa.
const MENU = [
  { views: [['home', 'viewHome', Home]] },
  {
    group: 'tabTurtleBotControl',
    views: [
      ['tb-drive', 'viewTbDrive', Gamepad2],
      ['tb-navigate', 'viewTbNavigate', Map],
      ['tb-missions', 'viewTbMissions', Truck]
    ]
  },
  {
    group: 'tabCellControl',
    views: [
      ['arm-operate', 'viewArmOperate', Bot],
      ['arm-teach', 'viewArmTeach', GraduationCap],
      ['arm-settings', 'viewArmSettings', SlidersHorizontal]
    ]
  },
  { group: 'groupBoth', views: [['delivery', 'integratedRealTitle', Link2]] },
  { group: 'groupHelp', views: [['tb-diagnose', 'viewTbDiagnose', Activity]] }
];
const VIEWS = MENU.flatMap((g) => g.views);

export default function Dashboard() {
  const { lang, t, tb } = useLanguage();
  const [view, setView] = useState('home'); // uma das chaves de VIEWS
  const [health, setHealth] = useState(null);
  const [cellStatus, setCellStatus] = useState(null);
  const [poses, setPoses] = useState(null);
  const [tbStatus, setTbStatus] = useState(null);
  const [tbNavReadiness, setTbNavReadiness] = useState(null);
  const [tbProcesses, setTbProcesses] = useState(null);
  const [amclStatus, setAmclStatus] = useState(null);
  const [navPoses, setNavPoses] = useState(null);
  const [notification, setNotification] = useState(null);
  const [serverOk, setServerOk] = useState(true);
  const [dialog, setDialog] = useState(null); // 'tb', 'arm' ou 'backups'
  const [liveConf, setLiveConf] = useState(null); // certeza na barra enquanto alguém mexe nela
  const fastBusy = useRef(false);
  const misses = useRef(0);

  // Estados Otimistas para Resposta Instantânea (0ms) nos Botões
  const [optimisticPump, setOptimisticPump] = useState(null);
  const [optimisticYoloTest, setOptimisticYoloTest] = useState(null);

  // A tela atual fica no endereço: recarregar ou voltar não perde o lugar.
  useEffect(() => {
    const sync = () => {
      const id = window.location.hash.slice(1);
      setView(VIEWS.some(([v]) => v === id) ? id : 'home');
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const go = (id) => {
    window.location.hash = id;
    window.scrollTo(0, 0);
  };

  const getApiBase = () => {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname || 'localhost';
      return `http://${host}:8000/api/v1`;
    }
    return 'http://localhost:8000/api/v1';
  };

  // Helper seguro para chamadas à API sem estourar erros de runtime unhandled
  const safeApiCall = async (url, options = {}, warningTitle = t('toastWarning')) => {
    try {
      const res = await fetch(url, options);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = tb(data.detail || data.message) || `HTTP Error ${res.status}`;
        setNotification({
          type: 'warning',
          title: warningTitle,
          message: msg
        });
        return { ok: false, data };
      }
      return { ok: true, data };
    } catch (e) {
      console.warn("Erro na requisição API:", e);
      setNotification({
        type: 'error',
        title: t('connFailedTitle'),
        message: t('connFailedMsg')
      });
      return { ok: false, data: null };
    }
  };

  const refreshFastStatus = async () => {
    // Com um robô fora do ar a leitura demora mais que o intervalo: não empilha pedidos.
    if (fastBusy.current) return;
    fastBusy.current = true;
    const apiBase = getApiBase();
    try {
      const [hRes, cRes, pRes, tbRes] = await Promise.all([
        fetch(`${apiBase}/health/`).catch(() => null),
        fetch(`${apiBase}/cell/status`).catch(() => null),
        fetch(`${apiBase}/cobot/poses`).catch(() => null),
        fetch(`${apiBase}/turtlebot/status`).catch(() => null),
      ]);

      misses.current = hRes || cRes || pRes || tbRes ? 0 : misses.current + 1;
      setServerOk(misses.current < 2);
      if (hRes && hRes.ok) setHealth(await hRes.json());
      if (cRes && cRes.ok) {
        const cData = await cRes.json();
        setCellStatus(cData);
        setOptimisticPump(null);
        setOptimisticYoloTest(null);
      }
      if (pRes && pRes.ok) setPoses(await pRes.json());
      if (tbRes && tbRes.ok) setTbStatus(await tbRes.json());
    } catch (err) {
      console.error("Erro ao atualizar status rápido:", err);
    } finally {
      fastBusy.current = false;
    }
  };

  const refreshPoses = async () => {
    const apiBase = getApiBase();
    try {
      const [amclRes, posesRes] = await Promise.all([
        fetch(`${apiBase}/turtlebot/amcl_status`).catch(() => null),
        fetch(`${apiBase}/turtlebot/nav_poses`).catch(() => null)
      ]);
      if (amclRes && amclRes.ok) setAmclStatus(await amclRes.json());
      if (posesRes && posesRes.ok) setNavPoses(await posesRes.json());
    } catch (e) {
      console.warn('Erro ao ler posições:', e);
    }
  };

  const refreshSlowStatus = async () => {
    const apiBase = getApiBase();
    try {
      const [navRes, procRes] = await Promise.all([
        fetch(`${apiBase}/turtlebot/nav_readiness`).catch(() => null),
        fetch(`${apiBase}/turtlebot/processes`).catch(() => null)
      ]);

      if (navRes && navRes.ok) setTbNavReadiness(await navRes.json());
      if (procRes && procRes.ok) setTbProcesses(await procRes.json());
    } catch (err) {
      console.error("Erro ao atualizar status lento:", err);
    }
  };

  // Atualização sob demanda depois de uma ação do operador.
  // refreshFastStatus e refreshSlowStatus são os dois laços de polling;
  // esta função dispara os dois de uma vez e é chamada no fim de cada handler.
  const refreshStatus = () => {
    refreshFastStatus();
    refreshSlowStatus();
  };

  useEffect(() => {
    refreshFastStatus();
    refreshSlowStatus();
    const intervalFast = setInterval(refreshFastStatus, 2000);
    const intervalSlow = setInterval(refreshSlowStatus, 10000);
    refreshPoses();
    const intervalPoses = setInterval(refreshPoses, 2000);
    return () => {
      clearInterval(intervalFast);
      clearInterval(intervalSlow);
      clearInterval(intervalPoses);
    };
  }, []);

  // Handlers Célula & Cobot
  const handleUpdateMode = async (payload) => {
    const apiBase = getApiBase();
    const modeObj = typeof payload === 'string' 
      ? { mode: payload, cooldown_sec: 5.0, yolo_conf: 0.60 } 
      : payload;
    await safeApiCall(`${apiBase}/cell/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(modeObj)
    }, t('modeConfigTitle'));
    refreshStatus();
  };

  const handleAutoStart = async (options) => {
    await safeApiCall(`${getApiBase()}/cell/auto/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options)
    }, t('autoTitle'));
    refreshStatus();
  };

  const handleAutoFinish = async () => {
    await safeApiCall(`${getApiBase()}/cell/auto/finish`, { method: 'POST' }, t('autoTitle'));
    refreshStatus();
  };

  const handleStartIntegratedReal = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(
      `${apiBase}/cell/integrated_real/start`,
      { method: 'POST' },
      t('integratedRealTitle')
    );
    if (ok) {
      setNotification({
        type: 'success',
        title: t('integratedRealStartedTitle'),
        message: tb(data.message)
      });
    }
    refreshStatus();
  };

  const handleConfirmIntegratedDetection = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(
      `${apiBase}/cell/integrated_real/confirm_detection`,
      { method: 'POST' },
      t('integratedRealConfirmationTitle')
    );
    if (ok) {
      setNotification({
        type: 'warning',
        title: t('integratedRealConfirmationTitle'),
        message: tb(data.message)
      });
    }
    refreshStatus();
  };

  const handleManualStartScan = async () => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cell/manual/start_scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ with_turtlebot: false })
    }, t('manualMoveScanTitle'));
    refreshStatus();
  };

  const handleManualAuthorizePick = async () => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cell/manual/authorize_pick`, { method: 'POST' });
    refreshStatus();
  };

  const handleManualAuthorizePlace = async () => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cell/manual/authorize_place`, { method: 'POST' });
    refreshStatus();
  };

  const handleConfirmInterrupt = async (shouldAbort) => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cell/interrupt/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ abort: Boolean(shouldAbort) })
    }, t('cellInterruptTitle'));
    refreshStatus();
  };

  const handleEmergencyStop = async () => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cell/stop`, { method: 'POST' }, t('emergencyStopTitle'));
    refreshStatus();
  };

  const handleResetPanic = async () => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cell/reset_panic`, { method: 'POST' });
    refreshStatus();
  };

  // O reinício do TurtleBot só responde quando o robô aceita o comando; o progresso vem do status.
  const handleRestart = async (who) => {
    setDialog(null);
    const path = who === 'tb' ? 'turtlebot/robot/restart_bringup' : 'health/restart_nano_hardware';
    const call = safeApiCall(`${getApiBase()}/${path}`, { method: 'POST' }, t(who === 'tb' ? 'restartTbBtn' : 'restartArmBtn'));
    setTimeout(refreshFastStatus, 400);
    await call;
    refreshStatus();
  };

  const handleTogglePump = async () => {
    const targetState = !Boolean(cellStatus?.pump_active);
    setOptimisticPump(targetState);
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cobot/pump`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ on: targetState })
    }, t('suctionPumpTitle'));
    refreshStatus();
  };

  const handleToggleYoloTest = async () => {
    const targetState = !Boolean(cellStatus?.yolo_test_active);
    setOptimisticYoloTest(targetState);
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cobot/yolo_test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: targetState, conf: cellStatus?.cell?.yolo_conf ?? 0.60 })
    });
    refreshStatus();
  };

  const handleRestartCamera = async () => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/health/restart_camera`, { method: 'POST' });
    refreshStatus();
  };

  const handleStopCamera = async () => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/health/stop_camera`, { method: 'POST' });
    refreshStatus();
  };

  const handleRelease = async (joint_id = null) => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cobot/teach/release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ joint_id })
    });
    refreshStatus();
  };

  const handleLock = async () => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cobot/teach/lock`, { method: 'POST' });
    refreshStatus();
  };

  const handleRecord = async (name) => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/cobot/teach/record/${name}`, { method: 'POST' }, `${t('recordPoseTitle')}: ${poseName(t, name)}`);
    if (ok) {
      setNotification({
        type: 'success',
        title: `${t('poseRecordedTitle')}: ${poseName(t, name)}`,
        message: t('poseRecordedMsg')
      });
    }
    refreshStatus();
  };

  // Com nome, as posições salvas também viram uma cópia que dá para recuperar depois.
  const handleSave = async (name) => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/cobot/teach/save`, { method: 'POST' }, t('saveCalibrationTitle'));
    let done = ok;
    if (ok) {
      const copy = name ? await send('cobot/pose_backups', 'POST', { name }) : null;
      done = !copy || copy.ok;
      setNotification({
        type: done ? 'success' : 'warning',
        title: t('calibrationSavedTitle'),
        message: !copy
          ? (lang === 'en' ? t('calibrationSavedMsg') : (data.message || t('calibrationSavedMsg')))
          : copy.ok ? `${t('savedAsMsg')} "${name}".` : `${t('savedNoNameMsg')} ${tb(copy.message) || t('connFailedMsg')}`
      });
    }
    refreshStatus();
    return done;
  };

  const handlePlayback = async (filename) => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cobot/teach/playback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename })
    });
    refreshStatus();
  };

  const handleClear = async () => {
    const apiBase = getApiBase();
    const { ok } = await safeApiCall(`${apiBase}/cobot/teach/clear`, { method: 'DELETE' });
    if (ok) {
      setNotification({
        type: 'warning',
        title: t('calibrationClearedTitle'),
        message: t('calibrationClearedMsg')
      });
    }
    await refreshStatus();
  };

  const handleMovePose = async (name) => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cobot/move/${name}`, { method: 'POST' }, `${t('moveToPoseTitle')}: ${poseName(t, name)}`);
    refreshStatus();
  };

  const handleMovePoseFail = async (name) => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/cobot/move/${name}`, { method: 'POST' }, `${t('moveToPoseTitle')}: ${poseName(t, name)}`);
    refreshStatus();
  };

  const handleLaunchRviz = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/health/launch_rviz`, { method: 'POST' }, t('rviz3DTitle'));
    if (ok) {
      setNotification({
        type: 'info',
        title: t('rviz3DStartedTitle'),
        message: lang === 'en' ? t('rviz3DStartedMsg') : (data.message || t('rviz3DStartedMsg'))
      });
    }
  };

  // Handlers TurtleBot 4
  const handleTbDock = async () => {
    const apiBase = getApiBase();
    setNotification({
      type: 'info',
      title: t('tbSendingDockTitle'),
      message: t('tbSendingDockMsg')
    });
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/dock`, { method: 'POST' }, t('tbDockTitle'));
    if (ok) {
      setNotification({
        type: 'success',
        title: t('tbDockDoneTitle'),
        message: (lang === 'en' ? t('tbDockSentMsg') : (data.message || t('tbDockSentMsg')))
      });
    }
    refreshStatus();
  };

  const handleTbUndock = async () => {
    const apiBase = getApiBase();
    setNotification({
      type: 'info',
      title: t('tbSendingUndockTitle'),
      message: t('tbSendingUndockMsg')
    });
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/undock`, { method: 'POST' }, t('tbUndockTitle'));
    if (ok) {
      setNotification({
        type: 'success',
        title: t('tbUndockDoneTitle'),
        message: (lang === 'en' ? t('tbUndockSentMsg') : (data.message || t('tbUndockSentMsg')))
      });
    }
    refreshStatus();
  };

  const handleTbLaunchLocalization = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/launch_localization`, { method: 'POST' }, t('tbLocTitle'));
    if (ok) {
      setNotification({
        type: 'success',
        title: t('tbLocStartedTitle'),
        message: lang === 'en' ? t('tbLocStartedMsg') : (data.message || t('tbLocStartedMsg'))
      });
    }
    refreshStatus();
  };

  const handleTbLaunchNav2 = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/launch_nav2`, { method: 'POST' }, t('tbNav2Title'));
    if (ok) {
      setNotification({
        type: 'success',
        title: t('tbNav2StartedTitle'),
        message: lang === 'en' ? t('tbNav2StartedMsg') : (data.message || t('tbNav2StartedMsg'))
      });
    }
    refreshStatus();
  };

  const handleTbLaunchViz = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/launch_viz`, { method: 'POST' }, t('tbRvizNav2Title'));
    if (ok) {
      setNotification({
        type: 'success',
        title: t('tbRvizNav2StartedTitle'),
        message: lang === 'en' ? t('tbRvizNav2StartedMsg') : (data.message || t('tbRvizNav2StartedMsg'))
      });
    }
  };

  const handleTbRestartDaemon = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/restart_daemon`, { method: 'POST' }, t('tbRestartDaemonTitle'));
    if (ok) {
      setNotification({
        type: 'success',
        title: t('tbRestartDaemonStartedTitle'),
        message: lang === 'en' ? t('tbRestartDaemonStartedMsg') : (data.message || t('tbRestartDaemonStartedMsg'))
      });
    }
    refreshStatus();
  };

  const handleTbStopLocalization = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/stop_localization`, { method: 'POST' }, t('tbStopLocTitle'));
    if (ok) {
      setNotification({
        type: 'info',
        title: t('tbStopLocStartedTitle'),
        message: lang === 'en' ? t('tbStopLocStartedMsg') : (data.message || t('tbStopLocStartedMsg'))
      });
    }
    refreshStatus();
  };

  const handleTbStopNav2 = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/stop_nav2`, { method: 'POST' }, t('tbStopNav2Title'));
    if (ok) {
      setNotification({
        type: 'info',
        title: t('tbStopNav2StartedTitle'),
        message: lang === 'en' ? t('tbStopNav2StartedMsg') : (data.message || t('tbStopNav2StartedMsg'))
      });
    }
    refreshStatus();
  };

  const handleTbStopViz = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/stop_viz`, { method: 'POST' }, t('tbStopRvizTitle'));
    if (ok) {
      setNotification({
        type: 'info',
        title: t('tbStopRvizStartedTitle'),
        message: lang === 'en' ? t('tbStopRvizStartedMsg') : (data.message || t('tbStopRvizStartedMsg'))
      });
    }
    refreshStatus();
  };

  const handleTbStopMissionManagerProcess = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/stop_mission_manager_process`, { method: 'POST' }, t('tbStopMMTitle'));
    if (ok) {
      setNotification({
        type: 'info',
        title: t('tbStopMMStartedTitle'),
        message: lang === 'en' ? t('tbStopMMStartedMsg') : (data.message || t('tbStopMMStartedMsg'))
      });
    }
    refreshStatus();
  };

  const handleTbLaunchMissionManager = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/launch_mission_manager`, { method: 'POST' }, t('tbMMTitle'));
    if (ok) {
      setNotification({
        type: 'success',
        title: t('tbMMStartedTitle'),
        message: lang === 'en' ? t('tbMMStartedMsg') : (data.message || t('tbMMStartedMsg'))
      });
    }
    refreshStatus();
  };

  const handleTbMissionTestStartDelivery = async (item) => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/mission_test/start_delivery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item })
    }, t('tbMissionSignalTitle'));
    if (ok) {
      setNotification({
        type: 'success',
        title: t('tbDeliveryStartedTitle'),
        message: tb(data.message)
      });
    }
    refreshStatus();
    return ok;
  };

  const handleTbMissionTestItemReleased = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/mission_test/item_released`, {
      method: 'POST'
    }, t('tbMissionSignalTitle'));
    if (ok) {
      setNotification({
        type: 'info',
        title: t('tbMissionSignalPublishedTitle'),
        message: tb(data.message)
      });
    }
    refreshStatus();
    return ok;
  };

  const handleTbTriggerRestock = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/trigger_restock`, { method: 'POST' }, t('tbRestockTitle'));
    if (ok) {
      setNotification({
        type: 'success',
        title: t('tbRestockStartedTitle'),
        message: lang === 'en' ? t('tbRestockStartedMsg') : (data.message || t('tbRestockStartedMsg'))
      });
    }
    refreshStatus();
  };

  const [tbDiag, setTbDiag] = useState(null);

  const handleTbTriggerFailure = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/trigger_failure`, { method: 'POST' }, t('tbFailureTitle'));
    if (ok) {
      setNotification({
        type: 'success',
        title: t('tbFailureStartedTitle'),
        message: lang === 'en' ? t('tbFailureStartedMsg') : (data.message || t('tbFailureStartedMsg'))
      });
    }
    refreshStatus();
  };

  const handleStopMission = async () => {
    const { ok, data } = await safeApiCall(`${getApiBase()}/turtlebot/stop`, { method: 'POST' }, t('stopMissionBtn'));
    if (ok) {
      const stopped = data.status === 'success';
      setNotification({
        type: stopped ? 'success' : 'error',
        title: t(stopped ? 'tbStopped' : 'tbStopUnsure'),
        message: t(!stopped ? 'tbStopUnsureMsg' : data.delivery_ended ? 'tbStoppedDelivery' : 'tbStoppedMsg')
      });
    }
    refreshStatus();
  };

  const handleTbDiagnose = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/diagnose`, { method: 'GET' }, t('tbDiagnoseTitle'));
    if (ok) {
      setTbDiag(data);
      setNotification({
        type: data.ping_ok ? 'success' : 'warning',
        title: t('tbDiagnoseStartedTitle'),
        message: `${data.tb_ip}: ${data.ping_ok ? t('respondsPing') : t('noPing')}. ${data.topics_count} ${t('topicsFoundSuffix')}.`
      });
    }
  };

  const handleTbLaunchIntegrated3D = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/launch_integrated_3d`, { method: 'POST' }, t('tbViz3DTitle'));
    if (ok) {
      setNotification({
        type: 'success',
        title: t('tbViz3DStartedTitle'),
        message: lang === 'en' ? t('tbViz3DStartedMsg') : (data.message || t('tbViz3DStartedMsg'))
      });
    }
  };

  const handleTbTeleop = async (linear_x, angular_z) => {
    const apiBase = getApiBase();
    await safeApiCall(`${apiBase}/turtlebot/teleop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ linear_x, angular_z })
    });
  };

  const handleTbStartOakdCamera = async () => {
    const apiBase = getApiBase();
    const { ok, data } = await safeApiCall(`${apiBase}/turtlebot/start_oakd_camera`, { method: 'POST' }, t('tbOakdCameraTitle'));
    if (ok) {
      setNotification({
        type: 'success',
        title: t('tbOakdCameraStartedTitle'),
        message: lang === 'en' ? t('tbOakdCameraStartedMsg') : (data.message || t('tbOakdCameraStartedMsg'))
      });
    }
  };

  // Valores Finais (Considera o Estado Otimista Instantâneo se Presente)
  const currentPumpActive = optimisticPump !== null ? optimisticPump : Boolean(cellStatus?.pump_active);
  const currentYoloTestActive = optimisticYoloTest !== null ? optimisticYoloTest : Boolean(cellStatus?.yolo_test_active);

  const conns = readConnections({ serverOk, health, cellStatus, tbStatus });
  const bothOn = conns.tb.state === 'ok' && conns.arm.state === 'ok';

  // Avisa quando um robô volta de um reinício pedido aqui.
  const previous = useRef({});
  useEffect(() => {
    if (previous.current.tb === 'restarting' && conns.tb.state === 'ok') {
      setNotification(tbStatus?.is_docked === false
        ? { type: 'warning', title: t('tbBackTitle'), message: t('tbBackNotDocked') }
        : { type: 'success', title: t('tbBackTitle'), message: t('tbBackMsg') });
    }
    if (previous.current.arm === 'restarting' && conns.arm.state === 'ok') {
      setNotification({ type: 'success', title: t('armBackTitle'), message: t('armBackMsg') });
    }
    previous.current = { tb: conns.tb.state, arm: conns.arm.state };
  }, [conns.tb.state, conns.arm.state]);

  const cameraPanel = (
    <CameraVisionPanel
      streamUrl={health?.devices?.jetson_nano?.camera_stream_url}
      cameraOnline={Boolean(health?.devices?.jetson_nano?.camera_stream_online)}
      lastYolo={cellStatus?.last_yolo}
      armReady={conns.arm.state === 'ok'}
      yoloConf={cellStatus?.cell?.yolo_conf ?? 0.60}
      onConfChange={setLiveConf}
      pumpActive={currentPumpActive}
      yoloTestActive={currentYoloTestActive}
      onTogglePump={handleTogglePump}
      onToggleYoloTest={handleToggleYoloTest}
      onRestartCamera={handleRestartCamera}
      onStopCamera={handleStopCamera}
    />
  );

  const missionInfo = tbStatus?.mission;
  const delivering = cellStatus?.cell?.integrated_real?.active === true || cellStatus?.cell?.handshake?.active === true;
  // Sem saber se há missão, o botão continua disponível.
  const missionUnknown = tbStatus == null || (tbProcesses?.mission_manager?.running === true && missionInfo?.known !== true);
  const missionOn = delivering || missionInfo?.active === true || missionUnknown;
  const showStopMission = missionOn || view === 'delivery' || (view.startsWith('tb-') && view !== 'tb-diagnose');

  const robot = readRobot(tbStatus, tbNavReadiness, t);
  const mapRobot = robotOnMap(robot, amclStatus, navPoses);
  const diagnose = () => go('tb-diagnose');

  return (
    <div className="min-h-screen lg:flex">
      {(dialog === 'tb' || dialog === 'arm') && (
        <RestartDialog
          who={dialog}
          docked={robot.docked}
          armBusy={isCellCycleRunning(cellStatus?.cell) || cellStatus?.cell?.auto_running === true}
          onConfirm={() => handleRestart(dialog)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'backups' && (
        <PoseBackupsModal
          poseName={poseName}
          canRestore={!isCellCycleRunning(cellStatus?.cell) && cellStatus?.cell?.auto_running !== true && (poses?.playback_status || 'idle') === 'idle'}
          onClose={() => setDialog(null)}
          onRestored={refreshStatus}
        />
      )}
      <PanicOverlayModal
        isLocked={Boolean(cellStatus?.cell?.panic_locked)}
        onResetPanic={handleResetPanic}
      />
      <InterruptOverlayModal
        isInterrupted={cellStatus?.cell?.paused ?? cellStatus?.cell?.status === 'interrupted_paused'}
        onConfirmInterrupt={handleConfirmInterrupt}
      />
      <NotificationToast
        notification={notification}
        onClose={() => setNotification(null)}
      />

      <aside className="lg:w-[264px] lg:flex-none lg:h-screen lg:sticky lg:top-0 lg:overflow-y-auto px-3 py-4 lg:py-3 flex flex-col gap-3" style={{ background: 'var(--side)' }}>
        <div className="px-3.5">
          <h1 className="text-2xl font-bold leading-tight">{t('systemTitle')}</h1>
        </div>
        <nav className="flex flex-col gap-2 lg:flex-1">
          {MENU.map(({ group, views }) => (
            <div key={views[0][0]}>
              {group && <h2 className="small muted px-3.5 mb-1 hidden lg:block">{t(group)}</h2>}
              <div className="flex flex-wrap lg:flex-col gap-1">
                {views.map(([id, label, Icon]) => (
                  <div key={id} className="lg:w-full">
                    <button type="button" className="side-link" aria-current={view === id ? 'page' : undefined} onClick={() => go(id)}>
                      <Icon className="w-6 h-6 flex-none" aria-hidden="true" />
                      {t(label)}
                      {id === 'delivery' && !bothOn && <Lock className="w-5 h-5 ml-auto flex-none" aria-label={t('lockedWord')} />}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <NetworkStatusHeader healthData={health} conns={conns} tbStatus={tbStatus} checks={tbNavReadiness?.checks} />
      </aside>

      <main className="flex-1 min-w-0 px-4 md:px-8 pb-16">
        <div className="sticky top-0 z-40 py-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-2" style={{ background: 'var(--bg)' }}>
          <p className="text-[30px] font-bold leading-tight">{t(VIEWS.find(([id]) => id === view)[1])}</p>
          {showStopMission && <Btn kind="stop" icon={XOctagon} disabled={!missionOn} onClick={handleStopMission} tip={t(missionOn ? 'stopMissionInfo' : 'noMissionToStop')}>{t('stopMissionBtn')}</Btn>}
        </div>

        {view === 'home' && (
          <HomePanel
            go={go}
            robot={robot}
            cellState={cellStatus?.cell}
            conns={conns}
            navLabel={robot.navLabel}
            navPoses={navPoses}
            mapRobot={mapRobot}
          />
        )}

      {/* Todas as telas continuam montadas: trocar de tela não perde formulário nem registro. */}
      {view === 'delivery' && (
        <DeliveryPanel
          go={go}
          conns={conns}
          cellState={cellStatus?.cell}
          cameraOnline={Boolean(health?.devices?.jetson_nano?.camera_stream_online)}
          readiness={tbNavReadiness}
          processes={tbProcesses}
          robot={robot}
          navPoses={navPoses}
          mapRobot={mapRobot}
          camera={cameraPanel}
          onStart={handleStartIntegratedReal}
          turtleStreaming={tbStatus?.oakd_streaming === true}
          onStartTurtleCamera={handleTbStartOakdCamera}
          onConfirm={handleConfirmIntegratedDetection}
          onRestart={setDialog}
        />
      )}

      <div className={view.startsWith('arm-') ? '' : 'hidden'}>
        <CellControlPanel
          view={view}
          aside={view === 'arm-operate' ? cameraPanel : null}
          conn={conns.arm}
          cellState={cellStatus?.cell}
          minConf={liveConf ?? cellStatus?.cell?.yolo_conf ?? 0.60}
          onUpdateMode={handleUpdateMode}
          onAutoStart={handleAutoStart}
          onAutoFinish={handleAutoFinish}
          onManualStartScan={handleManualStartScan}
          onManualAuthorizePick={handleManualAuthorizePick}
          onManualAuthorizePlace={handleManualAuthorizePlace}
          onEmergencyStop={handleEmergencyStop}
          onRestartArm={() => setDialog('arm')}
          onDiagnose={diagnose}
        />

        <div className={view === 'arm-teach' ? '' : 'hidden'}>
          <TeachModePanel
            cellState={cellStatus?.cell}
            posesData={poses}
            onRelease={handleRelease}
            onLock={handleLock}
            onRecord={handleRecord}
            onSave={handleSave}
            onPlayback={handlePlayback}
            onClear={handleClear}
            onOpenBackups={() => setDialog('backups')}
            conn={conns.arm}
            onRestart={() => setDialog('arm')}
            onDiagnose={diagnose}
            onMovePose={handleMovePose}
            onMovePoseFail={handleMovePoseFail}
            onLaunchRviz={handleLaunchRviz}
          />
        </div>
      </div>

      <DiagnosticsPanel
        visible={view === 'tb-diagnose'}
        go={go}
        serverOk={serverOk}
        conns={conns}
        health={health}
        tbStatus={tbStatus}
        cellStatus={cellStatus}
        poses={poses}
        readiness={tbNavReadiness}
        processes={tbProcesses}
        amclStatus={amclStatus}
        tbDiag={tbDiag}
        onDiagnose={handleTbDiagnose}
        onRestartDaemon={handleTbRestartDaemon}
        onRestart={setDialog}
        onOpenBackups={() => setDialog('backups')}
        notify={setNotification}
      />

      <div className={view.startsWith('tb-') && view !== 'tb-diagnose' ? '' : 'hidden'}>
        <TurtleBotDashboardTab
          view={view}
          go={go}
          robot={robot}
          conn={conns.tb}
          onRestart={() => setDialog('tb')}
          navPoses={navPoses}
          amclStatus={amclStatus}
          refreshPoses={refreshPoses}
          tbStatus={tbStatus}
          tbNavReadiness={tbNavReadiness}
          tbProcesses={tbProcesses}
          onDock={handleTbDock}
          onUndock={handleTbUndock}
          onLaunchLocalization={handleTbLaunchLocalization}
          onLaunchNav2={handleTbLaunchNav2}
          onLaunchViz={handleTbLaunchViz}
          onLaunchMissionManager={handleTbLaunchMissionManager}
          onMissionTestStartDelivery={handleTbMissionTestStartDelivery}
          onMissionTestItemReleased={handleTbMissionTestItemReleased}
          onTriggerFailure={handleTbTriggerFailure}
          onTriggerRestock={handleTbTriggerRestock}
          onLaunchIntegrated3D={handleTbLaunchIntegrated3D}
          onTeleop={handleTbTeleop}
          onStartOakdCamera={handleTbStartOakdCamera}
          onStopLocalization={handleTbStopLocalization}
          onStopNav2={handleTbStopNav2}
          onStopViz={handleTbStopViz}
          onStopMissionManagerProcess={handleTbStopMissionManagerProcess}
        />
      </div>
      </main>
    </div>
  );
}
