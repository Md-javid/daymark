import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { longDate, monthName } from '../lib/dates';

export interface Mark {
  energy: number;
  body?: string;
}

interface Props {
  days: string[];
  marks: Map<string, Mark>;
  today?: string;
  height?: number;
  label: string;
  fresh?: string | null;
  drawIn?: boolean;
  months?: boolean;
  onPick?: (day: string) => void;
}

const UNIT = 4;
const BAR = 2.5;

/** A year (or any run of days) drawn as one vertical stroke per day. */
export function Barcode({
  days,
  marks,
  today,
  height = 72,
  label,
  fresh,
  drawIn = false,
  months = true,
  onPick,
}: Props) {
  const [focus, setFocus] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const width = days.length * UNIT;
  const monthStarts = useMemo(
    () =>
      days
        .map((d, i) => ({ d, i }))
        .filter(({ d }) => d.endsWith('-01'))
        .map(({ d, i }) => ({ i, name: monthName(Number(d.slice(5, 7)) - 1).slice(0, 3) })),
    [days],
  );

  const indexAt = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - rect.left) / rect.width) * days.length);
    return Math.max(0, Math.min(days.length - 1, i));
  };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = today ? Math.max(0, days.indexOf(today)) : days.length - 1;
    const current = focus ?? (last >= 0 ? last : days.length - 1);
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'PageUp' ? -7 : e.key === 'PageDown' ? 7 : 0;
    if (step) {
      e.preventDefault();
      setFocus(Math.max(0, Math.min(days.length - 1, current + step)));
    } else if ((e.key === 'Enter' || e.key === ' ') && focus !== null && onPick) {
      e.preventDefault();
      onPick(days[focus]);
    } else if (e.key === 'Escape') setFocus(null);
  };

  const active = focus !== null ? days[focus] : null;
  const activeMark = active ? marks.get(active) : undefined;
  const future = (d: string) => Boolean(today && d > today);

  return (
    <figure className="barcode" style={{ ['--bar-h' as string]: height + 'px' }}>
      <div
        ref={box}
        className={'barcode-strip' + (onPick ? ' pickable' : '')}
        tabIndex={0}
        role="img"
        aria-label={label + '. Use the arrow keys to read individual days.'}
        onPointerMove={(e) => setFocus(indexAt(e))}
        onPointerLeave={() => setFocus(null)}
        onClick={(e) => onPick?.(days[indexAt(e)])}
        onKeyDown={keys}
        onBlur={() => setFocus(null)}
      >
        <svg viewBox={`0 0 ${width} 100`} preserveAspectRatio="none" aria-hidden="true">
          {days.map((d, i) => {
            const m = marks.get(d);
            const h = m ? 34 + m.energy * 13 : future(d) ? 6 : 12;
            const cls = m ? 'on' : future(d) ? 'ahead' : 'off';
            return (
              <rect
                key={d}
                className={
                  cls +
                  (d === fresh ? ' fresh' : '') +
                  (d === today ? ' now' : '') +
                  (i === focus ? ' focus' : '')
                }
                x={i * UNIT}
                y={100 - h}
                width={BAR}
                height={h}
                style={drawIn ? { animationDelay: i * 4 + 'ms' } : undefined}
              />
            );
          })}
        </svg>
        {today && days.includes(today) && (
          <span
            className="barcode-today"
            style={{ left: `${((days.indexOf(today) + 0.3) / days.length) * 100}%` }}
            aria-hidden="true"
          />
        )}
        {drawIn && <span className="barcode-draw" aria-hidden="true" />}
      </div>
      {months && (
        <div className="barcode-months" aria-hidden="true">
          {monthStarts.map((m) => (
            <span key={m.i} style={{ left: `${(m.i / days.length) * 100}%` }}>
              {m.name}
            </span>
          ))}
        </div>
      )}
      <figcaption className={'barcode-peek' + (active ? ' shown' : '')} aria-live="polite">
        {active && (
          <>
            <span className="peek-date">{longDate(active)}</span>
            <span className={'peek-line' + (activeMark?.body ? '' : ' muted')}>
              {activeMark?.body ??
                (activeMark ? 'A line was written this day.' : future(active) ? 'Still ahead.' : 'No line this day.')}
            </span>
          </>
        )}
      </figcaption>
    </figure>
  );
}
