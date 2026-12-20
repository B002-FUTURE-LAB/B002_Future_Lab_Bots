import React, { useState } from 'react';
import { Btn } from './ui';
import { useLanguage } from '../context/LanguageContext';

export default function PanicOverlayModal({ isLocked, onResetPanic }) {
  const { t } = useLanguage();
  const [resetting, setResetting] = useState(false);

  if (!isLocked) return null;

  const handleReset = async () => {
    setResetting(true);
    try {
      await onResetPanic();
    } finally {
      setTimeout(() => setResetting(false), 4000);
    }
  };

  return (
    <div className="overlay">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="panic-title">
        <h2 id="panic-title" className="font-semibold">{t('panicOverlayTitle')}</h2>
        <p className="muted mt-1">{t('panicOverlaySubtitle')}</p>

        <ul className="list-disc pl-5 my-4">
          <li>{t('panicPumpLabel')}</li>
          <li>{t('panicCameraLabel')}</li>
          <li>{t('panicMotorsLabel')}</li>
          <li>{t('panicYoloLabel')}</li>
        </ul>

        <p className="mb-5">{t('panicAlertDesc')}</p>
        <Btn kind="stop" busy={resetting} onClick={handleReset} disabled={resetting}>
          {resetting ? t('resettingPanicLoading') : t('btnRestartPanic')}
        </Btn>
      </div>
    </div>
  );
}
