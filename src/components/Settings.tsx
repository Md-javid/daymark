import { useEffect, useRef, useState } from 'react';
import { api, ApiError, deviceKey, storage } from '../lib/api';
import { currentSubscription, disableReminders, enableReminders, pushSupported } from '../lib/push';
import { applyTheme, useSession } from '../lib/app';
import type { Theme } from '../lib/app';

export function Settings({ onClose }: { onClose: () => void }) {
  const { person, setPerson, signOut, ai } = useSession();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(person?.name ?? '');
  const [theme, setTheme] = useState<Theme>((storage.get('daymark-theme') as Theme) || 'system');
  const [showKey, setShowKey] = useState(false);
  const [note, setNote] = useState('');
  const [on, setOn] = useState(false);
  const [evening, setEvening] = useState<number | null>(21);
  const [morning, setMorning] = useState<number | null>(8);
  const [remindNote, setRemindNote] = useState('');
  useEffect(() => {
    void currentSubscription().then(async (sub) => {
      if (!sub) return;
      const { prefs } = await api.pushPrefs(sub.endpoint).catch(() => ({ prefs: null }));
      if (prefs?.subscribed) {
        setOn(true);
        setEvening(prefs.eveningHour);
        setMorning(prefs.morningHour);
      }
    });
  }, []);
  const applyReminders = async (next: { on: boolean; evening: number | null; morning: number | null }) => {
    setRemindNote('');
    try {
      if (next.on) await enableReminders(next.evening, next.morning);
      else await disableReminders();
      setOn(next.on);
      setEvening(next.evening);
      setMorning(next.morning);
      setRemindNote(next.on ? 'Reminders saved for this device.' : 'Reminders are off.');
    } catch (e) {
      setRemindNote(e instanceof Error ? e.message : 'Reminders could not be changed.');
    }
  };
  const hours = (value: number | null, onChange: (v: number | null) => void, label: string) => (
    <label className="hour">
      <span>{label}</span>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">Off</option>
        {Array.from({ length: 24 }, (_, h) => (
          <option key={h} value={h}>
            {String(h).padStart(2, '0')}:00
          </option>
        ))}
      </select>
    </label>
  );

  useEffect(() => {
    const d = dialog.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  useEffect(() => {
    applyTheme(theme);
    storage.set('daymark-theme', theme === 'system' ? null : theme);
  }, [theme]);

  const saveName = async () => {
    if (!person || name.trim() === person.name) return;
    try {
      const r = await api.rename(name.trim());
      setPerson(r.person);
      setNote('Name saved.');
    } catch (e) {
      setNote(e instanceof ApiError ? e.message : 'Name not saved.');
    }
  };
  const download = async () => {
    const r = await fetch(api.exportUrl, { headers: { Authorization: 'Bearer ' + deviceKey() } });
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'daymark-export.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const erase = async () => {
    if (!confirm('Delete every line and your device key? This cannot be undone.')) return;
    await api.forget();
    signOut();
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby="settings-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
    >
      <div className="sheet-body">
        <div className="block-head">
          <h2 id="settings-title">Settings</h2>
          <button className="quiet" onClick={onClose}>
            Done
          </button>
        </div>

        <label className="field">
          <span>Name</span>
          <input value={name} maxLength={32} onChange={(e) => setName(e.target.value)} onBlur={() => void saveName()} />
        </label>

        <fieldset className="segmented">
          <legend>Appearance</legend>
          {(['system', 'light', 'dark'] as Theme[]).map((t) => (
            <label key={t} className={theme === t ? 'on' : ''}>
              <input type="radio" name="theme" checked={theme === t} onChange={() => setTheme(t)} />
              {t === 'system' ? 'Match device' : t === 'light' ? 'Light' : 'Dark'}
            </label>
          ))}
        </fieldset>

        <div className="setting">
          <h3>Reminders</h3>
          {pushSupported() ? (
            <>
              <p>An evening nudge if you have not logged today, and a morning note on what you missed and what carries over.</p>
              <div className="hours">
                {hours(evening, (v) => on && void applyReminders({ on, evening: v, morning }), 'Evening')}
                {hours(morning, (v) => on && void applyReminders({ on, evening, morning: v }), 'Morning')}
              </div>
              <button className="outline" onClick={() => void applyReminders({ on: !on, evening, morning })}>
                {on ? 'Turn reminders off' : 'Turn reminders on'}
              </button>
              {remindNote && <p className="muted small" role="status">{remindNote}</p>}
            </>
          ) : (
            <p>This browser cannot show reminders. On iPhone, add Daymark to your Home Screen first, then open it from there.</p>
          )}
        </div>

        <div className="setting">
          <h3>Device key</h3>
          <p>Use this key to open your Daymark on another device. Anyone with it can read your lines, so keep it private.</p>
          {showKey ? (
            <code className="key">{deviceKey()}</code>
          ) : (
            <button className="outline" onClick={() => setShowKey(true)}>
              Show key
            </button>
          )}
        </div>

        <div className="setting">
          <h3>Writing help</h3>
          <p>
            {ai
              ? 'Briefs, tags and your year in review are written by Claude through Netlify AI Gateway. Your lines are not stored by the gateway.'
              : 'AI writing is not connected on this deployment, so briefs and reviews use plain summaries of your own lines.'}
          </p>
        </div>

        <div className="setting row">
          <button className="outline" onClick={() => void download()}>
            Export my lines
          </button>
          <button className="quiet danger" onClick={() => void erase()}>
            Delete everything
          </button>
        </div>
        {note && (
          <p className="muted" role="status">
            {note}
          </p>
        )}
      </div>
    </dialog>
  );
}
