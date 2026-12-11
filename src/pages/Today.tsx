import { useEffect, useMemo, useRef, useState } from 'react';
import { MAX_LINE } from '../../shared/types';
import type { Brief, Entry } from '../../shared/types';
import { Barcode } from '../components/Barcode';
import { EnergyMark, EnergyPicker } from '../components/Energy';
import { Mic } from '../components/Mic';
import { useVoice } from '../lib/voice';
import { useToast } from '../lib/toast';
import { addPending, removePending } from '../lib/pending';
import { api, ApiError } from '../lib/api';
import { Link, useSession } from '../lib/app';
import { currentRun, daysOfYear, longDate, relativeDay, shiftDay, shortDate } from '../lib/dates';

function Composer({
  day,
  today,
  existing,
  onSubmit,
  onCancel,
  autoFocus,
}: {
  day: string;
  today: string;
  existing: Entry | undefined;
  onSubmit: (day: string, body: string, energy: number) => void;
  onCancel?: () => void;
  autoFocus?: boolean;
}) {
  const { voice: serverVoice } = useSession();
  const [text, setText] = useState(existing?.body ?? '');
  const [energy, setEnergy] = useState(existing?.energy ?? 3);
  const field = useRef<HTMLTextAreaElement>(null);
  const voice = useVoice(serverVoice, (t) =>
    setText((v) => (v ? v.replace(/\s+$/, '') + ' ' : '') + t.charAt(0).toUpperCase() + t.slice(1)),
  );
  const draftKey = 'daymark-draft-' + day;
  const working = voice.state !== 'idle';

  // Drafts survive a refresh, so a long spoken entry is never lost before you press save.
  useEffect(() => {
    if (existing) return;
    try {
      const draft = localStorage.getItem(draftKey);
      if (draft) setText(draft);
    } catch {
      /* drafts are a convenience */
    }
  }, [draftKey, existing]);
  useEffect(() => {
    if (autoFocus && window.matchMedia('(pointer: fine)').matches) field.current?.focus();
  }, [autoFocus]);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }, [text]);
  useEffect(() => {
    if (existing) return;
    try {
      if (text) localStorage.setItem(draftKey, text);
      else localStorage.removeItem(draftKey);
    } catch {
      /* ignore */
    }
  }, [text, draftKey, existing]);

  const save = () => {
    const line = text.trim();
    if (!line || working) return;
    voice.stop();
    try {
      localStorage.removeItem(draftKey);
    } catch {
      /* ignore */
    }
    onSubmit(day, line, energy);
  };
  const left = MAX_LINE - text.length;

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label htmlFor={'line-' + day} className="sr-only">
        {day === today ? 'What moved today?' : `What moved on ${longDate(day)}?`}
      </label>
      <textarea
        id={'line-' + day}
        ref={field}
        rows={1}
        value={text}
        maxLength={MAX_LINE}
        placeholder={
          voice.state === 'recording'
            ? 'Go ahead, I’m listening…'
            : voice.state === 'transcribing'
              ? 'Writing down what you said…'
              : day === today
                ? 'What moved today? Type it or say it.'
                : 'What moved that day?'
        }
        onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            save();
          }
          if (e.key === 'Escape' && onCancel) onCancel();
        }}
      />
      {voice.interim && <p className="interim">{voice.interim}</p>}
      {voice.error && (
        <p className="error" role="alert">
          {voice.error}{' '}
          {voice.retryable && (
            <button type="button" className="quiet" onClick={voice.retry}>
              Try again
            </button>
          )}
        </p>
      )}
      <div className="composer-bar">
        {voice.supported && (
          <Mic
            state={voice.state}
            seconds={voice.seconds}
            level={voice.level}
            onToggle={voice.state === 'recording' ? voice.stop : voice.start}
            label="Say what you did"
          />
        )}
        <EnergyPicker value={energy} onChange={setEnergy} />
        <span className={'counter' + (left < 20 ? ' near' : '')} aria-live="polite">
          {left < 60 ? `${left} left` : ''}
        </span>
        {onCancel && (
          <button type="button" className="quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="solid" disabled={!text.trim() || working}>
          {existing ? 'Save changes' : 'Save line'}
        </button>
      </div>
    </form>
  );
}

function SavedLine({ entry, status, onEdit }: { entry: Entry; status: 'saving' | 'saved' | 'offline' | undefined; onEdit: () => void }) {
  return (
    <div className="saved">
      <p className="saved-line">{entry.body}</p>
      <div className="saved-meta">
        <EnergyMark value={entry.energy} />
        {entry.tags.length > 0 && <span className="tags">{entry.tags.join(', ')}</span>}
        {status && (
          <span className={'status ' + status} role="status">
            {status === 'saving' ? 'Saving…' : status === 'offline' ? 'Saved on this device, syncing soon' : 'Saved'}
          </span>
        )}
        <Link href="/year#lines" className="quiet">
          All lines
        </Link>
        <button className="quiet" onClick={onEdit}>
          Edit
        </button>
      </div>
      {entry.reflection && <p className="reflection">{entry.reflection}</p>}
    </div>
  );
}

function MorningBrief({ today, count }: { today: string; count: number }) {
  const [brief, setBrief] = useState<Brief | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    api
      .brief(today)
      .then((r) => live && setBrief(r.brief))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [today, count]);
  if (failed) return null;
  return (
    <section className="block brief" aria-busy={!brief}>
      <h2>This morning</h2>
      {brief ? (
        <>
          <p className="prose">{brief.summary}</p>
          <p className="prose focus">
            <span className="lead">Start with</span> {brief.focus.replace(/^start (with|by)\s*/i, '')}
          </p>
          {brief.carryover && (
            <p className="carry">
              Still open: <span>{brief.carryover}</span>
            </p>
          )}
        </>
      ) : (
        <div className="shimmer" aria-label="Writing your brief">
          <i />
          <i />
        </div>
      )}
    </section>
  );
}

export function Today() {
  const { today, entries, putEntry, dropEntry, entriesReady, person } = useSession();
  const toast = useToast();
  const [status, setStatus] = useState<Record<string, 'saving' | 'saved' | 'offline'>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const year = Number(today.slice(0, 4));
  const days = useMemo(() => daysOfYear(year), [year]);
  const marks = useMemo(
    () => new Map([...entries].filter(([d]) => d.startsWith(String(year))).map(([d, e]) => [d, { energy: e.energy, body: e.body }])),
    [entries, year],
  );
  const written = useMemo(() => new Set(entries.keys()), [entries]);
  const run = currentRun(written, today);
  const todayEntry = entries.get(today);
  const week = Array.from({ length: 6 }, (_, i) => shiftDay(today, -(i + 1)));
  const echoes = [
    { label: 'A month ago', day: shiftDay(today, -30) },
    { label: 'Three months ago', day: shiftDay(today, -91) },
    { label: 'A year ago', day: `${year - 1}-${today.slice(5)}` },
  ].filter((e) => entries.has(e.day));
  const dayOfYear = days.indexOf(today) + 1;
  const loggedThisYear = marks.size;

  const submit = async (day: string, body: string, energy: number) => {
    const previous = entries.get(day);
    // Show the line now; confirm with the server in the background. It is queued on this device first.
    putEntry({ day, body, energy, tags: previous?.body === body ? previous.tags : [], reflection: null });
    setEditing(null);
    setFresh(day);
    setStatus((m) => ({ ...m, [day]: 'saving' }));
    addPending({ day, body, energy });
    const when = relativeDay(day, today).toLowerCase();
    const id = toast.show('Saving…', { sticky: true });
    try {
      const { entry, needsReading } = await api.save(day, body, energy, today);
      removePending(day, body);
      putEntry(entry);
      setStatus((m) => ({ ...m, [day]: 'saved' }));
      toast.update(id, `Saved to ${when === 'today' || when === 'yesterday' ? when : shortDate(day)}.`, { href: '/year#lines', action: 'See all lines' });
      if (needsReading)
        void api
          .readEntry(day)
          .then((r) => putEntry(r.entry))
          .catch(() => {});
    } catch (e) {
      const rejected = e instanceof ApiError && e.status >= 400 && e.status < 500 && ![401, 429].includes(e.status);
      if (rejected) {
        removePending(day, body);
        if (previous) putEntry(previous);
        else dropEntry(day);
        setStatus((m) => ({ ...m, [day]: undefined as never }));
        toast.update(id, (e as ApiError).message, { tone: 'error' });
        setEditing(day);
      } else {
        setStatus((m) => ({ ...m, [day]: 'offline' }));
        toast.update(id, 'No connection. Your line is kept on this device and will sync on its own.', { tone: 'error' });
      }
    }
  };

  return (
    <main className="page today" id="main">
      <Barcode
        days={days}
        marks={marks}
        today={today}
        fresh={fresh}
        label={`${year}: ${loggedThisYear} lines written in ${dayOfYear} days`}
        onPick={(d) => {
          if (d <= today && d >= shiftDay(today, -30) && !entries.has(d)) setEditing(d);
        }}
      />
      <p className="tally" style={{ visibility: entriesReady ? 'visible' : 'hidden' }}>
        Day {dayOfYear} of {year}. {loggedThisYear === 0 ? 'Your first line draws the first mark.' : `${loggedThisYear} ${loggedThisYear === 1 ? 'line' : 'lines'} so far`}
        {run > 1 ? `, ${run} days running.` : loggedThisYear ? '.' : ''}
      </p>

      <h1 className="date">{longDate(today)}</h1>
      {!person?.name && loggedThisYear === 0 && (
        <p className="hint">One line about your workday. Short is fine. You can always edit it later.</p>
      )}
      {todayEntry && editing !== today ? (
        <SavedLine entry={todayEntry} status={status[today]} onEdit={() => setEditing(today)} />
      ) : (
        entriesReady && (
          <Composer
            key={today + (todayEntry ? 'edit' : 'new')}
            day={today}
            today={today}
            existing={todayEntry}
            onSubmit={(d, b, n) => void submit(d, b, n)}
            onCancel={todayEntry ? () => setEditing(null) : undefined}
            autoFocus
          />
        )
      )}

      {entriesReady && [...entries.keys()].some((d) => d < today) && (
        <MorningBrief today={today} count={entries.size} />
      )}

      <section className="block" hidden={!entriesReady}>
        <div className="block-head">
          <h2>This week</h2>
          <span className="head-links">
            <Link href="/month" className="quiet">
              This month
            </Link>
            <Link href="/year" className="quiet">
              All of {year}
            </Link>
          </span>
        </div>
        <ol className="lines">
          {week.map((d) => {
            const e = entries.get(d);
            return (
              <li key={d} className={e ? '' : 'empty'}>
                <span className="when">{relativeDay(d, today)}</span>
                {editing === d ? (
                  <Composer
                    day={d}
                    today={today}
                    existing={e}
                    onSubmit={(d, b, n) => void submit(d, b, n)}
                    onCancel={() => setEditing(null)}
                    autoFocus
                  />
                ) : e ? (
                  <button className="line-button" onClick={() => setEditing(d)} aria-label={`Edit ${relativeDay(d, today)}: ${e.body}`}>
                    <span className="what">{e.body}</span>
                    <EnergyMark value={e.energy} />
                  </button>
                ) : (
                  <button className="add" onClick={() => setEditing(d)}>
                    Add a line for {shortDate(d)}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {echoes.length > 0 && (
        <section className="block">
          <h2>On this day</h2>
          {echoes.map((e) => (
            <figure className="echo" key={e.day}>
              <blockquote>{entries.get(e.day)!.body}</blockquote>
              <figcaption>
                {e.label}, {shortDate(e.day)}
              </figcaption>
            </figure>
          ))}
        </section>
      )}
    </main>
  );
}
