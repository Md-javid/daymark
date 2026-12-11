import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Config } from '@netlify/functions';
import { MAX_LINE, REVIEW_PARTS, isDay, isMonth, shiftDay } from '../../shared/types.ts';
import type {
  AskAnswer,
  AskTurn,
  Brief,
  MonthReview,
  Entry,
  Review,
  ReviewChapter,
  ReviewOverview,
  ReviewPart,
  SharedReview,
  Tag,
  TeamView,
} from '../../shared/types.ts';
import * as plain from '../../server/plain.ts';

export const config: Config = { path: '/api/*' };

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
// Heavy modules load on first use, so routes that do not need them stay fast (and local dev
// reloads of this function are cheap).
let connection: Promise<ReturnType<typeof import('@netlify/database').getDatabase>> | null = null;
type Sql = ReturnType<typeof import('@netlify/database').getDatabase>['sql'];
const sqlTag = async (strings: TemplateStringsArray, ...values: unknown[]) => {
  connection ??= import('@netlify/database').then((m) => m.getDatabase());
  return (await connection).sql(strings, ...(values as never[])) as unknown as Promise<Record<string, unknown>[]>;
};
const db = () => sqlTag;
const loadAi = () => import('../../server/ai.ts');
const aiAvailable = () => Boolean(process.env.ANTHROPIC_API_KEY);
void (null as unknown as Sql);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const token = () => randomBytes(24).toString('base64url');
const code = (n: number) => {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(n);
  return Array.from(bytes, (b) => letters[b % letters.length]).join('');
};

async function body<T extends Record<string, unknown>>(req: Request): Promise<Partial<T>> {
  try {
    const text = await req.text();
    if (text.length > 20_000) throw new HttpError(413, 'That request is too large.');
    const value = text ? JSON.parse(text) : {};
    return value && typeof value === 'object' ? value : {};
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, 'Send a valid JSON body.');
  }
}
const cleanName = (v: unknown) =>
  typeof v === 'string' ? v.replace(/[\p{C}<>]/gu, '').trim().slice(0, 32) : '';
const cleanLine = (v: unknown) =>
  typeof v === 'string' ? v.replace(/[\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim() : '';

type Row = Record<string, unknown>;
const toEntry = (r: Row): Entry => ({
  day: String(r.day),
  body: String(r.body),
  energy: Number(r.energy),
  tags: (Array.isArray(r.tags) ? r.tags : typeof r.tags === 'string' ? JSON.parse(r.tags) : []) as Tag[],
  reflection: (r.reflection as string | null) ?? null,
});

async function person(req: Request) {
  const auth = req.headers.get('authorization') ?? '';
  const raw = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!raw || raw.length > 100) throw new HttpError(401, 'Sign in again to continue.');
  const rows = await db()`SELECT id, name, created_at FROM people WHERE token_hash = ${hash(raw)}`;
  if (!rows[0]) throw new HttpError(401, 'This device key is not recognised.');
  return {
    id: String(rows[0].id),
    name: String(rows[0].name),
    createdAt: new Date(rows[0].created_at as string | Date).toISOString(),
  };
}

async function entriesBetween(personId: string, from: string, to: string) {
  const rows = await db()`
    SELECT to_char(day, 'YYYY-MM-DD') AS day, body, energy, tags, reflection
    FROM entries WHERE person_id = ${personId} AND day BETWEEN ${from} AND ${to}
    ORDER BY day`;
  return rows.map(toEntry);
}

const signature = (entries: Pick<Entry, 'day' | 'body' | 'energy'>[]) =>
  hash(entries.map((e) => `${e.day}|${e.energy}|${e.body}`).join('\n')).slice(0, 24);

async function cached<T>(scope: string, key: string) {
  const rows = await db()`SELECT signature, body, by_ai, updated_at FROM writings WHERE scope = ${scope} AND key = ${key}`;
  const r = rows[0];
  return r
    ? {
        signature: String(r.signature),
        body: (typeof r.body === 'string' ? JSON.parse(r.body) : r.body) as T,
        byAi: Boolean(r.by_ai),
        updatedAt: new Date(String(r.updated_at)).getTime(),
      }
    : null;
}
async function store(scope: string, key: string, sig: string, value: unknown, byAi: boolean) {
  await db()`
    INSERT INTO writings (scope, key, signature, body, by_ai, updated_at)
    VALUES (${scope}, ${key}, ${sig}, ${JSON.stringify(value)}::jsonb, ${byAi}, now())
    ON CONFLICT (scope, key) DO UPDATE
      SET signature = EXCLUDED.signature, body = EXCLUDED.body, by_ai = EXCLUDED.by_ai, updated_at = now()`;
}

function todayFrom(url: URL) {
  const t = url.searchParams.get('today');
  if (!isDay(t)) throw new HttpError(400, 'Include today’s date as YYYY-MM-DD.');
  return t;
}

// ---------- people ----------

async function createPerson(req: Request) {
  const input = await body<{ name: string }>(req);
  const raw = token();
  const id = randomUUID();
  const name = cleanName(input.name);
  await db()`INSERT INTO people (id, token_hash, name) VALUES (${id}, ${hash(raw)}, ${name})`;
  return json({ token: raw, person: { id, name, createdAt: new Date().toISOString() } }, 201);
}

async function me(req: Request) {
  const p = await person(req);
  const teams = await db()`
    SELECT t.code, t.name FROM teams t JOIN team_members m ON m.team_id = t.id
    WHERE m.person_id = ${p.id} ORDER BY m.joined_at`;
  return json({ person: p, teams, ai: aiAvailable(), voice: Boolean(process.env.GEMINI_API_KEY) });
}

async function rename(req: Request) {
  const p = await person(req);
  const name = cleanName((await body<{ name: string }>(req)).name);
  await db()`UPDATE people SET name = ${name} WHERE id = ${p.id}`;
  return json({ person: { ...p, name } });
}

async function forget(req: Request) {
  const p = await person(req);
  await db()`DELETE FROM writings WHERE key LIKE ${p.id + ':%'}`;
  await db()`DELETE FROM people WHERE id = ${p.id}`;
  return json({ deleted: true });
}

async function exportAll(req: Request) {
  const p = await person(req);
  const entries = await entriesBetween(p.id, '1900-01-01', '2999-12-31');
  return new Response(JSON.stringify({ exportedAt: new Date().toISOString(), name: p.name, entries }, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': 'attachment; filename="daymark-export.json"',
      'Cache-Control': 'no-store',
    },
  });
}

// ---------- entries ----------

async function listEntries(req: Request, url: URL) {
  const p = await person(req);
  const from = url.searchParams.get('from'),
    to = url.searchParams.get('to');
  if (!isDay(from) || !isDay(to)) throw new HttpError(400, 'Include from and to dates.');
  return json({ entries: await entriesBetween(p.id, from, to) });
}

async function saveEntry(req: Request, day: string) {
  const p = await person(req);
  const input = await body<{ body: string; energy: number; today: string }>(req);
  const line = cleanLine(input.body);
  const energy = Math.round(Number(input.energy));
  if (!line) throw new HttpError(400, 'Write a line before saving.');
  if (line.length > MAX_LINE) throw new HttpError(400, `Keep it to ${MAX_LINE} characters.`);
  if (!(energy >= 1 && energy <= 5)) throw new HttpError(400, 'Energy is a number from 1 to 5.');
  const today = isDay(input.today) ? input.today : new Date().toISOString().slice(0, 10);
  if (day > shiftDay(today, 1) || day < shiftDay(today, -400))
    throw new HttpError(400, 'You can write for today or earlier days only.');

  const existing = await db()`
    SELECT body, energy FROM entries WHERE person_id = ${p.id} AND day = ${day}`;
  const unchanged = existing[0] && existing[0].body === line && Number(existing[0].energy) === energy;
  if (unchanged) {
    const [row] = await entriesBetween(p.id, day, day);
    return json({ entry: row, needsReading: false });
  }
  // Save first and answer immediately. The AI reading happens in a second request.
  const tags = plain.plainTags(line);
  await db()`
    INSERT INTO entries (person_id, day, body, energy, tags, reflection)
    VALUES (${p.id}, ${day}, ${line}, ${energy}, ${JSON.stringify(tags)}::jsonb, NULL)
    ON CONFLICT (person_id, day) DO UPDATE
      SET body = EXCLUDED.body, energy = EXCLUDED.energy, tags = EXCLUDED.tags,
          reflection = NULL, updated_at = now()`;
  return json({ entry: { day, body: line, energy, tags, reflection: null } satisfies Entry, needsReading: aiAvailable() });
}

async function readEntry(req: Request, day: string) {
  const p = await person(req);
  const [entry] = await entriesBetween(p.id, day, day);
  if (!entry) throw new HttpError(404, 'There is no line for that day.');
  const recent = (await entriesBetween(p.id, shiftDay(day, -6), shiftDay(day, -1))).slice(-4);
  const read = await (await loadAi()).readLine(entry, recent);
  if (!read) return json({ entry, byAi: false });
  const tags = read.tags.length ? read.tags : entry.tags;
  // Only write if the line has not been edited while the AI was thinking.
  await db()`
    UPDATE entries SET tags = ${JSON.stringify(tags)}::jsonb, reflection = ${read.reflection}
    WHERE person_id = ${p.id} AND day = ${day} AND body = ${entry.body}`;
  return json({ entry: { ...entry, tags, reflection: read.reflection }, byAi: true });
}

async function deleteEntry(req: Request, day: string) {
  const p = await person(req);
  await db()`DELETE FROM entries WHERE person_id = ${p.id} AND day = ${day}`;
  return json({ deleted: day });
}

// ---------- morning brief ----------

async function brief(req: Request, url: URL) {
  const p = await person(req);
  const today = todayFrom(url);
  const entries = await entriesBetween(p.id, shiftDay(today, -13), shiftDay(today, -1));
  const key = `${p.id}:${today}`;
  const sig = signature(entries);
  const hit = await cached<Brief>('brief', key);
  if (hit && hit.signature === sig && (hit.byAi || !aiAvailable())) return json({ brief: hit.body });
  let result: Brief = plain.plainBrief(today, entries);
  if (entries.length) {
    const written = await (await loadAi()).morningBrief(today, entries);
    if (written)
      result = {
        summary: written.summary.trim(),
        focus: written.focus.trim(),
        carryover: written.carryover.trim() || null,
        byAi: true,
      };
  }
  await store('brief', key, sig, result, result.byAi);
  return json({ brief: result });
}

// ---------- year in review ----------

const QUARTERS = {
  q1: ['01-01', '03-31', 'January to March'],
  q2: ['04-01', '06-30', 'April to June'],
  q3: ['07-01', '09-30', 'July to September'],
  q4: ['10-01', '12-31', 'October to December'],
} as const;

async function readReview(personId: string, year: number): Promise<Review> {
  const keys = REVIEW_PARTS.map((part) => `${personId}:${year}:${part}`);
  const rows = await db()`SELECT key, body, by_ai FROM writings WHERE scope = 'review' AND key = ANY(${keys})`;
  const review: Review = { year, overview: null, chapters: {}, shareSlug: null, byAi: false };
  for (const r of rows) {
    const part = String(r.key).split(':')[2] as ReviewPart;
    const value = typeof r.body === 'string' ? JSON.parse(r.body) : r.body;
    if (part === 'overview') review.overview = value as ReviewOverview;
    else review.chapters[part] = value as ReviewChapter;
    review.byAi ||= Boolean(r.by_ai);
  }
  const share = await db()`SELECT slug FROM shares WHERE person_id = ${personId} AND year = ${year}`;
  review.shareSlug = share[0] ? String(share[0].slug) : null;
  return review;
}

async function getReview(req: Request, year: number) {
  const p = await person(req);
  return json({ review: await readReview(p.id, year) });
}

async function writeReviewPart(req: Request, year: number, part: ReviewPart) {
  const p = await person(req);
  const [from, to, label] =
    part === 'overview' ? ['01-01', '12-31', String(year)] : QUARTERS[part];
  const entries = await entriesBetween(p.id, `${year}-${from}`, `${year}-${to}`);
  const key = `${p.id}:${year}:${part}`;
  const sig = signature(entries);
  const hit = await cached<ReviewOverview | ReviewChapter | null>('review', key);
  if (hit && hit.signature === sig) return json({ part, value: hit.body, byAi: hit.byAi });
  if (hit && Date.now() - hit.updatedAt < 60_000)
    throw new HttpError(429, 'Give it a minute before unwrapping again.');
  if (!entries.length) {
    await store('review', key, sig, null, false);
    return json({ part, value: null, byAi: false });
  }
  let value: ReviewOverview | ReviewChapter;
  let byAi = false;
  if (part === 'overview') {
    const written = await (await loadAi()).reviewOverview(year, entries);
    byAi = Boolean(written);
    value = written ?? plain.plainOverview(year, entries);
  } else {
    const written = await (await loadAi()).reviewChapter(`${label} ${year}`, entries);
    byAi = Boolean(written);
    value = written ?? plain.plainChapter(label, entries);
  }
  await store('review', key, sig, value, byAi);
  return json({ part, value, byAi });
}

async function shareReview(req: Request, year: number) {
  const p = await person(req);
  const input = await body<{ public: boolean }>(req);
  if (input.public === false) {
    await db()`DELETE FROM shares WHERE person_id = ${p.id} AND year = ${year}`;
    return json({ shareSlug: null });
  }
  const existing = await db()`SELECT slug FROM shares WHERE person_id = ${p.id} AND year = ${year}`;
  if (existing[0]) return json({ shareSlug: String(existing[0].slug) });
  const slug = code(10).toLowerCase();
  await db()`INSERT INTO shares (slug, person_id, year) VALUES (${slug}, ${p.id}, ${year})`;
  return json({ shareSlug: slug });
}

async function sharedReview(slug: string) {
  const rows = await db()`
    SELECT s.person_id, s.year, p.name FROM shares s JOIN people p ON p.id = s.person_id
    WHERE s.slug = ${slug}`;
  if (!rows[0]) throw new HttpError(404, 'This year in review is private or no longer shared.');
  const personId = String(rows[0].person_id),
    year = Number(rows[0].year);
  const review = await readReview(personId, year);
  const marks = await db()`
    SELECT to_char(day, 'YYYY-MM-DD') AS day, energy FROM entries
    WHERE person_id = ${personId} AND day BETWEEN ${`${year}-01-01`} AND ${`${year}-12-31`} ORDER BY day`;
  const shared: SharedReview = {
    year,
    name: String(rows[0].name) || 'Someone',
    overview: review.overview,
    chapters: review.chapters,
    marks: marks.map((m) => ({ day: String(m.day), energy: Number(m.energy) })),
  };
  return new Response(JSON.stringify({ review: shared }), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' },
  });
}

// ---------- teams ----------

async function createTeam(req: Request) {
  const p = await person(req);
  const name = cleanName((await body<{ name: string }>(req)).name) || 'Our team';
  const id = randomUUID();
  let teamCode = code(6);
  for (let i = 0; i < 5; i++) {
    const clash = await db()`SELECT 1 FROM teams WHERE code = ${teamCode}`;
    if (!clash.length) break;
    teamCode = code(6);
  }
  await db()`INSERT INTO teams (id, code, name) VALUES (${id}, ${teamCode}, ${name})`;
  await db()`INSERT INTO team_members (team_id, person_id) VALUES (${id}, ${p.id})`;
  return json({ team: { code: teamCode, name } }, 201);
}

async function joinTeam(req: Request) {
  const p = await person(req);
  const teamCode = String((await body<{ code: string }>(req)).code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const rows = await db()`SELECT id, code, name FROM teams WHERE code = ${teamCode}`;
  if (!rows[0]) throw new HttpError(404, 'No team uses that code. Check it with whoever invited you.');
  const count = await db()`SELECT count(*)::int AS n FROM team_members WHERE team_id = ${rows[0].id}`;
  if (Number(count[0].n) >= 24) throw new HttpError(409, 'This team is full at 24 people.');
  await db()`INSERT INTO team_members (team_id, person_id) VALUES (${rows[0].id}, ${p.id}) ON CONFLICT DO NOTHING`;
  return json({ team: { code: String(rows[0].code), name: String(rows[0].name) } });
}

async function teamMembers(personId: string, teamCode: string) {
  const team = await db()`
    SELECT t.id, t.code, t.name FROM teams t JOIN team_members m ON m.team_id = t.id
    WHERE t.code = ${teamCode} AND m.person_id = ${personId}`;
  if (!team[0]) throw new HttpError(404, 'You are not part of that team.');
  const people = await db()`
    SELECT p.id, p.name FROM people p JOIN team_members m ON m.person_id = p.id
    WHERE m.team_id = ${team[0].id} ORDER BY m.joined_at`;
  return { team: team[0], people };
}

async function getTeam(req: Request, url: URL, teamCode: string) {
  const p = await person(req);
  const today = todayFrom(url);
  const { team, people } = await teamMembers(p.id, teamCode);
  const ids = people.map((x) => String(x.id));
  const rows = await db()`
    SELECT person_id, to_char(day, 'YYYY-MM-DD') AS day, body, energy, tags, reflection FROM entries
    WHERE person_id = ANY(${ids}) AND day BETWEEN ${shiftDay(today, -34)} AND ${today}
    ORDER BY day`;
  const view: TeamView = {
    code: String(team.code),
    name: String(team.name),
    members: people.map((x) => {
      const mine = rows.filter((r) => String(r.person_id) === String(x.id));
      const find = (d: string) => {
        const r = mine.find((m) => m.day === d);
        return r ? { ...toEntry(r), reflection: null } : null;
      };
      return {
        id: String(x.id),
        name: String(x.name) || 'Unnamed',
        you: String(x.id) === p.id,
        marks: mine.map((m) => ({ day: String(m.day), energy: Number(m.energy) })),
        today: find(today),
        yesterday: find(shiftDay(today, -1)),
      };
    }),
    brief: null,
  };
  const hit = await cached<{ text: string }>('team', `${team.id}:${today}`);
  if (hit) view.brief = { text: hit.body.text, byAi: hit.byAi };
  return json({ team: view });
}

async function writeTeamBrief(req: Request, url: URL, teamCode: string) {
  const p = await person(req);
  const today = todayFrom(url);
  const { team, people } = await teamMembers(p.id, teamCode);
  const ids = people.map((x) => String(x.id));
  const rows = await db()`
    SELECT person_id, to_char(day, 'YYYY-MM-DD') AS day, body, energy, tags, reflection FROM entries
    WHERE person_id = ANY(${ids}) AND day BETWEEN ${shiftDay(today, -1)} AND ${today} ORDER BY day`;
  const members = people.map((x) => ({
    name: String(x.name) || 'Unnamed',
    lines: rows.filter((r) => String(r.person_id) === String(x.id)).map(toEntry),
  }));
  const key = `${team.id}:${today}`;
  const sig = signature(members.flatMap((m) => m.lines.map((l) => ({ ...l, body: m.name + l.body }))));
  const hit = await cached<{ text: string }>('team', key);
  if (hit && hit.signature === sig) return json({ brief: { text: hit.body.text, byAi: hit.byAi } });
  if (hit && Date.now() - hit.updatedAt < 30_000)
    return json({ brief: { text: hit.body.text, byAi: hit.byAi } });
  const anyLines = members.some((m) => m.lines.length);
  const written = anyLines ? await (await loadAi()).teamBrief(today, members) : null;
  const text = written ?? plain.plainTeamBrief(members);
  await store('team', key, sig, { text }, Boolean(written));
  return json({ brief: { text, byAi: Boolean(written) } });
}

async function leaveTeam(req: Request, teamCode: string) {
  const p = await person(req);
  const { team } = await teamMembers(p.id, teamCode);
  await db()`DELETE FROM team_members WHERE team_id = ${team.id} AND person_id = ${p.id}`;
  const left = await db()`SELECT count(*)::int AS n FROM team_members WHERE team_id = ${team.id}`;
  if (Number(left[0].n) === 0) await db()`DELETE FROM teams WHERE id = ${team.id}`;
  return json({ left: teamCode });
}

// ---------- ask your life ----------

async function ask(req: Request) {
  const p = await person(req);
  const input = await body<{ question: string; today: string; history: AskTurn[] }>(req);
  const question = cleanLine(input.question).slice(0, 300);
  if (!question) throw new HttpError(400, 'Type or say a question first.');
  const today = isDay(input.today) ? input.today : new Date().toISOString().slice(0, 10);
  const history = (Array.isArray(input.history) ? input.history : [])
    .filter((t) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string')
    .slice(-6)
    .map((t) => ({ role: t.role, text: t.text.slice(0, 600) })) as AskTurn[];
  const entries = (await entriesBetween(p.id, shiftDay(today, -800), today)).slice(-1200);
  if (!entries.length)
    return json({ result: { answer: 'Your diary is empty. Write or say what you did today, then ask me about it.', sources: [], byAi: false } satisfies AskAnswer });
  const written = await (await loadAi()).askLife(question, today, entries, history);
  const base = written ?? { ...plain.plainAsk(question, entries) };
  const byDay = new Map(entries.map((e) => [e.day, e.body]));
  const result: AskAnswer = {
    answer: base.answer,
    sources: base.days.map((day) => ({ day, body: byDay.get(day) ?? '' })),
    byAi: Boolean(written),
  };
  return json({ result });
}

// ---------- reminders ----------

const hourOrNull = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 23 ? v : null);

async function pushKey() {
  return json({ key: process.env.VAPID_PUBLIC_KEY ?? null });
}

async function getPush(req: Request, url: URL) {
  const p = await person(req);
  const endpoint = url.searchParams.get('endpoint') ?? '';
  const rows = await db()`SELECT evening_hour, morning_hour FROM push_devices WHERE person_id = ${p.id} AND endpoint = ${endpoint}`;
  return json({
    prefs: {
      subscribed: Boolean(rows[0]),
      eveningHour: rows[0] ? (rows[0].evening_hour as number | null) : 21,
      morningHour: rows[0] ? (rows[0].morning_hour as number | null) : 8,
    },
  });
}

async function putPush(req: Request) {
  const p = await person(req);
  const input = await body<{
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
    tz: string;
    eveningHour: number | null;
    morningHour: number | null;
  }>(req);
  const sub = input.subscription;
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth || !/^https:\/\//.test(sub.endpoint))
    throw new HttpError(400, 'This browser did not give a valid notification address.');
  let tz = 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: String(input.tz) });
    tz = String(input.tz);
  } catch {
    /* keep UTC */
  }
  await db()`
    INSERT INTO push_devices (endpoint, person_id, p256dh, auth, tz, evening_hour, morning_hour)
    VALUES (${sub.endpoint}, ${p.id}, ${sub.keys.p256dh}, ${sub.keys.auth}, ${tz}, ${hourOrNull(input.eveningHour)}, ${hourOrNull(input.morningHour)})
    ON CONFLICT (endpoint) DO UPDATE
      SET person_id = EXCLUDED.person_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, tz = EXCLUDED.tz,
          evening_hour = EXCLUDED.evening_hour, morning_hour = EXCLUDED.morning_hour`;
  return json({ ok: true });
}

async function deletePush(req: Request) {
  const p = await person(req);
  const endpoint = String((await body<{ endpoint: string }>(req)).endpoint ?? '');
  await db()`DELETE FROM push_devices WHERE person_id = ${p.id} AND endpoint = ${endpoint}`;
  return json({ ok: true });
}

// ---------- voice ----------

async function transcribeRoute(req: Request) {
  const p = await person(req);
  if (!process.env.GEMINI_API_KEY) return json({ error: 'Server transcription is not connected.', code: 'voice_unavailable' }, 503);
  const type = (req.headers.get('content-type') ?? '').split(';')[0].trim();
  if (!/^audio\/(wav|x-wav|wave|mpeg|mp3|ogg|flac|aac|mp4|webm)$/.test(type))
    throw new HttpError(415, 'Send the recording as audio.');
  const audio = Buffer.from(await req.arrayBuffer());
  if (audio.length < 2000) throw new HttpError(400, 'That recording was too short to hear.');
  if (audio.length > 4_500_000) throw new HttpError(413, 'Recordings can be up to about 2 minutes. Say it in two parts.');
  // Names and terms the person actually uses help the model spell them right.
  const [recent, mates] = await Promise.all([
    db()`SELECT body FROM entries WHERE person_id = ${p.id} ORDER BY day DESC LIMIT 6`,
    db()`SELECT DISTINCT p2.name FROM team_members a JOIN team_members b ON b.team_id = a.team_id JOIN people p2 ON p2.id = b.person_id WHERE a.person_id = ${p.id} AND p2.name <> '' LIMIT 12`,
  ]);
  const caps = new Set<string>();
  for (const r of recent) for (const w of String(r.body).match(/\b[A-Z][A-Za-z0-9+#.-]{2,}\b/g) ?? []) caps.add(w);
  const hints = [p.name, ...mates.map((m) => String(m.name)), ...caps].filter(Boolean).slice(0, 30);
  try {
    const { transcribe } = await import('../../server/transcribe.ts');
    const started = Date.now();
    const text = await transcribe(audio, type === 'audio/x-wav' || type === 'audio/wave' ? 'audio/wav' : type, hints, req.headers.get('x-transcribe-model') ?? undefined);
    const ms = Date.now() - started;
    if (text === null) return json({ error: 'Server transcription is not connected.', code: 'voice_unavailable' }, 503);
    if (!text) return json({ error: 'I could not hear any speech in that recording. Try again a little closer to the mic.', code: 'no_speech' }, 422);
    return json({ text, ms });
  } catch (e) {
    console.error('transcription failed', e);
    return json({ error: 'Transcription is busy right now. Your recording is still on screen; try again.', code: 'busy' }, 502);
  }
}

// ---------- month review ----------

async function monthRoute(req: Request, ym: string) {
  const p = await person(req);
  const from = `${ym}-01`;
  const next = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5)), 1)).toISOString().slice(0, 10);
  const to = shiftDay(next, -1);
  const entries = await entriesBetween(p.id, from, to);
  if (!entries.length) return json({ review: null });
  const label = new Date(from + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const key = `${p.id}:${ym}`;
  const sig = signature(entries);
  const hit = await cached<MonthReview>('month', key);
  if (hit && hit.signature === sig && (hit.byAi || !aiAvailable())) return json({ review: hit.body });
  if (hit && hit.byAi && Date.now() - hit.updatedAt < 45_000) return json({ review: hit.body });
  const written = await (await loadAi()).monthReview(label, entries);
  const review: MonthReview = written ? { ...written, byAi: true } : plain.plainMonth(label, entries);
  await store('month', key, sig, review, review.byAi);
  return json({ review });
}

// ---------- router ----------

export default async (req: Request) => {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const [a, b, c] = parts;
  const m = req.method;
  try {
    if (a === 'session' && m === 'POST' && !b) return await createPerson(req);
    if (a === 'me' && !b) {
      if (m === 'GET') return await me(req);
      if (m === 'PATCH') return await rename(req);
      if (m === 'DELETE') return await forget(req);
    }
    if (a === 'export' && m === 'GET') return await exportAll(req);
    if (a === 'entries') {
      if (!b && m === 'GET') return await listEntries(req, url);
      if (isDay(b) && c === 'read' && m === 'POST') return await readEntry(req, b);
      if (isDay(b) && !c) {
        if (m === 'PUT') return await saveEntry(req, b);
        if (m === 'DELETE') return await deleteEntry(req, b);
      }
    }
    if (a === 'transcribe' && m === 'POST') return await transcribeRoute(req);
    if (a === 'month' && isMonth(b) && m === 'POST') return await monthRoute(req, b);
    if (a === 'ask' && m === 'POST') return await ask(req);
    if (a === 'push') {
      if (b === 'key' && m === 'GET') return await pushKey();
      if (!b && m === 'GET') return await getPush(req, url);
      if (!b && m === 'PUT') return await putPush(req);
      if (!b && m === 'DELETE') return await deletePush(req);
    }
    if (a === 'brief' && m === 'GET') return await brief(req, url);
    if (a === 'review' && /^\d{4}$/.test(b ?? '')) {
      const year = Number(b);
      if (!c && m === 'GET') return await getReview(req, year);
      if (c === 'share' && m === 'POST') return await shareReview(req, year);
      if (REVIEW_PARTS.includes(c as ReviewPart) && m === 'POST')
        return await writeReviewPart(req, year, c as ReviewPart);
    }
    if (a === 'shared' && b && /^[a-z0-9]{10}$/.test(b) && m === 'GET') return await sharedReview(b);
    if (a === 'teams') {
      if (!b && m === 'POST') return await createTeam(req);
      if (b === 'join' && m === 'POST') return await joinTeam(req);
      if (b && /^[A-Z0-9]{6}$/.test(b)) {
        if (!c && m === 'GET') return await getTeam(req, url, b);
        if (c === 'brief' && m === 'POST') return await writeTeamBrief(req, url, b);
        if (c === 'membership' && m === 'DELETE') return await leaveTeam(req, b);
      }
    }
    return json({ error: 'Not found.' }, 404);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: 'Something went wrong on our side. Try again in a moment.' }, 500);
  }
};
