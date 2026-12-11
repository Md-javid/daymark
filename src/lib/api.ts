import type {
  AskAnswer,
  AskTurn,
  Brief,
  Entry,
  MonthReview,
  Person,
  ReminderPrefs,
  Review,
  ReviewChapter,
  ReviewOverview,
  ReviewPart,
  SharedReview,
  TeamSummary,
  TeamView,
} from '../../shared/types';

const KEY = 'daymark-key';

export const storage = {
  get(key: string) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      /* Private browsing: the session lasts for this tab only. */
    }
  },
};

let token = storage.get(KEY);
let onSignedOut: () => void = () => {};
export const deviceKey = () => token;
export function setDeviceKey(value: string | null) {
  token = value;
  storage.set(KEY, value);
}
export const whenSignedOut = (fn: () => void) => (onSignedOut = fn);

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api' + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(auth && token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'You appear to be offline. Your line is still here; save again when you reconnect.');
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && auth) onSignedOut();
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'Something went wrong. Try again.', data.code);
  return data as T;
}

export const api = {
  createPerson: (name: string) =>
    call<{ token: string; person: Person }>('POST', '/session', { name }, false),
  me: () => call<{ person: Person; teams: TeamSummary[]; ai: boolean; voice: boolean }>('GET', '/me'),
  rename: (name: string) => call<{ person: Person }>('PATCH', '/me', { name }),
  forget: () => call<{ deleted: boolean }>('DELETE', '/me'),
  entries: (from: string, to: string) =>
    call<{ entries: Entry[] }>('GET', `/entries?from=${from}&to=${to}`),
  save: (day: string, body: string, energy: number, today: string) =>
    call<{ entry: Entry; needsReading: boolean }>('PUT', `/entries/${day}`, { body, energy, today }),
  readEntry: (day: string) => call<{ entry: Entry; byAi: boolean }>('POST', `/entries/${day}/read`),
  transcribe: async (audio: Blob) => {
    let response: Response;
    try {
      response = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': audio.type || 'audio/wav', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: audio,
      });
    } catch {
      throw new ApiError(0, 'You appear to be offline. The recording is kept; try again when you reconnect.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(response.status, data.error ?? 'Transcription failed.', data.code);
    return data as { text: string };
  },
  month: (ym: string) => call<{ review: MonthReview | null }>('POST', `/month/${ym}`),
  remove: (day: string) => call<{ deleted: string }>('DELETE', `/entries/${day}`),
  brief: (today: string) => call<{ brief: Brief }>('GET', `/brief?today=${today}`),
  review: (year: number) => call<{ review: Review }>('GET', `/review/${year}`),
  writeReview: (year: number, part: ReviewPart) =>
    call<{ part: ReviewPart; value: ReviewOverview | ReviewChapter | null; byAi: boolean }>(
      'POST',
      `/review/${year}/${part}`,
    ),
  share: (year: number, isPublic: boolean) =>
    call<{ shareSlug: string | null }>('POST', `/review/${year}/share`, { public: isPublic }),
  shared: (slug: string) => call<{ review: SharedReview }>('GET', `/shared/${slug}`, undefined, false),
  createTeam: (name: string) => call<{ team: TeamSummary }>('POST', '/teams', { name }),
  joinTeam: (code: string) => call<{ team: TeamSummary }>('POST', '/teams/join', { code }),
  team: (code: string, today: string) => call<{ team: TeamView }>('GET', `/teams/${code}?today=${today}`),
  teamBrief: (code: string, today: string) =>
    call<{ brief: { text: string; byAi: boolean } }>('POST', `/teams/${code}/brief?today=${today}`),
  leaveTeam: (code: string) => call<{ left: string }>('DELETE', `/teams/${code}/membership`),
  ask: (question: string, today: string, history: AskTurn[]) =>
    call<{ result: AskAnswer }>('POST', '/ask', { question, today, history }),
  pushKey: () => call<{ key: string | null }>('GET', '/push/key', undefined, false),
  pushPrefs: (endpoint: string) =>
    call<{ prefs: ReminderPrefs }>('GET', `/push?endpoint=${encodeURIComponent(endpoint)}`),
  savePush: (subscription: unknown, tz: string, eveningHour: number | null, morningHour: number | null) =>
    call<{ ok: boolean }>('PUT', '/push', { subscription, tz, eveningHour, morningHour }),
  removePush: (endpoint: string) => call<{ ok: boolean }>('DELETE', '/push', { endpoint }),
  exportUrl: '/api/export',
};
