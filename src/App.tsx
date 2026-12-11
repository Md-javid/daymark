import { useEffect, useState } from 'react';
import { Settings } from './components/Settings';
import { storage } from './lib/api';
import { applyTheme, Link, usePath, useSession } from './lib/app';
import type { Theme } from './lib/app';
import { Ask } from './pages/Ask';
import { Month } from './pages/Month';
import { Shared } from './pages/Shared';
import { Team } from './pages/Team';
import { Today } from './pages/Today';
import { Welcome } from './pages/Welcome';
import { Year } from './pages/Year';

applyTheme((storage.get('daymark-theme') as Theme) || 'system');

function Wordmark() {
  return (
    <Link href="/" className="wordmark" aria-label="Daymark, today">
      <svg viewBox="0 0 18 16" aria-hidden="true">
        <rect x="0" y="6" width="2.6" height="10" rx="1" />
        <rect x="5" y="2" width="2.6" height="14" rx="1" />
        <rect x="10" y="9" width="2.6" height="7" rx="1" />
        <rect x="15" y="4" width="2.6" height="12" rx="1" />
      </svg>
      daymark
    </Link>
  );
}

function Header({ path }: { path: string }) {
  const { status, person } = useSession();
  const [settings, setSettings] = useState(false);
  const section = path.startsWith('/year') || path.startsWith('/month') ? 'year' : path.startsWith('/ask') ? 'ask' : path.startsWith('/team') || path.startsWith('/join') ? 'team' : path === '/' ? 'today' : '';
  return (
    <header className="masthead">
      <Wordmark />
      {status === 'in' && (
        <nav aria-label="Sections">
          <Link href="/" aria-current={section === 'today' ? 'page' : undefined}>
            Today
          </Link>
          <Link href="/ask" aria-current={section === 'ask' ? 'page' : undefined}>
            Ask
          </Link>
          <Link href="/year" aria-current={section === 'year' ? 'page' : undefined}>
            Year
          </Link>
          <Link href="/team" aria-current={section === 'team' ? 'page' : undefined}>
            Team
          </Link>
          <button className="avatar" onClick={() => setSettings(true)} aria-label="Settings">
            {(person?.name || '·').slice(0, 1).toUpperCase()}
          </button>
        </nav>
      )}
      {settings && <Settings onClose={() => setSettings(false)} />}
    </header>
  );
}

function Routes({ path }: { path: string }) {
  const { status, today } = useSession();
  const shared = path.match(/^\/u\/([a-z0-9]{10})$/);
  if (shared) return <Shared slug={shared[1]} />;
  const join = path.match(/^\/join\/([A-Za-z0-9]{6})$/);
  if (status === 'loading') return <main className="page" aria-busy="true" />;
  if (status === 'out') return <Welcome invited={Boolean(join)} />;
  if (join) return <Team code={join[1].toUpperCase()} join />;
  if (path === '/ask') return <Ask />;
  const month = path.match(/^\/month(?:\/(\d{4}-(?:0[1-9]|1[0-2])))?$/);
  if (month) return <Month key={month[1] ?? 'now'} ym={month[1]} />;
  const year = path.match(/^\/year(?:\/(\d{4}))?$/);
  if (year) return <Year key={year[1] ?? 'now'} year={Number(year[1] ?? today.slice(0, 4))} />;
  const team = path.match(/^\/team(?:\/([A-Z0-9]{6}))?$/);
  if (team) return <Team code={team[1]} />;
  return <Today />;
}

export default function App() {
  const path = usePath();
  useEffect(() => {
    if (!path.startsWith('/u/')) document.title = path.startsWith('/year') ? 'Year · Daymark' : path.startsWith('/month') ? 'Month · Daymark' : path.startsWith('/team') ? 'Team · Daymark' : 'Daymark';
  }, [path]);
  return (
    <>
      <a href="#main" className="skip">
        Skip to content
      </a>
      <Header path={path} />
      <Routes path={path} />
    </>
  );
}
