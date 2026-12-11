import { useEffect, useRef, useState } from 'react';
import type { AskAnswer, AskTurn } from '../../shared/types';
import { Mic } from '../components/Mic';
import { api, ApiError } from '../lib/api';
import { useSession } from '../lib/app';
import { longDate } from '../lib/dates';
import { useVoice } from '../lib/voice';

interface Item {
  question: string;
  result?: AskAnswer;
  error?: string;
}
const SUGGESTIONS = [
  'How was this month?',
  'What did I ship this year?',
  'When was I blocked, and on what?',
  'What have I learned recently?',
  'What did I do last week?',
];

export function Ask() {
  const { today, entries, voice: serverVoice } = useSession();
  const [items, setItems] = useState<Item[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem('daymark-ask') ?? '[]');
    } catch {
      return [];
    }
  });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const voice = useVoice(serverVoice, (t) => setText((v) => (v ? v + ' ' : '') + t));

  useEffect(() => {
    try {
      sessionStorage.setItem('daymark-ask', JSON.stringify(items.slice(-12)));
    } catch {
      /* ignore */
    }
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [items]);

  const send = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    if (voice.state === 'recording') voice.stop();
    setText('');
    setBusy(true);
    const history: AskTurn[] = items
      .filter((i) => i.result)
      .slice(-3)
      .flatMap((i) => [
        { role: 'user' as const, text: i.question },
        { role: 'assistant' as const, text: i.result!.answer },
      ]);
    setItems((l) => [...l, { question }]);
    try {
      const { result } = await api.ask(question, today, history);
      setItems((l) => l.map((x, i) => (i === l.length - 1 ? { ...x, result } : x)));
    } catch (e) {
      const error = e instanceof ApiError ? e.message : 'That question did not go through. Try again.';
      setItems((l) => l.map((x, i) => (i === l.length - 1 ? { ...x, error } : x)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page ask" id="main">
      <h1>Ask</h1>
      <p className="intro">
        Ask anything about your own record. Answers come only from what you logged{entries.size ? `, ${entries.size} ${entries.size === 1 ? 'line' : 'lines'} in the last year` : ''}.
      </p>

      {items.length === 0 && (
        <ul className="suggest">
          {SUGGESTIONS.map((s) => (
            <li key={s}>
              <button onClick={() => void send(s)}>{s}</button>
            </li>
          ))}
        </ul>
      )}

      <ol className="thread" aria-live="polite">
        {items.map((it, i) => (
          <li key={i}>
            <p className="q">{it.question}</p>
            {it.error ? (
              <p className="error" role="alert">
                {it.error}
              </p>
            ) : it.result ? (
              <div className="a">
                <p className="prose">{it.result.answer}</p>
                {it.result.sources.length > 0 && (
                  <ul className="sources">
                    {it.result.sources.map((s) => (
                      <li key={s.day}>
                        <span>{longDate(s.day)}</span> {s.body}
                      </li>
                    ))}
                  </ul>
                )}
                {!it.result.byAi && <p className="muted small">Plain search. AI writing is not connected.</p>}
              </div>
            ) : (
              <div className="shimmer" aria-label="Reading your record">
                <i />
                <i />
              </div>
            )}
          </li>
        ))}
      </ol>
      <div ref={end} />

      <form
        className="askbar"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <label htmlFor="q" className="sr-only">
          Your question
        </label>
        <input
          id="q"
          value={text + (voice.interim ? (text ? ' ' : '') + voice.interim : '')}
          onChange={(e) => setText(e.target.value)}
          placeholder={voice.state === 'recording' ? 'Listening…' : voice.state === 'transcribing' ? 'Transcribing…' : 'Ask about your year'}
          maxLength={300}
          autoComplete="off"
        />
        {voice.supported && (
          <Mic state={voice.state} seconds={voice.seconds} level={voice.level} onToggle={voice.state === 'recording' ? voice.stop : voice.start} label="Ask by voice" />
        )}
        <button className="solid" disabled={!text.trim() || busy || voice.state !== 'idle'}>
          Ask
        </button>
      </form>
      {voice.error && (
        <p className="error" role="alert">
          {voice.error}{' '}
          {voice.retryable && (
            <button className="quiet" onClick={voice.retry}>
              Try again
            </button>
          )}
        </p>
      )}
    </main>
  );
}
