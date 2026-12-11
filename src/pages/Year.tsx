import { useEffect, useMemo, useState } from 'react';
import { REVIEW_PARTS } from '../../shared/types';
import type { Entry, Review, ReviewChapter, ReviewOverview, ReviewPart } from '../../shared/types';
import { Barcode } from '../components/Barcode';
import { EnergyMark } from '../components/Energy';
import { ReviewView } from '../components/ReviewView';
import { api, ApiError } from '../lib/api';
import { Link, useSession } from '../lib/app';
import { daysOfYear, longestRun, monthName, shortDate } from '../lib/dates';

function useYearEntries(year: number) {
  const { entries, today, entriesReady } = useSession();
  const current = year === Number(today.slice(0, 4));
  const [loaded, setLoaded] = useState<Entry[] | null>(null);
  useEffect(() => {
    if (current) return;
    setLoaded(null);
    api
      .entries(`${year}-01-01`, `${year}-12-31`)
      .then((r) => setLoaded(r.entries))
      .catch(() => setLoaded([]));
  }, [year, current]);
  if (current)
    return entriesReady ? [...entries.values()].filter((e) => e.day.startsWith(String(year))).sort((a, b) => a.day.localeCompare(b.day)) : null;
  return loaded;
}

function Facts({ list, year, days }: { list: Entry[]; year: number; days: number }) {
  if (!list.length) return null;
  const byMonth = Array.from({ length: 12 }, (_, m) => list.filter((e) => Number(e.day.slice(5, 7)) === m + 1).length);
  const fullest = byMonth.indexOf(Math.max(...byMonth));
  const best = longestRun(list.map((e) => e.day));
  const sharp = list.filter((e) => e.energy >= 4).length;
  const words = list.reduce((n, e) => n + e.body.split(/\s+/).length, 0);
  return (
    <p className="facts">
      You wrote on {list.length} of {days} days in {year}, {words.toLocaleString()} words in all. Your longest run was {best}{' '}
      {best === 1 ? 'day' : 'days'}, and {monthName(fullest)} was the fullest month. {sharp} of those days felt good or sharp.
    </p>
  );
}

export function Year({ year }: { year: number }) {
  const { today } = useSession();
  const list = useYearEntries(year);
  const isCurrent = year === Number(today.slice(0, 4));
  const days = useMemo(() => daysOfYear(year), [year]);
  const marks = useMemo(() => new Map((list ?? []).map((e) => [e.day, { energy: e.energy, body: e.body }])), [list]);
  const [review, setReview] = useState<Review | null>(null);
  const [pending, setPending] = useState<ReviewPart[]>([]);
  const [unwrapped, setUnwrapped] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const elapsed = isCurrent ? days.indexOf(today) + 1 : days.length;
  useEffect(() => {
    if (list && location.hash === '#lines') document.getElementById('lines')?.scrollIntoView({ block: 'start' });
  }, [list]);

  useEffect(() => {
    setReview(null);
    setUnwrapped(false);
    api
      .review(year)
      .then((r) => setReview(r.review))
      .catch(() => setReview({ year, overview: null, chapters: {}, shareSlug: null, byAi: false }));
  }, [year]);

  const hasReview = Boolean(review?.overview);

  const unwrap = async () => {
    setError('');
    setUnwrapped(true);
    setPending([...REVIEW_PARTS]);
    await Promise.all(
      REVIEW_PARTS.map(async (part) => {
        try {
          const r = await api.writeReview(year, part);
          setReview((prev) => {
            const base = prev ?? { year, overview: null, chapters: {}, shareSlug: null, byAi: false };
            return part === 'overview'
              ? { ...base, overview: r.value as ReviewOverview | null, byAi: base.byAi || r.byAi }
              : { ...base, chapters: { ...base.chapters, [part]: (r.value as ReviewChapter | null) ?? undefined }, byAi: base.byAi || r.byAi };
          });
        } catch (e) {
          setError(e instanceof ApiError ? e.message : 'Part of your year could not be written. Try again.');
        } finally {
          setPending((p) => p.filter((x) => x !== part));
        }
      }),
    );
  };

  const toggleShare = async () => {
    if (!review) return;
    try {
      const r = await api.share(year, !review.shareSlug);
      setReview({ ...review, shareSlug: r.shareSlug });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Sharing did not change. Try again.');
    }
  };
  const shareUrl = review?.shareSlug ? `${location.origin}/u/${review.shareSlug}` : '';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = [...(list ?? [])].reverse();
    return q ? all.filter((e) => e.body.toLowerCase().includes(q) || e.tags.some((t) => t.includes(q))) : all;
  }, [list, query]);
  const groups = useMemo(() => {
    const g = new Map<number, Entry[]>();
    for (const e of filtered) {
      const m = Number(e.day.slice(5, 7)) - 1;
      g.set(m, [...(g.get(m) ?? []), e]);
    }
    return [...g];
  }, [filtered]);

  return (
    <main className="page year" id="main">
      <div className="year-head">
        <h1>{year}</h1>
        <nav className="year-switch" aria-label="Other years">
          {isCurrent && (
            <Link href="/month" className="quiet">
              This month
            </Link>
          )}
          <Link href={`/year/${year - 1}`} className="quiet">
            {year - 1}
          </Link>
          {!isCurrent && (
            <Link href={`/year/${year + 1}`} className="quiet">
              {year + 1}
            </Link>
          )}
        </nav>
      </div>
      <Barcode
        days={days}
        marks={marks}
        today={isCurrent ? today : undefined}
        height={150}
        drawIn={unwrapped && hasReview}
        label={`${year}: ${list?.length ?? 0} lines written`}
      />
      {list && <Facts list={list} year={year} days={elapsed} />}
      {list && list.length === 0 && (
        <p className="facts">
          No lines in {year}. {isCurrent ? <Link href="/">Write today’s line</Link> : 'Try another year.'}
        </p>
      )}

      {list && list.length > 0 && (
        <section className="block unwrap">
          {!hasReview && pending.length === 0 && (
            <div className="unwrap-call">
              <h2>{isCurrent ? `Unwrap ${year} so far` : `Unwrap ${year}`}</h2>
              <p>
                Daymark reads every line you wrote this year and writes it back to you as a short story in four chapters, with the lines worth keeping.
              </p>
              <button className="solid" onClick={() => void unwrap()}>
                Unwrap {year}
              </button>
            </div>
          )}
          {(hasReview || pending.length > 0) && review && (
            <>
              <ReviewView overview={review.overview} chapters={review.chapters} pending={pending} />
              {pending.length === 0 && (
                <div className="share">
                  {review.shareSlug ? (
                    <>
                      <p>
                        Anyone with this link can read your review and see the shape of your year. Your daily lines stay private.
                      </p>
                      <div className="share-row">
                        <input readOnly value={shareUrl} aria-label="Public link" onFocus={(e) => e.target.select()} />
                        <button
                          className="solid"
                          onClick={() =>
                            void navigator.clipboard
                              .writeText(shareUrl)
                              .then(() => {
                                setCopied(true);
                                setTimeout(() => setCopied(false), 1800);
                              })
                              .catch(() => setError('Copy the link from the box instead.'))
                          }
                        >
                          {copied ? 'Copied' : 'Copy link'}
                        </button>
                      </div>
                      <button className="quiet" onClick={() => void toggleShare()}>
                        Stop sharing
                      </button>
                    </>
                  ) : (
                    <button className="outline" onClick={() => void toggleShare()}>
                      Create a public link
                    </button>
                  )}
                  <button className="quiet" onClick={() => void unwrap()}>
                    Rewrite with new lines
                  </button>
                </div>
              )}
            </>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>
      )}

      {list && list.length > 0 && (
        <section className="block" id="lines">
          <div className="block-head">
            <h2>Every line</h2>
            <input
              className="search"
              type="search"
              placeholder="Search lines"
              aria-label={`Search your ${year} lines`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {groups.length === 0 && <p className="muted">Nothing matches “{query}”.</p>}
          {groups.map(([m, items]) => (
            <div key={m} className="month">
              <h3>
                <Link href={`/month/${year}-${String(m + 1).padStart(2, '0')}`}>{monthName(m)}</Link>
              </h3>
              <ol className="lines">
                {items.map((e) => (
                  <li key={e.day}>
                    <span className="when">{shortDate(e.day)}</span>
                    <span className="what">{e.body}</span>
                    <EnergyMark value={e.energy} />
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </section>
      )}
    </main>
  );
}
