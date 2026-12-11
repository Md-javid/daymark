import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TeamView } from '../../shared/types';
import { Barcode } from '../components/Barcode';
import { api, ApiError } from '../lib/api';
import { Link, navigate, useSession } from '../lib/app';
import { shiftDay } from '../lib/dates';

function StartOrJoin({ initialCode = '' }: { initialCode?: string }) {
  const { refresh } = useSession();
  const [name, setName] = useState('');
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [error, setError] = useState('');
  const run = async (kind: 'create' | 'join') => {
    setBusy(kind);
    setError('');
    try {
      const { team } = kind === 'create' ? await api.createTeam(name) : await api.joinTeam(code);
      await refresh();
      navigate('/team/' + team.code, true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That did not work. Try again.');
    } finally {
      setBusy(null);
    }
  };
  return (
    <main className="page team" id="main">
      <h1>Team</h1>
      <p className="intro">
        Share your daily line with the people you work with. Everyone sees each other’s line for today and yesterday, and Daymark writes a short team brief each morning.
      </p>
      <div className="two-forms">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run('join');
          }}
        >
          <h2>Join with a code</h2>
          <label className="field">
            <span>Team code</span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              placeholder="6 characters"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="code"
            />
          </label>
          <button className="solid" disabled={code.length !== 6 || busy !== null}>
            {busy === 'join' ? 'Joining' : 'Join team'}
          </button>
        </form>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run('create');
          }}
        >
          <h2>Start a team</h2>
          <label className="field">
            <span>Team name</span>
            <input value={name} maxLength={32} onChange={(e) => setName(e.target.value)} placeholder="Platform" />
          </label>
          <button className="outline" disabled={busy !== null}>
            {busy === 'create' ? 'Starting' : 'Start team'}
          </button>
        </form>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}

function TeamPage({ code }: { code: string }) {
  const { today, teams, refresh, entries } = useSession();
  const [team, setTeam] = useState<TeamView | null>(null);
  const [error, setError] = useState('');
  const [writing, setWriting] = useState(false);
  const [copied, setCopied] = useState(false);
  const days = useMemo(() => Array.from({ length: 35 }, (_, i) => shiftDay(today, i - 34)), [today]);

  const load = useCallback(() => {
    api
      .team(code, today)
      .then((r) => setTeam(r.team))
      .catch((e) => setError(e instanceof ApiError ? e.message : 'This team could not be loaded.'));
  }, [code, today]);
  useEffect(load, [load, entries.get(today)?.body]);
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), 60_000);
    return () => clearInterval(timer);
  }, [load]);

  const writeBrief = async () => {
    setWriting(true);
    try {
      const { brief } = await api.teamBrief(code, today);
      setTeam((t) => (t ? { ...t, brief } : t));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The brief could not be written.');
    } finally {
      setWriting(false);
    }
  };
  useEffect(() => {
    if (team && !team.brief && team.members.some((m) => m.today || m.yesterday)) void writeBrief();
  }, [team?.code]); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = async () => {
    if (!confirm(`Leave ${team?.name}? Your lines stay yours; the team just stops seeing them.`)) return;
    await api.leaveTeam(code);
    await refresh();
    navigate('/team', true);
  };
  const invite = `${location.origin}/join/${code}`;

  if (error && !team)
    return (
      <main className="page team" id="main">
        <h1>Team</h1>
        <p className="error">{error}</p>
        <Link href="/team">Back to teams</Link>
      </main>
    );
  if (!team) return <main className="page team" id="main" aria-busy="true" />;

  const wroteToday = team.members.filter((m) => m.today).length;
  return (
    <main className="page team" id="main">
      <div className="year-head">
        <h1>{team.name}</h1>
        {teams.length > 1 && (
          <nav className="year-switch" aria-label="Your teams">
            {teams
              .filter((t) => t.code !== code)
              .map((t) => (
                <Link key={t.code} href={'/team/' + t.code} className="quiet">
                  {t.name}
                </Link>
              ))}
          </nav>
        )}
      </div>
      <p className="tally">
        {wroteToday} of {team.members.length} wrote a line today.
      </p>

      <section className="block brief">
        <div className="block-head">
          <h2>Team brief</h2>
          {team.brief && (
            <button className="quiet" onClick={() => void writeBrief()} disabled={writing}>
              {writing ? 'Writing' : 'Refresh'}
            </button>
          )}
        </div>
        {team.brief ? (
          <p className="prose">{team.brief.text}</p>
        ) : writing ? (
          <div className="shimmer">
            <i />
            <i />
          </div>
        ) : (
          <p className="muted">The brief appears once someone writes a line.</p>
        )}
      </section>

      <section className="block">
        <h2>People</h2>
        <ul className="people">
          {team.members.map((m) => (
            <li key={m.id}>
              <div className="person-head">
                <strong>
                  {m.name}
                  {m.you && <span className="muted"> (you)</span>}
                </strong>
                <Barcode
                  days={days}
                  marks={new Map(m.marks.map((x) => [x.day, { energy: x.energy }]))}
                  today={today}
                  height={22}
                  months={false}
                  label={`${m.name}: ${m.marks.length} lines in the last five weeks`}
                />
              </div>
              {m.today ? (
                <p className="person-line">{m.today.body}</p>
              ) : m.yesterday ? (
                <p className="person-line older">
                  <span className="lead">Yesterday</span> {m.yesterday.body}
                </p>
              ) : (
                <p className="person-line none">{m.you ? <Link href="/">Write today’s line</Link> : 'No line yet today.'}</p>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="block invite">
        <h2>Invite</h2>
        <p>
          Send this link, or share the code <strong className="code-inline">{team.code}</strong>.
        </p>
        <div className="share-row">
          <input readOnly value={invite} aria-label="Invite link" onFocus={(e) => e.target.select()} />
          <button
            className="solid"
            onClick={() =>
              void navigator.clipboard.writeText(invite).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              })
            }
          >
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
        <button className="quiet danger" onClick={() => void leave()}>
          Leave team
        </button>
      </section>
    </main>
  );
}

export function Team({ code, join }: { code?: string; join?: boolean }) {
  const { teams } = useSession();
  useEffect(() => {
    if (!code && !join && teams.length) navigate('/team/' + teams[0].code, true);
  }, [code, join, teams]);
  if (join) {
    if (code && teams.some((t) => t.code === code)) {
      navigate('/team/' + code, true);
      return null;
    }
    return <StartOrJoin initialCode={code} />;
  }
  if (code) return <TeamPage key={code} code={code} />;
  return <StartOrJoin />;
}
