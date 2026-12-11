import { api, ApiError } from './api';
import type { Entry } from '../../shared/types';

// Lines that were typed or spoken but not yet confirmed by the server. They live in localStorage,
// so a closed tab, a dead connection, or a server hiccup never loses what you said.
const KEY = 'daymark-pending';
export interface Pending {
  day: string;
  body: string;
  energy: number;
}
const read = (): Pending[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const write = (list: Pending[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(-40)));
  } catch {
    /* storage unavailable */
  }
};
export const pendingList = read;
export const addPending = (p: Pending) => write([...read().filter((x) => x.day !== p.day), p]);
export const removePending = (day: string, body: string) =>
  write(read().filter((x) => !(x.day === day && x.body === body)));

let flushing = false;
/** Send everything waiting. Returns the entries the server confirmed. */
export async function flushPending(today: string): Promise<Entry[]> {
  if (flushing) return [];
  flushing = true;
  const saved: Entry[] = [];
  try {
    for (const p of read()) {
      try {
        const { entry } = await api.save(p.day, p.body, p.energy, today);
        removePending(p.day, p.body);
        saved.push(entry);
      } catch (e) {
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429)
          removePending(p.day, p.body); // the server will never accept this one
        else break; // offline or busy: keep the rest for next time
      }
    }
  } finally {
    flushing = false;
  }
  return saved;
}
