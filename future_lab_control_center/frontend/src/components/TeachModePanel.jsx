import React, { useState } from 'react';
import { Box, CheckCircle2, CircleDashed, History, Play, Save, Unlock } from 'lucide-react';
import { Btn, Notice, Panel, Row, Tip } from './ui';
import { ArmFigure } from './figures';
import { Gate } from './connection';
import { useLanguage } from '../context/LanguageContext';
import { formatDate } from '../utils/api';

// Nome legível da pose; o identificador técnico continua visível ao lado.
export const poseName = (t, name) => {
  const key = `pose_${name}`;
  return t(key) === key ? name : t(key);
};

export default function TeachModePanel({ cellState, posesData, onRelease, onLock, onRecord, onSave, onPlayback, onClear, onOpenBackups, conn, onRestart, onDiagnose, onMovePose, onMovePoseFail, onLaunchRviz }) {
  const { t, lang } = useLanguage();
  const [selectedPose, setSelectedPose] = useState('home');
  const [loading, setLoading] = useState(false);
  const [copyName, setCopyName] = useState('');

  const isAutoRunning = Boolean(cellState?.auto_running);

  const posesList = posesData?.poses || [
    { name: 'home', recorded: false },
    { name: 'scan', recorded: false },
    { name: 'pick_approach', recorded: false },
    { name: 'pick', recorded: false },
    { name: 'place_approach', recorded: false },
    { name: 'place', recorded: false }
  ];

  const armReady = conn.state === 'ok';
  const playbackStatus = posesData?.playback_status || 'idle';

  const handleAction = async (actionFn, ...args) => {
    if (isAutoRunning) return;
    setLoading(true);
    try {
      await actionFn(...args);
    } finally {
      setLoading(false);
    }
  };

  const locked = loading || isAutoRunning;

  return (
    <div className="space-y-6">
      {isAutoRunning && <Notice tone="warn">{t('autoModeLockedBanner')}</Notice>}

      <Gate who="arm" conn={conn} onRestart={onRestart} onDiagnose={onDiagnose}>
      <Panel
        title={t('teachPanelTitle')}
        info={t('teachPanelSub')}
        aside={(
          <div className="flex flex-wrap gap-3">
            <Btn kind="caution" icon={Unlock} tip={t('motorsText')} onClick={() => handleAction(onRelease)} disabled={locked}>{t('releaseMotors')}</Btn>
            <Btn tip={t('lockText')} onClick={() => handleAction(onLock)} disabled={locked}>{t('lockMotors')}</Btn>
          </div>
        )}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {posesList.map((p) => (
            <div key={p.name} className={`tile !gap-2 ${selectedPose === p.name ? 'tile-on' : ''}`}>
              <div className="w-full max-w-[230px] mx-auto" style={{ '--panel': 'var(--inset)' }}>
                <ArmFigure pose={p.name} dim={!p.recorded} label={poseName(t, p.name)} />
              </div>
              <div className="w-full flex items-center justify-between gap-2">
                <h3 className="tile-title">{poseName(t, p.name)}</h3>
                <Tip text={p.recorded ? `${t('recordedBadge')} (${p.name})\n${p.joints ? `${t('thJoints')}: ${p.joints.map((v) => v.toFixed(2)).join('  ')}` : ''}` : t('pendingBadge')}>
                  <span tabIndex={0} aria-label={p.recorded ? t('recordedBadge') : t('pendingBadge')}>
                    {p.recorded
                      ? <CheckCircle2 className="w-6 h-6" style={{ color: 'var(--ok)' }} aria-hidden="true" />
                      : <CircleDashed className="w-6 h-6" style={{ color: 'var(--warn)' }} aria-hidden="true" />}
                  </span>
                </Tip>
              </div>
              <div className="w-full grid grid-cols-2 gap-3 mt-1">
                <Btn
                  className="w-full !px-2"
                  tip={t('goInfo')}
                  onClick={() => {
                    if (!p.recorded) {
                      if (onMovePoseFail) onMovePoseFail(p.name);
                    } else {
                      handleAction(onMovePose, p.name);
                    }
                  }}
                  disabled={locked}
                >
                  {t('goBtn')}
                </Btn>
                <Btn
                  className="w-full !px-2"
                  tip={t('recordInfo')}
                  onClick={() => {
                    setSelectedPose(p.name);
                    handleAction(onRecord, p.name);
                  }}
                  disabled={locked}
                >
                  {t('recordBtn')}
                </Btn>
              </div>
            </div>
          ))}
        </div>
      </Panel>
      </Gate>

      <Panel>
        <Row icon={Save} title={t('saveTitle')} info={`${t('saveText')}\n${t('lastRecordSaved')} ${formatDate(posesData?.last_saved_iso, lang) || posesData?.last_saved || '—'}`}>
          <form
            className="flex flex-wrap items-center gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              handleAction(async () => { if (await onSave(copyName.trim())) setCopyName(''); });
            }}
          >
            <input className="field !w-[300px] max-w-full" maxLength={60} value={copyName} aria-label={t('saveNameLabel')} placeholder={t('saveNameLabel')} onChange={(e) => setCopyName(e.target.value)} />
            <Btn type="submit" kind="primary" disabled={locked}>{t('saveToDiskBtn')}</Btn>
          </form>
        </Row>
        <Row icon={Play} title={t('playbackTitle')} info={t('playbackText')} moves={t('movesArm')}>
          <Btn onClick={() => handleAction(onPlayback)} disabled={locked || !armReady} tip={!armReady ? t('needArm') : null}>
            {playbackStatus === 'running' ? t('playbackPause') : playbackStatus === 'paused' ? t('playbackResume') : t('playbackTestBtn')}
          </Btn>
        </Row>
        <Row icon={History} title={t('backupTitle')} info={t('backupText')}>
          <Btn onClick={onOpenBackups}>{t('openBackups')}</Btn>
          <Btn kind="caution" onClick={() => window.confirm(t('confirmClear')) && handleAction(onClear)} disabled={locked}>{t('clearPosesBtn')}</Btn>
        </Row>
        {onLaunchRviz && (
          <Row icon={Box} title={t('armRvizTitle')} info={t('armRvizText')}>
            <Btn onClick={() => handleAction(onLaunchRviz)} disabled={locked}>{t('openRviz')}</Btn>
          </Row>
        )}
      </Panel>
    </div>
  );
}
