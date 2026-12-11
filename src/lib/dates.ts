import { shiftDay } from '../../shared/types';
export { shiftDay };

const pad = (n: number) => String(n).padStart(2, '0');
export const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const asDate = (day: string) => new Date(day + 'T12:00:00');

export const longDate = (day: string) =>
  asDate(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
export const shortDate = (day: string) =>
  asDate(day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const weekday = (day: string) => asDate(day).toLocaleDateString(undefined, { weekday: 'long' });
export const monthName = (month: number) =>
  new Date(2026, month, 1).toLocaleDateString(undefined, { month: 'long' });

export function relativeDay(day: string, today: string) {
  if (day === today) return 'Today';
  if (day === shiftDay(today, -1)) return 'Yesterday';
  const diff = Math.round((asDate(today).getTime() - asDate(day).getTime()) / 86_400_000);
  return diff < 7 ? weekday(day) : shortDate(day);
}

export function daysOfYear(year: number) {
  const days: string[] = [];
  for (let d = `${year}-01-01`; d.startsWith(String(year)); d = shiftDay(d, 1)) days.push(d);
  return days;
}

/** Consecutive written days ending today, or ending yesterday if today is still open. */
export function currentRun(written: Set<string>, today: string) {
  let day = written.has(today) ? today : shiftDay(today, -1);
  let run = 0;
  while (written.has(day)) {
    run++;
    day = shiftDay(day, -1);
  }
  return run;
}

export function longestRun(days: string[]) {
  const sorted = [...days].sort();
  let best = 0,
    run = 0,
    prev = '';
  for (const d of sorted) {
    run = prev && shiftDay(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}
