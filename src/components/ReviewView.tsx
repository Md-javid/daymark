import type { ReviewChapter, ReviewOverview } from '../../shared/types';
import { longDate } from '../lib/dates';

const QUARTERS = [
  ['q1', 'January to March'],
  ['q2', 'April to June'],
  ['q3', 'July to September'],
  ['q4', 'October to December'],
] as const;

export function ReviewView({
  overview,
  chapters,
  pending = [],
}: {
  overview: ReviewOverview | null;
  chapters: Partial<Record<'q1' | 'q2' | 'q3' | 'q4', ReviewChapter | null>>;
  pending?: string[];
}) {
  const waiting = (part: string) => pending.includes(part);
  return (
    <article className="review">
      {overview ? (
        <header className="review-cover unfold">
          <h2 className="review-title">{overview.title}</h2>
          <p className="prose lead-prose">{overview.summary}</p>
          {overview.themes.length > 0 && (
            <p className="themes">
              <span className="lead">Threads</span> {overview.themes.join(', ')}
            </p>
          )}
        </header>
      ) : (
        waiting('overview') && <div className="shimmer tall" aria-label="Writing the cover" />
      )}

      <ol className="chapters">
        {QUARTERS.map(([key, label]) => {
          const ch = chapters[key];
          if (!ch && !waiting(key)) return null;
          return (
            <li key={key} className={ch ? 'unfold' : ''}>
              <span className="chapter-when">{label}</span>
              {ch ? (
                <div>
                  <h3>{ch.heading}</h3>
                  <p className="prose">{ch.body}</p>
                </div>
              ) : (
                <div className="shimmer" aria-label={`Writing ${label}`}>
                  <i />
                  <i />
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {overview && overview.keepers.length > 0 && (
        <section className="keepers unfold">
          <h3>Lines worth keeping</h3>
          {overview.keepers.map((k) => (
            <figure key={k.day} className="echo">
              <blockquote>{k.line}</blockquote>
              <figcaption>
                {longDate(k.day)}. {k.why}
              </figcaption>
            </figure>
          ))}
        </section>
      )}
    </article>
  );
}
