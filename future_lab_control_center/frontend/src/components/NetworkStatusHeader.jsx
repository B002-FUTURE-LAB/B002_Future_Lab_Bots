import React from 'react';
import { Languages, WifiOff } from 'lucide-react';
import { State } from './ui';
import { useLanguage } from '../context/LanguageContext';
import { lidarState } from '../utils/diagnostics';

/* Conexões do laboratório e troca de idioma, no rodapé do menu lateral. */
export default function NetworkStatusHeader({ healthData, conns, tbStatus, checks }) {
  const { lang, toggleLanguage, t } = useLanguage();

  const link = (label, state, hint) => (
    <li key={label} className="flex gap-2">
      <State tone={healthData ? state : 'off'} tip={hint}>{label}</State>
      {healthData && state === 'bad' && <WifiOff className="w-5 h-5 mt-0.5 flex-none" style={{ color: 'var(--bad)' }} role="img" aria-label={t('offShort')} />}
    </li>
  );
  const is = (value) => (value ? 'ok' : 'bad');
  const robot = (conn) => (conn.state === 'restarting' ? 'warn' : is(conn.state === 'ok'));
  const lidar = lidarState(tbStatus, checks);

  return (
    <div className="px-3.5">
      <div className="hidden lg:block">
        <h2 className="small muted">{t('connectionsTitle')}</h2>
        <ul className="flex flex-wrap gap-x-4">
          {link(t('pcHostLabel'), is(healthData?.devices?.host_pc?.online))}
          {link(t('nanoCobotLabel'), robot(conns.arm))}
        </ul>
        <h3 className="small muted mt-1.5">{t('turtlebot4')}: {t('tbNavGroup')}</h3>
        <ul>{link('Create 3', robot(conns.tb))}</ul>
        <h3 className="small muted mt-1.5">{t('turtlebot4')}: {t('tbSenseGroup')}</h3>
        <ul className="flex flex-wrap gap-x-4">
          {link('Lidar', lidar, lidar === 'off' ? t('lidarOffTip') : null)}
          {link(t('cameraWord'), tbStatus?.oakd_streaming ? 'ok' : 'off', tbStatus?.oakd_streaming ? null : t('tbCamOffTip'))}
        </ul>
      </div>
      <button type="button" onClick={() => toggleLanguage()} className="lg:mt-2 -ml-2 px-2 min-h-[44px] flex items-center gap-2 muted hover:text-white">
        <Languages className="w-5 h-5" aria-hidden="true" />
        {lang === 'pt' ? 'English' : 'Português'}
      </button>
    </div>
  );
}
