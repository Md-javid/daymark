import type { VoiceState } from '../lib/voice';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function Mic({
  state,
  seconds = 0,
  level = 0,
  onToggle,
  label,
}: {
  state: VoiceState;
  seconds?: number;
  level?: number;
  onToggle: () => void;
  label: string;
}) {
  const busy = state === 'transcribing';
  return (
    <button
      type="button"
      className={'mic' + (state === 'recording' ? ' live' : '') + (busy ? ' busy' : '')}
      onClick={onToggle}
      disabled={busy}
      aria-pressed={state === 'recording'}
      aria-label={state === 'recording' ? 'Stop recording' : label}
      style={{ ['--level' as string]: level.toFixed(2) }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" fill="none" />
      </svg>
      <span>{busy ? 'Transcribing' : state === 'recording' ? `Stop ${seconds ? clock(seconds) : ''}` : 'Speak'}</span>
      {state === 'recording' && <i className="meter" aria-hidden="true" />}
    </button>
  );
}
