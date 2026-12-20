import React, { useState, useEffect, useRef } from 'react';
import { ExternalLink, ScanSearch, VideoOff, Wind } from 'lucide-react';
import { Btn, Info, Panel, Row, State, Stream } from './ui';
import { CAN_COLOR, CanIcon, canKind, canLabel } from './cans';
import { useLanguage } from '../context/LanguageContext';
import { getJson, send } from '../utils/api';

const BOX_EVERY_MS = 200;

/* Caixa na cor da lata de maior confiança. O viewBox é o quadro original, então ela
   acompanha o vídeo em qualquer tamanho de tela. */
function DetectionBox({ found }) {
  const [w, h] = found.frame;
  const [x1, y1, x2, y2] = found.box;
  const color = CAN_COLOR[canKind(found.class)] || 'var(--warn)';
  const labelY = y1 > h / 10 ? y1 - h / 50 : Math.min(h - h / 50, y2 + h / 14); // sem espaço em cima, vai embaixo
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 w-full h-full" aria-hidden="true">
      <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill="none" stroke={color} strokeWidth={h / 100} rx={h / 120} />
      <text x={x1} y={labelY} fill={color} stroke="#0b141d" strokeWidth={h / 90} paintOrder="stroke" fontSize={h / 14} fontWeight="700">
        {Math.round(found.confidence * 100)}%
      </text>
    </svg>
  );
}

export default function CameraVisionPanel({
  streamUrl,
  cameraOnline,
  lastYolo,
  yoloConf = 0.60,
  onConfChange,
  armReady = true,
  pumpActive,
  yoloTestActive,
  onTogglePump,
  onToggleYoloTest,
  onRestartCamera,
  onStopCamera
}) {
  const { t } = useLanguage();
  const [streamError, setStreamError] = useState(false);
  const [streamKey, setStreamKey] = useState(0);
  const [streamHost, setStreamHost] = useState('localhost');
  const [restarting, setRestarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const retryTimers = useRef([]);
  const [found, setFound] = useState(null);
  const [conf, setConf] = useState(Math.round(yoloConf * 100));
  const confTimer = useRef(null);

  // Só segue o servidor quando ninguém está mexendo no controle.
  useEffect(() => {
    if (!confTimer.current) setConf(Math.round(yoloConf * 100));
  }, [yoloConf]);
  const changeConf = (value) => {
    setConf(value);
    onConfChange(value / 100);
    clearTimeout(confTimer.current);
    confTimer.current = setTimeout(async () => {
      await send('cell/mode', 'POST', { yolo_conf: value / 100 });
      confTimer.current = setTimeout(() => { confTimer.current = null; onConfChange(null); }, 2500);
    }, 150);
  };
  useEffect(() => () => clearTimeout(confTimer.current), []);

  useEffect(() => {
    if (!yoloTestActive || !cameraOnline) { setFound(null); return undefined; }
    let alive = true;
    let timer;
    const loop = async () => {
      const data = document.hidden ? null : await getJson('cobot/detection');
      if (!alive) return;
      setFound(data?.detection || null);
      timer = setTimeout(loop, BOX_EVERY_MS);
    };
    loop();
    return () => { alive = false; clearTimeout(timer); };
  }, [yoloTestActive, cameraOnline]);

  const rawUrl = streamUrl || `http://${streamHost}:8080/stream.mjpg`;
  const liveUrl = `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}t=${streamKey}`;

  const isFresh = Boolean(lastYolo && lastYolo.class && lastYolo.class !== 'none');

  useEffect(() => {
    setStreamHost(window.location.hostname || 'localhost');
    setStreamKey(Date.now());
  }, []);

  useEffect(() => {
    if (streamError && !restarting && !stopping && cameraOnline) {
      const interval = setInterval(() => {
        setStreamError(false); // sem isto a imagem nunca volta a ser tentada
        setStreamKey(Date.now());
      }, 3000);
      return () => clearInterval(interval);
    }
  }, [streamError, restarting, stopping, cameraOnline]);

  useEffect(() => {
    return () => {
      retryTimers.current.forEach(clearTimeout);
    };
  }, []);

  const handleStartOrRestart = async () => {
    setRestarting(true);
    setStopping(false);
    setStreamError(false);
    
    if (onRestartCamera) {
      try {
        await onRestartCamera();
      } catch (e) {
        console.warn("Error restarting camera:", e);
      }
    }
    
    const retryDelays = [7000, 10000, 13000, 16000];
    retryDelays.forEach((delay, i) => {
      const timer = setTimeout(() => {
        setStreamError(false);
        setStreamKey(Date.now());
        if (i === retryDelays.length - 1) {
          setRestarting(false);
        }
      }, delay);
      retryTimers.current.push(timer);
    });
  };

  const handleStop = async () => {
    retryTimers.current.forEach(t => clearTimeout(t));
    retryTimers.current = [];

    setStopping(true);
    setRestarting(false);
    
    if (onStopCamera) {
      try {
        await onStopCamera();
      } catch (e) {
        console.warn("Error stopping camera:", e);
      }
    }

    setTimeout(() => {
      setStreamError(true);
      setStopping(false);
    }, 2000);
  };

  const box = found && found.confidence * 100 >= conf ? found : null;
  const seen = box || (isFresh && lastYolo.confidence * 100 >= conf ? lastYolo : null);
  const isBusy = restarting || stopping;

  return (
    <Panel
      title={t('visionTitle')}
      aside={(
        <a href={rawUrl} target="_blank" rel="noopener noreferrer" className="info" aria-label={t('rawStream')} title={t('rawStream')}>
          <ExternalLink className="w-5 h-5" aria-hidden="true" />
        </a>
      )}
    >
      <div className="space-y-4">
        <div className="video">
          {isBusy ? (
            <p>{t('loading')}</p>
          ) : !streamError ? (
            <>
              <Stream
                src={liveUrl}
                alt={t('visionTitle')}
                onError={() => {
                  if (!restarting && !stopping) setStreamError(true);
                }}
              />
              {box && <DetectionBox found={box} />}
            </>
          ) : (
            <>
              <VideoOff className="w-12 h-12" aria-hidden="true" />
              <p>{cameraOnline ? t('reconnecting') : t('cameraOffline')}</p>
            </>
          )}
        </div>

        <div className="inset-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-3 text-[19px] font-semibold">
              {yoloTestActive && seen && <CanIcon kind={canKind(seen.class)} className="w-7 h-7" />}
              <span>
                {!yoloTestActive ? t('visionOff') : seen ? `${canLabel(t, seen.class)}, ${Math.round(seen.confidence * 100)}%` : t('noTinDetected')}
              </span>
            </p>
            <Btn
              icon={ScanSearch}
              kind={yoloTestActive ? 'default' : 'primary'}
              tip={!cameraOnline ? t('needCamera') : t('yoloTestText')}
              onClick={() => onToggleYoloTest(!yoloTestActive)}
              disabled={!cameraOnline || isBusy}
            >
              {yoloTestActive ? t('stopTestYolo') : t('testYolo')}
            </Btn>
          </div>
          <div className="mt-4">
            <span className="flex justify-between gap-3">
              <span className="font-semibold inline-flex items-center">{t('confTitle')}<Info text={t('confSub')} /></span>
              <span className="text-xl font-semibold">{conf}%</span>
            </span>
            <input type="range" aria-label={t('confTitle')} min="10" max="95" step="5" value={conf} onChange={(e) => changeConf(Number(e.target.value))} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Btn kind={cameraOnline ? 'default' : 'primary'} busy={restarting} onClick={handleStartOrRestart} disabled={isBusy}>
            {restarting ? t('loading') : cameraOnline ? t('restartCamera') : t('startCamera')}
          </Btn>
          {cameraOnline && <Btn busy={stopping} onClick={handleStop} disabled={isBusy}>{t('turnOffCamera')}</Btn>}
        </div>
      </div>

      <div className="mt-4" style={{ borderTop: '1px solid var(--line)' }}>
        <Row
          icon={Wind}
          title={t('pumpTitle')}
          info={t('pumpText')}
          state={<State tone={pumpActive ? 'ok' : 'off'}>{pumpActive ? t('onWord') : t('offWord')}</State>}
        >
          <Btn disabled={!armReady} tip={!armReady ? t('needArm') : null} onClick={() => onTogglePump(!pumpActive)}>{pumpActive ? t('turnOffPump') : t('turnOnPump')}</Btn>
        </Row>
      </div>
    </Panel>
  );
}
