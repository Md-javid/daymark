// Plain-language fallbacks used when AI Gateway is unavailable (local dev before
// the first production deploy, rate limits, or a declined request). The app stays
// fully usable; the writing is simply more literal.
import { shiftDay } from '../shared/types.ts';
import type { Brief, Entry, MonthReview, ReviewChapter, ReviewOverview, Tag } from '../shared/types.ts';

const KEYWORDS: [Tag, RegExp][] = [
  ['shipped', /\b(ship|shipped|launch|launched|release|released|deploy|deployed|merged|live|completed|finished|delivered|certified)\b/i],
  ['fixed', /\b(fix|fixed|bug|debug|debugged|patch|resolved|broke|broken)\b/i],
  ['learned', /\b(learn|learned|learnt|read|studied|figured|realised|realized|course|tutorial|certification|certificate|exam|workshop)\b/i],
  ['planned', /\b(plan|planned|planning|roadmap|scoped|spec|outline|drafted plan|priorit)/i],
  ['helped', /\b(help|helped|mentor|paired|pairing|unblocked|reviewed|review)\b/i],
  ['met', /\b(meet|meeting|met|call|sync|standup|1:1|interview|workshop)\b/i],
  ['wrote', /\b(wrote|write|writing|doc|docs|post|essay|draft|email)\b/i],
  ['blocked', /\b(blocked|stuck|waiting|can't|cannot|couldn't|failed|frustrat)/i],
  ['rested', /\b(rest|rested|off|holiday|vacation|break|sick|slow day)\b/i],
];

export function plainTags(body: string): Tag[] {
  const tags = KEYWORDS.filter(([, re]) => re.test(body)).map(([tag]) => tag);
  return tags.slice(0, 3);
}

const longDay = (day: string) =>
  new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });

const quote = (s: string) => '“' + s.replace(/[.\s]+$/, '') + '”';

export function plainBrief(today: string, entries: Entry[]): Brief {
  const weekAgo = shiftDay(today, -7);
  const recent = entries.filter((e) => e.day < today && e.day >= weekAgo);
  const last = recent.at(-1);
  if (!last)
    return {
      summary: 'Nothing logged in the past week yet. Today’s line starts the record.',
      focus: 'Write down the one thing that would make today count.',
      carryover: null,
      byAi: false,
    };
  const blocked = [...recent].reverse().find((e) => e.tags.includes('blocked'));
  const shipped = recent.filter((e) => e.tags.includes('shipped')).length;
  const summary =
    `On ${longDay(last.day)} you wrote ${quote(last.body)}. ` +
    `You logged ${recent.length} of the last 7 days` +
    (shipped ? `, and shipped something on ${shipped} of them.` : '.');
  return {
    summary,
    focus: blocked
      ? `Start with what was stuck on ${longDay(blocked.day)}: ${quote(blocked.body)}.`
      : `Pick up where ${longDay(last.day)} left off.`,
    carryover: blocked ? blocked.body.slice(0, 80) : null,
    byAi: false,
  };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function topTags(entries: Entry[], n: number) {
  const counts = new Map<string, number>();
  for (const e of entries) for (const t of e.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, n).map(([t]) => t);
}

export function plainOverview(year: number, entries: Entry[]): ReviewOverview {
  const busiest = MONTHS.map((m, i) => ({
    m,
    n: entries.filter((e) => Number(e.day.slice(5, 7)) === i + 1).length,
  })).sort((a, b) => b.n - a.n)[0];
  const keepers = [...entries]
    .sort((a, b) => b.energy - a.energy || b.body.length - a.body.length)
    .filter((e, i, all) => all.findIndex((x) => x.body === e.body) === i)
    .slice(0, 3)
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((e) => ({ day: e.day, line: e.body, why: `Written on a day you rated ${e.energy} of 5.` }));
  const themes = topTags(entries, 4);
  return {
    title: `${entries.length} days, written down`,
    summary:
      `You wrote a line on ${entries.length} days in ${year}. ` +
      (busiest?.n ? `${busiest.m} was the fullest month, with ${busiest.n} lines. ` : '') +
      (themes.length ? `Most days were about what you ${themes.slice(0, 2).join(' and ')}.` : ''),
    themes,
    keepers,
  };
}

const VERBS: Record<string, string> = {
  shipped: 'Shipping',
  fixed: 'Fixing',
  learned: 'Learning',
  planned: 'Planning',
  helped: 'Helping',
  met: 'Meeting',
  wrote: 'Writing',
  blocked: 'Getting unstuck',
  rested: 'Resting',
};
const niceDay = (day: string) =>
  new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });

export function plainChapter(_label: string, entries: Entry[]): ReviewChapter {
  const tags = topTags(entries, 2);
  const best = [...entries].sort((a, b) => b.energy - a.energy || a.day.localeCompare(b.day))[0];
  const first = entries[0];
  return {
    heading: tags.length ? tags.map((t) => VERBS[t] ?? t).join(' and ').replace(/^(\w+) and (\w)/, (_, a, b) => a + ' and ' + b.toLowerCase()) : `${entries.length} lines`,
    body:
      `${entries.length} lines in three months. ` +
      (first ? `It opened with ${quote(first.body)} on ${niceDay(first.day)}. ` : '') +
      (best ? `The sharpest day was ${niceDay(best.day)}: ${quote(best.body)}.` : ''),
  };
}

export function plainTeamBrief(members: { name: string; lines: Entry[] }[]): string {
  const wrote = members.filter((m) => m.lines.length);
  if (!wrote.length) return 'No one has written a line yet today or yesterday.';
  const blocked = wrote.filter((m) => m.lines.some((l) => l.tags.includes('blocked')));
  return (
    `${wrote.length} of ${members.length} wrote a line. ` +
    wrote.map((m) => `${m.name}: ${quote(m.lines.at(-1)!.body)}.`).join(' ') +
    (blocked.length ? ` ${blocked.map((m) => m.name).join(' and ')} flagged something blocked.` : '')
  );
}

const STOP = new Set('a an and are as at be been but by did do does for from had has have how i in is it its me my of on or so that the then there this to was we were what when where which who why with you your about all any done doing last year month week today yesterday'.split(' '));

export function plainAsk(question: string, entries: Entry[]) {
  const words = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
  const scored = entries
    .map((e) => {
      const hay = (e.body + ' ' + e.tags.join(' ')).toLowerCase();
      return { e, score: words.filter((w) => hay.includes(w.replace(/s$/, ''))).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.e.day.localeCompare(a.e.day))
    .slice(0, 5);
  if (!scored.length)
    return { answer: 'I could not find a line about that. Try different words, or ask once AI writing is connected.', days: [] as string[] };
  return {
    answer: `AI is not connected here, so this is a plain search. The closest ${scored.length === 1 ? 'line is' : 'lines are'} below.`,
    days: scored.map((x) => x.e.day),
  };
}

export function plainMonth(label: string, entries: Entry[]): MonthReview {
  const tags = topTags(entries, 3);
  const avg = entries.reduce((n, e) => n + e.energy, 0) / Math.max(1, entries.length);
  const wins = entries.filter((e) => e.tags.includes('shipped') || e.energy === 5).slice(-4).map((e) => e.body.slice(0, 90));
  const open = entries.filter((e) => e.tags.includes('blocked')).slice(-3).map((e) => e.body.slice(0, 90));
  return {
    headline: `${entries.length} ${entries.length === 1 ? 'day' : 'days'} logged in ${label}`,
    summary:
      `You logged ${entries.length} ${entries.length === 1 ? 'day' : 'days'} in ${label}.` +
      (tags.length ? ` Most of it was about what you ${tags.join(', ')}.` : '') +
      (entries[0] ? ` It began with ${quote(entries[0].body)}` : '') +
      (entries.length > 1 ? ` and ended with ${quote(entries.at(-1)!.body)}.` : '.'),
    wins,
    open,
    rhythm: `Your energy averaged ${avg.toFixed(1)} out of 5.`,
    byAi: false,
  };
}
