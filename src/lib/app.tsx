import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Entry, Person, TeamSummary } from '../../shared/types';
import { api, deviceKey, setDeviceKey, whenSignedOut } from './api';
import { localToday, shiftDay } from './dates';
import { flushPending, pendingList } from './pending';

export { Link, navigate, usePath } from './app-link';

// ---------- today, kept fresh across midnight ----------

export function useToday() {
  const [today, setToday] = useState(localToday);
  useEffect(() => {
    const check = () => setToday(localToday());
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return today;
}

// ---------- session ----------

interface Session {
  status: 'loading' | 'out' | 'in';
  person: Person | null;
  teams: TeamSummary[];
  ai: boolean;
  voice: boolean;
  today: string;
  entries: Map<string, Entry>;
  entriesReady: boolean;
  start: (name: string) => Promise<void>;
  restore: (key: string) => Promise<void>;
  signOut: () => void;
  refresh: () => Promise<void>;
  putEntry: (entry: Entry) => void;
  dropEntry: (day: string) => void;
  setPerson: (p: Person) => void;
}

const SessionContext = createContext<Session | null>(null);
export const useSession = () => useContext(SessionContext)!;

export function SessionProvider({ children }: { children: ReactNode }) {
  const today = useToday();
  const [status, setStatus] = useState<Session['status']>(deviceKey() ? 'loading' : 'out');
  const [person, setPerson] = useState<Person | null>(null);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [ai, setAi] = useState(false);
  const [voice, setVoice] = useState(false);
  const [entries, setEntries] = useState(new Map<string, Entry>());
  const [entriesReady, setEntriesReady] = useState(false);

  const signOut = useCallback(() => {
    setDeviceKey(null);
    setPerson(null);
    setTeams([]);
    setEntries(new Map());
    setEntriesReady(false);
    setStatus('out');
  }, []);
  useEffect(() => {
    whenSignedOut(signOut);
  }, [signOut]);

  const refresh = useCallback(async () => {
    if (!deviceKey()) return;
    const me = await api.me();
    setPerson(me.person);
    setTeams(me.teams);
    setAi(me.ai);
    setVoice(me.voice);
    setStatus('in');
  }, []);

  useEffect(() => {
    if (status === 'out') return;
    refresh().catch(() => setStatus((s) => (deviceKey() ? 'in' : s)));
  }, [refresh, status === 'out']); // eslint-disable-line react-hooks/exhaustive-deps

  // One request covers this year and the same days last year ("on this day").
  useEffect(() => {
    if (status !== 'in') return;
    const from = `${Number(today.slice(0, 4)) - 1}-${today.slice(5)}`;
    api
      .entries(shiftDay(from, -7), today)
      .then(({ entries: list }) => {
        const map = new Map(list.map((e) => [e.day, e]));
        // Lines that are still waiting to sync stay visible and win over older server copies.
        for (const p of pendingList()) map.set(p.day, { day: p.day, body: p.body, energy: p.energy, tags: [], reflection: null });
        setEntries(map);
        setEntriesReady(true);
      })
      .catch(() => setEntriesReady(true));
  }, [status, today]);

  // Send anything that was saved while offline, now and whenever the connection comes back.
  useEffect(() => {
    if (status !== 'in') return;
    const run = () =>
      void flushPending(today).then((saved) =>
        saved.length && setEntries((m) => saved.reduce((next, e) => new Map(next).set(e.day, e), m)),
      );
    run();
    window.addEventListener('online', run);
    const timer = setInterval(run, 30_000);
    return () => {
      window.removeEventListener('online', run);
      clearInterval(timer);
    };
  }, [status, today]);

  const value = useMemo<Session>(
    () => ({
      status,
      person,
      teams,
      ai,
      voice,
      today,
      entries,
      entriesReady,
      start: async (name) => {
        const created = await api.createPerson(name);
        setDeviceKey(created.token);
        setPerson(created.person);
        setEntries(new Map());
        setEntriesReady(true);
        setStatus('in');
        window.scrollTo({ top: 0 });
      },
      restore: async (key) => {
        const previous = deviceKey();
        setDeviceKey(key.trim());
        try {
          await refresh();
          setEntriesReady(false);
        } catch (e) {
          setDeviceKey(previous);
          throw e;
        }
      },
      signOut,
      refresh,
      putEntry: (entry) => setEntries((m) => new Map(m).set(entry.day, entry)),
      dropEntry: (day) =>
        setEntries((m) => {
          const next = new Map(m);
          next.delete(day);
          return next;
        }),
      setPerson,
    }),
    [status, person, teams, ai, voice, today, entries, entriesReady, signOut, refresh],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

// ---------- theme ----------

export type Theme = 'system' | 'light' | 'dark';
export function applyTheme(theme: Theme) {
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
}
