import { useEffect, useMemo, useState } from 'react';
import type { Entry, MonthReview } from '../../shared/types';
import { shiftDay } from '../../shared/types';
import { Barcode } from '../components/Barcode';
import { EnergyMark } from '../components/Energy';
import { api, ApiError } from '../lib/api';
import { Link, useSession } from '../lib/app';
import { shortDate } from '../lib/dates';

const label = (ym: string) =>
  new Date(ym + '-01T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const step = (ym: string, by: number) => {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
};
function monthDays(ym: string) {
  const days: string[] = [];
  for (let d = ym + '-01'; d.startsWith(ym); d = shiftDay(d, 1)) days.push(d);
  return days;
}

export function Month({ ym: requested }: { ym?: string }) {
  const { today } = useSession();
  const ym = requested ?? today.slice(0, 7);
  const isCurrent = ym === today.slice(0, 7);
  const days = useMemo(() => monthDays(ym), [ym]);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [review, setReview] = useState<MonthReview | null>(null);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setEntries(null);
    setReview(null);
    setError('');
    api
      .entries(days[0], days[days.length - 1])
      .then(async ({ entries: list }) => {
        if (!live) return;
        setEntries(list);
        if (!list.length) return;
        setWriting(true);
        try {
          const r = await api.month(ym);
          if (live) setReview(r.review);
        } catch (e) {
          if (live) setError(e instanceof ApiError ? e.message : 'The summary could not be written. Try again.');
        } finally {
          if (live) setWriting(false);
        }
      })
      .catch(() => live && setEntries([]));
    return () => {
      live = false;
    };
  }, [ym, days]);

  const marks = useMemo(() => new Map((entries ?? []).map((e) => [e.day, { energy: e.energy, body: e.body }])), [entries]);
  const elapsed = isCurrent ? days.indexOf(today) + 1 : days.length;
  const avg = entries?.length ? entries.reduce((n, e) => n + e.energy, 0) / entries.length : 0;
  const top = useMemo(() => {
    const c = new Map<string, number>();
    for (const e of entries ?? []) for (const t of e.tags) c.set(t, (c.get(t) ?? 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1]).slice(0, 3);
  }, [entries]);
  const nextOk = step(ym, 1) <= today.slice(0, 7);

  return (
    <main className="page month" id="main">
      <div className="year-head">
        <h1>{label(ym)}</h1>
        <nav className="year-switch" aria-label="Change month">
          <Link href={`/month/${step(ym, -1)}`} className="quiet">
            Previous
          </Link>
          {nextOk && (
            <Link href={isCurrent ? '/month' : `/month/${step(ym, 1)}`} className="quiet">
              Next
            </Link>
          )}
          <Link href="/year" className="quiet">
            Year
          </Link>
        </nav>
      </div>

      <Barcode days={days} marks={marks} today={isCurrent ? today : undefined} height={110} months={false} label={`${label(ym)}: ${entries?.length ?? 0} lines`} />

      {entries && entries.length === 0 && (
        <p className="facts">
          Nothing logged in {label(ym)}. {isCurrent ? <Link href="/">Write today’s line</Link> : 'Pick another month.'}
        </p>
      )}

      {entries && entries.length > 0 && (
        <>
          <dl className="stats">
            <div>
              <dt>Days logged</dt>
              <dd>
                {entries.length}
                <span> of {elapsed}</span>
              </dd>
            </div>
            <div>
              <dt>Average energy</dt>
              <dd>
                {avg.toFixed(1)}
                <span> of 5</span>
              </dd>
            </div>
            <div>
              <dt>Mostly</dt>
              <dd className="words">{top.length ? top.map(([t]) => t).join(', ') : 'varied'}</dd>
            </div>
          </dl>

          <section className="block">
            {review ? (
              <article className="unfold">
                <h2 className="month-headline">{review.headline}</h2>
                <p className="prose lead-prose">{review.summary}</p>
                {review.wins.length > 0 && (
                  <div className="cols">
                    <div>
                      <h3>Went well</h3>
                      <ul className="plain-list">
                        {review.wins.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    </div>
                    {review.open.length > 0 && (
                      <div>
                        <h3>Still open</h3>
                        <ul className="plain-list open">
                          {review.open.map((w) => (
                            <li key={w}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                <p className="rhythm">{review.rhythm}</p>
                {!review.byAi && <p className="muted small">Plain summary. AI writing is not connected.</p>}
              </article>
            ) : writing ? (
              <div className="shimmer tall" aria-label="Writing your month" />
            ) : (
              error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )
            )}
          </section>

          <section className="block">
            <h2>Every line</h2>
            <ol className="lines">
              {[...entries].reverse().map((e) => (
                <li key={e.day}>
                  <span className="when">{shortDate(e.day)}</span>
                  <span className="what">{e.body}</span>
                  <EnergyMark value={e.energy} />
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </main>
  );
}
