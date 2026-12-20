import React from 'react';
import { Bot, Gamepad2, Link2, Lock, Stethoscope, Truck } from 'lucide-react';
import { Moves, Notice, Panel, Info } from './ui';
import { ArmFigure, Battery, DockFigure } from './figures';
import LabMap from './LabMap';
import { ConnState, RestartProgress } from './connection';
import { armCan, armPose, cellStatusLabel } from './CellControlPanel';
import { useLanguage } from '../context/LanguageContext';

/* Primeira tela: onde está cada robô e o que dá para fazer agora. */
export default function HomePanel({ go, robot, cellState, conns, navLabel, navPoses, mapRobot }) {
  const { t } = useLanguage();
  const { docked, battery, charging } = robot;
  const autoOn = cellState?.auto_running === true;

  const armOnline = conns.arm.state === 'ok';
  const bothOn = armOnline && conns.tb.state === 'ok';

  const actions = [
    ['delivery', bothOn ? Link2 : Lock, 'integratedRealTitle', bothOn ? 'homeDeliveryInfo' : 'homeDeliveryLocked'],
    ['tb-drive', Gamepad2, 'homeDrive', 'homeDriveInfo'],
    ['tb-missions', Truck, 'homeMission', 'homeMissionInfo'],
    ['arm-operate', Bot, 'homeArm', 'homeArmInfo'],
    ['tb-diagnose', Stethoscope, 'homeDiagnose', 'homeDiagnoseInfo']
  ];

  return (
    <div className="space-y-6">
      {autoOn && (
        <Notice tone="warn">
          <span className="font-semibold inline-flex items-center">{t('autoOnWarning')}<Info text={t('autoOnWarningInfo')} /></span>
        </Notice>
      )}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] gap-6 items-start">
        <Panel title={t('mapTitle')} info={mapRobot ? t('mapInfo') : t('mapUnknownInfo')}>
          <LabMap poses={navPoses} t={t} robot={mapRobot} />
        </Panel>

        <div className="space-y-6 min-w-0">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Panel title={t('turtlebot4')} aside={<ConnState conn={conns.tb} />}>
              <DockFigure docked={docked} charging={charging} label={docked == null ? t('noTelemetry') : docked ? t('dockedRec') : t('undockedField')} />
              <div className="flex items-center justify-between gap-3 mt-4">
                <p className="big">{docked == null ? t('noTelemetry') : docked ? t('dockedRec') : t('undockedField')}</p>
                <span className="flex items-center gap-3 big"><Battery pct={battery} charging={charging} />{battery == null ? '—' : `${battery}%`}</span>
              </div>
              <p className="muted mt-1">{t('nav2Status')}: {navLabel}</p>
              {conns.tb.state === 'restarting' && <div className="mt-4"><RestartProgress who="tb" restart={conns.tb.restart} /></div>}
            </Panel>
            <Panel title={t('tabCellControl')} aside={<ConnState conn={conns.arm} />}>
              <div className="max-w-[270px] mx-auto"><ArmFigure pose={armPose(cellState)} can={armCan(cellState)} dim={!armOnline} label={cellStatusLabel(t, cellState)} /></div>
              <p className="big mt-3 first-letter:uppercase">{armOnline ? cellStatusLabel(t, cellState) : t('armOffline')}</p>
              {conns.arm.state === 'restarting' && <div className="mt-4"><RestartProgress who="arm" restart={conns.arm.restart} /></div>}
              {autoOn && <div className="mt-2"><Moves>{t('autoTitle')}</Moves></div>}
            </Panel>
          </div>

          <Panel title={t('homeQuestion')}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {actions.map(([id, Icon, label, info]) => (
                <button key={id} type="button" className={`choice ${id === 'delivery' ? 'sm:col-span-2' : ''}`} onClick={() => go(id)}>
                  <Icon className="w-8 h-8 flex-none" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                  <span>
                    {t(label)}
                    <span className="block small muted font-normal">{t(info)}</span>
                  </span>
                </button>
              ))}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
