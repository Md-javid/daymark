import { getDatabase } from '@netlify/database';
import type { Config } from '@netlify/functions';
import webpush from 'web-push';
import { shiftDay } from '../../shared/types.ts';
import type { Entry, Tag } from '../../shared/types.ts';
import { plainBrief } from '../../server/plain.ts';

// Runs every 30 minutes on Netlify. Sends each device its evening nudge and morning note
// during the hour the person picked, in their own time zone, at most once per day.
export const config: Config = { schedule: '*/30 * * * *' };

function local(tz: string, now: Date) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

export default async () => {
  const pub = process.env.VAPID_PUBLIC_KEY,
    priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return new Response('VAPID keys are not set; no reminders sent.');
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? 'mailto:hello@example.com', pub, priv);
  const { sql } = getDatabase();
  const devices = await sql`SELECT d.*, p.name FROM push_devices d JOIN people p ON p.id = d.person_id`;
  const now = new Date();
  let sent = 0;

  for (const d of devices) {
    const { day, hour } = local(String(d.tz), now);
    const lastEvening = d.last_evening ? new Date(d.last_evening as string).toISOString().slice(0, 10) : '';
    const lastMorning = d.last_morning ? new Date(d.last_morning as string).toISOString().slice(0, 10) : '';
    let payload: { title: string; body: string; url: string; tag: string } | null = null;
    let column: 'last_evening' | 'last_morning' | null = null;

    if (d.evening_hour !== null && hour === Number(d.evening_hour) && lastEvening !== day) {
      const rows = await sql`SELECT 1 FROM entries WHERE person_id = ${d.person_id} AND day = ${day}`;
      column = 'last_evening';
      if (!rows.length)
        payload = { title: 'Daymark', body: 'Nothing logged today yet. Say or write what moved.', url: '/', tag: 'evening' };
    } else if (d.morning_hour !== null && hour === Number(d.morning_hour) && lastMorning !== day) {
      column = 'last_morning';
      const rows = await sql`
        SELECT to_char(day, 'YYYY-MM-DD') AS day, body, energy, tags FROM entries
        WHERE person_id = ${d.person_id} AND day BETWEEN ${shiftDay(day, -13)} AND ${shiftDay(day, -1)} ORDER BY day`;
      const entries: Entry[] = rows.map((r) => ({
        day: String(r.day), body: String(r.body), energy: Number(r.energy),
        tags: (typeof r.tags === 'string' ? JSON.parse(r.tags) : r.tags) as Tag[], reflection: null,
      }));
      if (entries.length || true) {
        const cached = await sql`SELECT body FROM writings WHERE scope = 'brief' AND key = ${d.person_id + ':' + day}`;
        const cachedBody = cached[0] ? (typeof cached[0].body === 'string' ? JSON.parse(cached[0].body as string) : cached[0].body) : null;
        const brief = cachedBody ?? plainBrief(day, entries);
        const missed = !entries.some((e) => e.day === shiftDay(day, -1));
        const parts = [
          missed ? 'You did not log yesterday.' : '',
          brief.carryover ? `Still open: ${brief.carryover}.` : '',
          brief.focus,
        ].filter(Boolean);
        payload = { title: 'Good morning', body: parts.join(' ').slice(0, 220), url: '/', tag: 'morning' };
      }
    }

    if (!column) continue;
    if (payload) {
      try {
        await webpush.sendNotification(
          { endpoint: String(d.endpoint), keys: { p256dh: String(d.p256dh), auth: String(d.auth) } },
          JSON.stringify(payload),
          { TTL: 6 * 3600 },
        );
        sent++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await sql`DELETE FROM push_devices WHERE endpoint = ${d.endpoint}`;
          continue;
        }
        console.error('push failed', status);
      }
    }
    if (column === 'last_evening') await sql`UPDATE push_devices SET last_evening = ${day} WHERE endpoint = ${d.endpoint}`;
    else await sql`UPDATE push_devices SET last_morning = ${day} WHERE endpoint = ${d.endpoint}`;
  }
  return new Response(`Checked ${devices.length} devices, sent ${sent}.`);
};
