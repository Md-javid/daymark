const WORDS = ['Drained', 'Low', 'Steady', 'Good', 'Sharp'];
export const energyWord = (n: number) => WORDS[n - 1] ?? '';

/** Five strokes of rising height: the same mark the year is drawn with. */
export function EnergyPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <fieldset className="energy">
      <legend>Energy</legend>
      <div className="energy-strokes">
        {WORDS.map((word, i) => {
          const n = i + 1;
          return (
            <label key={word} className={n <= value ? 'lit' : ''} title={word}>
              <input
                type="radio"
                name="energy"
                value={n}
                checked={value === n}
                onChange={() => onChange(n)}
              />
              <i style={{ height: 8 + n * 4 + 'px' }} aria-hidden="true" />
              <span className="sr-only">{word}</span>
            </label>
          );
        })}
      </div>
      <span className="energy-word" aria-hidden="true">
        {energyWord(value)}
      </span>
    </fieldset>
  );
}

export function EnergyMark({ value }: { value: number }) {
  return (
    <span className="energy-mark" title={`Energy: ${energyWord(value)}`} aria-label={`Energy ${energyWord(value)}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <i key={n} className={n <= value ? 'lit' : ''} style={{ height: 3 + n * 2 + 'px' }} />
      ))}
    </span>
  );
}
