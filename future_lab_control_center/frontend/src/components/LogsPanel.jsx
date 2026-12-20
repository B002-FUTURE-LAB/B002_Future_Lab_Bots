import React, { useEffect, useRef, useState } from 'react';
import { Btn, Fold } from './ui';
import { useLanguage } from '../context/LanguageContext';
import { getJson } from '../utils/api';

const SOURCES = [
  ['localization', 'logLoc'],
  ['nav2', 'logNav'],
  ['mission', 'logMission'],
  ['viz', 'logRviz']
];
const ARM_SOURCES = [['arm', 'logArm'], ['arm_vision', 'logArmVision']];

// Os programas ROS colorem o terminal com códigos ANSI, que aqui viram lixo visual.
const clean = (line) => line.replace(/\x1b?\[[0-9;]*m/g, '').replace(/\x1b/g, '')
  .replace(/^\d{4}-\d\d-\d\dT[\d:]{8}Z/, (utc) => new Date(utc).toLocaleString('pt-BR'));
const tone = (line) => {
  if (/ERROR|Failed|Aborting/.test(line)) return '#ffb4ab';
  return line.includes('WARN') ? '#f2cf7e' : undefined;
};

/* Registros técnicos, fechados até alguém precisar; só são lidos enquanto abertos. */
export default function LogsPanel({ source, onSource, arm = false }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [logs, setLogs] = useState([]);
  const current = useRef(source);
  current.current = source;

  const load = async () => {
    const data = await getJson(`${source.startsWith('arm') ? 'cobot' : 'turtlebot'}/logs?source=${source}`);
    if (current.current === source) setLogs(data?.logs || []); // a resposta da aba anterior pode chegar depois
  };
  useEffect(() => {
    if (!open) return undefined;
    setLogs([`${t('loadingLogsFrom')} '${source}'...`]);
    load();
    const timer = setInterval(load, 2500);
    return () => clearInterval(timer);
  }, [source, open]);

  return (
    <Fold className="panel !py-3" title={t('terminalLogsTitle')} onToggle={setOpen}>
      <div className="space-y-3 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap" role="group" aria-label={t('terminalLogsTitle')}>
            {(arm ? [...ARM_SOURCES, ...SOURCES] : SOURCES).map(([id, label]) => (
              <button key={id} type="button" className="chip" aria-pressed={source === id} onClick={() => onSource(id)}>{t(label)}</button>
            ))}
          </div>
          <Btn onClick={load}>{t('btnRefresh')}</Btn>
        </div>
        <div className="mono terminal">
          {logs.length
            ? logs.map((line, i) => <div key={i} className="whitespace-pre-wrap break-words" style={{ color: tone(line) }}>{clean(line)}</div>)
            : <p>{t('noLogsRecorded')}</p>}
        </div>
      </div>
    </Fold>
  );
}
