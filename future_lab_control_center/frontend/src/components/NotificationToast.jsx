import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { stripEmoji } from '../utils/translations';

const TONES = {
  panic: { edge: 'var(--stop-hover)', title: 'toastPanic' },
  error: { edge: 'var(--stop-hover)', title: 'toastError' },
  warning: { edge: 'var(--warn)', title: 'toastWarning' },
  success: { edge: 'var(--ok)', title: 'toastSuccess' },
  info: { edge: 'var(--accent)', title: 'toastInfo' }
};

export default function NotificationToast({ notification, onClose }) {
  const { t } = useLanguage();

  useEffect(() => {
    if (notification) {
      const timer = setTimeout(() => {
        onClose();
      }, 15000); // Auto-dismiss após 15 segundos
      return () => clearTimeout(timer);
    }
  }, [notification, onClose]);

  if (!notification) return null;

  const tone = TONES[notification.type] || TONES.info;

  return (
    <div
      role="status"
      className="panel fixed bottom-4 right-4 left-4 md:left-auto md:w-[500px] z-50 p-5 flex items-start gap-3"
      style={{ background: 'var(--inset)', boxShadow: `inset 0 0 0 2px ${tone.edge}, 0 12px 32px rgba(0,0,0,.5)` }}
    >
      <div className="flex-1 min-w-0">
        <p className="font-semibold">{stripEmoji(notification.title) || t(tone.title)}</p>
        <p className="small muted break-words">{stripEmoji(notification.message)}</p>
      </div>
      <button type="button" onClick={onClose} className="p-1" aria-label={t('closeNotification')} title={t('closeNotification')}>
        <X className="w-6 h-6" />
      </button>
    </div>
  );
}
