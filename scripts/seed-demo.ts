// Fills a local Daymark with a believable year of lines, for demos and screenshots.
// Usage: npx tsx scripts/seed-demo.ts "<connection string>" "<person name>"
import pg from 'pg';
import { plainTags } from '../server/plain.ts';

const [connectionString, name = 'Maya'] = process.argv.slice(2);
if (!connectionString) throw new Error('Pass the local connection string from `netlify database connect --json`.');

const arcs: [number, string[]][] = [
  [1, ['Wrote the Q1 plan for the billing rewrite', 'Mapped every place we touch the old invoice table', 'Paired with Sam on the migration spike', 'Read the Stripe docs on usage records end to end', 'Blocked on legal sign-off for the new terms page', 'Drafted the RFC for event-sourced invoices']],
  [2, ['Shipped the invoice preview behind a flag', 'Fixed a rounding bug in VAT that dated back to 2023', 'Ran the billing design review with finance', 'Helped Priya debug her first deploy', 'Slow day, mostly meetings about pricing', 'Migrated 40 percent of accounts to the new ledger']],
  [3, ['Finished the ledger migration with zero diffs', 'Shipped usage-based billing to the first ten customers', 'Wrote the postmortem for the double-charge incident', 'Learned how our queue retries actually work', 'Rested. Took Friday off after launch week']],
  [4, ['Started onboarding: first interviews with new users', 'Drafted the onboarding checklist with design', 'Fixed the empty state that confused half of trial users', 'Paired with Leo on the activation funnel query', 'Blocked waiting on analytics events from mobile']],
  [5, ['Shipped the new onboarding checklist to everyone', 'Activation up four points in the first week', 'Wrote docs for the checklist API', 'Mentored Priya through her first on-call shift', 'Cleaned up three years of feature flags']],
  [6, ['Planned the mid-year roadmap with Ana', 'Spiked on a search index for the help center', 'Fixed the flaky payments test, finally', 'Gave a talk on our billing migration at the meetup', 'Quiet week, read two chapters of Designing Data-Intensive Applications']],
  [7, ['Holiday in Lisbon', 'Back from leave, caught up on 200 notifications', 'Shipped help center search', 'Helped support triage the search feedback', 'Fixed relevance for short queries']],
  [8, ['Kicked off the reliability quarter', 'Wrote runbooks for the three noisiest alerts', 'Cut p95 latency on the dashboard by 40 percent', 'Blocked on the database upgrade window', 'Ran the first game day with the platform team']],
  [9, ['Upgraded Postgres with eleven minutes of read-only', 'Wrote the upgrade retro, mostly good news', 'Paired with Sam on connection pooling', 'Learned more about vacuum than I ever wanted to', 'Fixed the alert that paged us every Sunday']],
  [10, ['Planned the team offsite agenda', 'Offsite: we agreed to own onboarding end to end', 'Shipped the import tool for spreadsheets', 'Helped two customers migrate from the old importer', 'Wrote the hiring loop for the new frontend role']],
  [11, ['Interviewed three frontend candidates', 'Shipped bulk edit for invoices', 'Fixed the timezone bug in monthly statements', 'Blocked on a vendor API that returns 500 on Mondays', 'Paired with our new hire Kai on his first ticket']],
  [12, ['Wrote the year-end summary for the team', 'Shipped the new onboarding flow and finally fixed the flaky payments test', 'Planned Q1 with Ana, billing again', 'Helped Kai ship his first feature']],
];

const client = new pg.Client({ connectionString });
await client.connect();
const { rows } = await client.query('SELECT id FROM people WHERE name = $1 ORDER BY created_at LIMIT 1', [name]);
if (!rows[0]) throw new Error(`No person named ${name}. Start one in the app first.`);
const personId = rows[0].id;

let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const today = new Date();
let count = 0;
for (let d = new Date(today.getFullYear(), 0, 1); d < today; d.setDate(d.getDate() + 1)) {
  const weekday = d.getDay();
  const workday = weekday > 0 && weekday < 6;
  if (rand() > (workday ? 0.82 : 0.08)) continue;
  const month = d.getMonth() + 1;
  const pool = arcs.find(([m]) => m === month)![1];
  const body = pool[Math.floor(rand() * pool.length)];
  const energy = /blocked|slow|meetings/i.test(body) ? 2 : /shipped|finished|finally/i.test(body) ? 5 : 2 + Math.floor(rand() * 3);
  const day = `${d.getFullYear()}-${String(month).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await client.query(
    `INSERT INTO entries (person_id, day, body, energy, tags) VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (person_id, day) DO NOTHING`,
    [personId, day, body, energy, JSON.stringify(plainTags(body))],
  );
  count++;
}
await client.end();
console.log(`Seeded ${count} days for ${name}.`);
