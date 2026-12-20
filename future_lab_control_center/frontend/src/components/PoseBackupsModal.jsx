import React, { useEffect, useState } from 'react';
import { Check, History, Pencil, Save, Trash2 } from 'lucide-react';
import { Btn, Notice } from './ui';
import { Dialog } from './connection';
import { useLanguage } from '../context/LanguageContext';
import { formatDate, getJson, send } from '../utils/api';

/* Cópias das posições do braço: guardar com nome, escolher uma e voltar a usá-la. */
export default function PoseBackupsModal({ poseName, canRestore, onClose, onRestored }) {
  const { t, tb, lang } = useLanguage();
  const [items, setItems] = useState(null);
  const [selected, setSelected] = useState(null);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(null); // texto do novo nome
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = async () => {
    const data = await getJson('cobot/pose_backups');
    if (data) setItems(data.backups);
    else setMsg({ tone: 'bad', text: t('backupsLoadFailed') });
  };
  useEffect(() => { load(); }, []);

  const run = async (path, method, body, okText) => {
    setBusy(true);
    setMsg(null);
    const { ok, data, message } = await send(`cobot/pose_backups${path}`, method, body);
    setMsg(ok ? { tone: 'ok', text: okText } : { tone: 'bad', text: tb(message) || t('connFailedMsg') });
    if (ok) await load();
    setBusy(false);
    return ok ? data : null;
  };

  const title = (item) => item.name || (item.id === 'anterior' ? t('backupLegacy') : t('backupAuto'));
  const choose = (id) => { setSelected(id); setEditing(null); setDeleting(false); };
  const item = items?.find((i) => i.id === selected);
  const inUse = item && item.changed.length === 0;

  const create = async (e) => {
    e.preventDefault();
    const data = await run('', 'POST', { name }, t('backupCreated'));
    if (data) { setName(''); choose(data.id); }
  };
  const restore = async () => {
    if (await run(`/${item.id}/restore`, 'POST', undefined, t('backupNowInUse'))) onRestored();
  };
  const rename = async (e) => {
    e.preventDefault();
    if (await run(`/${item.id}`, 'PATCH', { name: editing }, t('backupRenamed'))) setEditing(null);
  };
  const remove = async () => {
    if (await run(`/${item.id}`, 'DELETE', undefined, t('backupDeleted'))) choose(null);
  };

  return (
    <Dialog title={t('backupsTitle')} onClose={onClose} wide>
      <form onSubmit={create} className="mt-5 flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-[240px]">
          <span className="font-semibold">{t('backupNameLabel')}</span>
          <input className="field mt-1" maxLength={60} value={name} placeholder={t('backupNameExample')} onChange={(e) => setName(e.target.value)} />
        </label>
        <Btn type="submit" icon={Save} disabled={busy || !name.trim()}>{t('backupCreate')}</Btn>
      </form>

      <h3 className="subhead mt-6 mb-3">{t('backupsSaved')}</h3>
      {items && !items.length && <p className="muted">{t('backupsEmpty')}</p>}
      <div role="radiogroup" aria-label={t('backupsSaved')} className="space-y-2 max-h-[38vh] overflow-y-auto p-1">
        {(items || []).map((i) => (
          <button key={i.id} type="button" role="radio" aria-checked={selected === i.id} className="choice" onClick={() => choose(i.id)}>
            <History className="w-7 h-7 flex-none muted" aria-hidden="true" />
            <span className="flex-1 min-w-0">
              <span className="block break-words">{title(i)}</span>
              <span className="block small muted font-normal">{formatDate(i.saved_at, lang) || t('backupNoDate')}</span>
            </span>
            {i.changed.length === 0 && <span className="badge-ok"><Check className="w-4 h-4" aria-hidden="true" />{t('backupInUse')}</span>}
          </button>
        ))}
      </div>

      {item && (
        <div className="mt-5 space-y-4">
          <p>{inUse ? t('backupSame') : <>{t('backupChanges')} <strong className="font-semibold">{item.changed.map((n) => poseName(t, n)).join(', ')}</strong>.</>}</p>
          {editing !== null && (
            <form onSubmit={rename} className="flex flex-wrap gap-3">
              <input autoFocus aria-label={t('backupNameLabel')} className="field flex-1 min-w-[220px] !w-auto" maxLength={60} value={editing} onChange={(e) => setEditing(e.target.value)} />
              <Btn type="submit" disabled={busy || !editing.trim()}>{t('saveToDiskBtn')}</Btn>
            </form>
          )}
        </div>
      )}
      {msg && <Notice className="mt-4" tone={msg.tone}>{msg.text}</Notice>}

      <div className="flex flex-wrap items-center gap-3 mt-6">
        {item && (
          <>
            <Btn kind="primary" busy={busy} tip={inUse ? t('backupSame') : !canRestore ? t('backupArmBusy') : t('backupRestoreInfo')} disabled={busy || inUse || !canRestore} onClick={restore}>{t('backupRestore')}</Btn>
            {item.id !== 'anterior' && editing === null && <Btn icon={Pencil} disabled={busy} onClick={() => setEditing(item.name || '')}>{t('backupRename')}</Btn>}
            {deleting
              ? <Btn kind="stop" disabled={busy} onClick={remove}>{t('backupDeleteConfirm')}</Btn>
              : <Btn kind="caution" icon={Trash2} disabled={busy} onClick={() => setDeleting(true)}>{t('backupDelete')}</Btn>}
          </>
        )}
        <Btn kind="quiet" className="ml-auto" onClick={onClose}>{t('closeWord')}</Btn>
      </div>
    </Dialog>
  );
}
