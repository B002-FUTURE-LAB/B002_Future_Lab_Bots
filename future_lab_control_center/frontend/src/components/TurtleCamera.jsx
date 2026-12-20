import React, { useState } from 'react';
import { VideoOff } from 'lucide-react';
import { Btn, Panel, Stream } from './ui';
import { useLanguage } from '../context/LanguageContext';

/* Câmera do TurtleBot. Com `active` falso o vídeo não é pedido ao servidor. */
export default function TurtleCamera({ streaming, active = true, onStart, children }) {
  const { t } = useLanguage();
  const [streamKey, setStreamKey] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';

  const start = async () => {
    setBusy(true);
    try { await onStart(); } finally {
      setStreamKey(Date.now());
      setBusy(false);
    }
  };

  return (
    <Panel title={t('oakdTitle')}>
      <div className="space-y-4">
        <div className="video">
          {streaming && active ? (
            <Stream src={`http://${host}:8000/api/v1/turtlebot/oakd_stream?t=${streamKey}`} alt={t('oakdStreamAlt')} />
          ) : (
            <>
              <VideoOff className="w-12 h-12" aria-hidden="true" />
              <p>{t('oakdDisconnected')}</p>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          <Btn kind={streaming ? 'default' : 'primary'} busy={busy} disabled={busy} tip={streaming ? t('restartOakdTitle') : null} onClick={start}>
            {t(streaming ? 'btnRestartOakd' : 'btnStartOakd')}
          </Btn>
          {children}
        </div>
      </div>
    </Panel>
  );
}
