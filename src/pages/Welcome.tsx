import { useMemo, useState } from 'react';
import { Barcode } from '../components/Barcode';
import type { Mark } from '../components/Barcode';
import { ApiError } from '../lib/api';
import { useSession } from '../lib/app';
import { daysOfYear } from '../lib/dates';

// A believable sample year, so the first thing you see is what you are building.
function sampleYear(year: number, today: string) {
  const marks = new Map<string, Mark>();
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const day of daysOfYear(year)) {
    if (day > today) break;
    const weekday = new Date(day + 'T12:00:00').getDay();
    const workday = weekday > 0 && weekday < 6;
    if (rand() < (workday ? 0.86 : 0.12)) marks.set(day, { energy: 1 + Math.floor(rand() * 5) });
  }
  return marks;
}

export function Welcome({ invited }: { invited?: boolean }) {
  const { start, restore, today } = useSession();
  const year = Number(today.slice(0, 4));
  const days = useMemo(() => daysOfYear(year), [year]);
  const marks = useMemo(() => sampleYear(year, today), [year, today]);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [mode, setMode] = useState<'new' | 'key'>('new');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const go = async () => {
    setBusy(true);
    setError('');
    try {
      if (mode === 'new') await start(name.trim());
      else await restore(key);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 401
          ? 'That device key does not match any Daymark. Check it and try again.'
          : e instanceof ApiError
            ? e.message
            : 'Could not start. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page welcome" id="main">
      <Barcode days={days} marks={marks} today={today} height={120} drawIn label="An example year: one stroke for each day a line was written" />
      <h1>
        Say what you did.
        <br />
        Ask your year anything.
      </h1>
      <p className="intro">
        Say or write what you did today. Daymark files it under the date, nudges you if you forget, and each morning tells you what slipped and what carries over. Ask it anything about your year, any time.
        {invited && ' Start here, then you’ll join your team.'}
      </p>
      <form
        className="start"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        {mode === 'new' ? (
          <label className="field">
            <span>Your first name, as your team will see it</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32} autoComplete="given-name" placeholder="Optional" />
          </label>
        ) : (
          <label className="field">
            <span>Device key from your other device</span>
            <input value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
        )}
        <div className="start-actions">
          <button className="solid" disabled={busy || (mode === 'key' && !key.trim())}>
            {busy ? 'Opening' : mode === 'new' ? 'Start writing' : 'Open my Daymark'}
          </button>
          <button type="button" className="quiet" onClick={() => setMode(mode === 'new' ? 'key' : 'new')}>
            {mode === 'new' ? 'I already use Daymark' : 'Start fresh instead'}
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
      <p className="fine">No account or email. Your lines are kept in Netlify Database and tied to a private key stored on this device.</p>
    </main>
  );
}
