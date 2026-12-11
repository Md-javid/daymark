export const TAGS = [
  'shipped',
  'fixed',
  'learned',
  'planned',
  'helped',
  'met',
  'wrote',
  'blocked',
  'rested',
] as const;
export type Tag = (typeof TAGS)[number];

export const MAX_LINE = 400;

export interface Person {
  id: string;
  name: string;
  createdAt: string;
}

export interface Entry {
  day: string; // YYYY-MM-DD, the writer's local date
  body: string;
  energy: number; // 1..5
  tags: Tag[];
  reflection: string | null;
}

export interface Brief {
  summary: string;
  focus: string;
  carryover: string | null;
  byAi: boolean;
}

export type ReviewPart = 'overview' | 'q1' | 'q2' | 'q3' | 'q4';
export const REVIEW_PARTS: ReviewPart[] = ['overview', 'q1', 'q2', 'q3', 'q4'];

export interface ReviewOverview {
  title: string;
  summary: string;
  themes: string[];
  keepers: { day: string; line: string; why: string }[];
}
export interface ReviewChapter {
  heading: string;
  body: string;
}
export interface Review {
  year: number;
  overview: ReviewOverview | null;
  chapters: Partial<Record<'q1' | 'q2' | 'q3' | 'q4', ReviewChapter>>;
  shareSlug: string | null;
  byAi: boolean;
}

export interface SharedReview {
  year: number;
  name: string;
  overview: ReviewOverview | null;
  chapters: Partial<Record<'q1' | 'q2' | 'q3' | 'q4', ReviewChapter>>;
  marks: { day: string; energy: number }[];
}

export interface TeamSummary {
  code: string;
  name: string;
}

export interface TeamMember {
  id: string;
  name: string;
  you: boolean;
  marks: { day: string; energy: number }[];
  today: Entry | null;
  yesterday: Entry | null;
}

export interface TeamView {
  code: string;
  name: string;
  members: TeamMember[];
  brief: { text: string; byAi: boolean } | null;
}

export const isDay = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value + 'T00:00:00Z'));

export function shiftDay(day: string, by: number): string {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

export interface AskSource {
  day: string;
  body: string;
}
export interface AskAnswer {
  answer: string;
  sources: AskSource[];
  byAi: boolean;
}
export interface AskTurn {
  role: 'user' | 'assistant';
  text: string;
}
export interface ReminderPrefs {
  subscribed: boolean;
  eveningHour: number | null;
  morningHour: number | null;
}

export interface MonthReview {
  headline: string;
  summary: string;
  wins: string[];
  open: string[];
  rhythm: string;
  byAi: boolean;
}
export const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
