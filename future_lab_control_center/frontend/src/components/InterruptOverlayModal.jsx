import React from 'react';
import { Btn } from './ui';
import { useLanguage } from '../context/LanguageContext';

export default function InterruptOverlayModal({ isInterrupted, onConfirmInterrupt }) {
  const { t } = useLanguage();
  if (!isInterrupted) return null;

  return (
    <div className="overlay">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="interrupt-title">
        <h2 id="interrupt-title" className="font-semibold">{t('interruptOverlayTitle')}</h2>
        <p className="muted mt-1">{t('interruptOverlayMsg')}</p>

        <div className="divided mt-5">
          <div className="py-4">
            <p className="muted mb-3">{t('interruptOverlayResumeDesc')}</p>
            <Btn kind="primary" onClick={() => onConfirmInterrupt(false)}>{t('btnResumeOperation')}</Btn>
          </div>
          <div className="py-4">
            <p className="muted mb-3">{t('interruptOverlayAbortDesc')}</p>
            <Btn kind="caution" onClick={() => onConfirmInterrupt(true)}>{t('btnAbortOperation')}</Btn>
          </div>
        </div>
      </div>
    </div>
  );
}
