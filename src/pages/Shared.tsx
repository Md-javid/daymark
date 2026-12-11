import { useEffect, useMemo, useState } from 'react';
import type { SharedReview } from '../../shared/types';
import { Barcode } from '../components/Barcode';
import { ReviewView } from '../components/ReviewView';
import { api, ApiError } from '../lib/api';
import { Link } from '../lib/app';
import { daysOfYear } from '../lib/dates';

export function Shared({ slug }: { slug: string }) {
  const [review, setReview] = useState<SharedReview | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api
      .shared(slug)
      .then((r) => {
        setReview(r.review);
        document.title = `${r.review.name}’s ${r.review.year} · Daymark`;
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : 'This page could not be loaded.'));
  }, [slug]);
  const days = useMemo(() => (review ? daysOfYear(review.year) : []), [review]);
  const marks = useMemo(() => new Map((review?.marks ?? []).map((m) => [m.day, { energy: m.energy }])), [review]);

  if (error)
    return (
      <main className="page shared" id="main">
        <h1>Not shared</h1>
        <p className="intro">{error}</p>
        <Link href="/" className="solid">
          Start your own Daymark
        </Link>
      </main>
    );
  if (!review) return <main className="page shared" id="main" aria-busy="true" />;
  return (
    <main className="page shared" id="main">
      <p className="tally">
        {review.name}’s {review.year}, in {review.marks.length} lines
      </p>
      <Barcode days={days} marks={marks} height={150} drawIn label={`${review.name} wrote on ${review.marks.length} days in ${review.year}`} />
      <ReviewView overview={review.overview} chapters={review.chapters} />
      <aside className="cta">
        <p>Daymark is a one-line-a-day work log. Write what moved today; read your year back in December.</p>
        <Link href="/" className="solid">
          Start your own
        </Link>
      </aside>
    </main>
  );
}
