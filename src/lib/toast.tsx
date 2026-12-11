import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from './app-link';

interface ToastItem {
  id: number;
  text: string;
  href?: string;
  action?: string;
  tone?: 'plain' | 'error';
}
interface Api {
  show: (text: string, opts?: Partial<Omit<ToastItem, 'id' | 'text'>> & { sticky?: boolean }) => number;
  update: (id: number, text: string, opts?: Partial<Omit<ToastItem, 'id' | 'text'>>) => void;
}
const Ctx = createContext<Api | null>(null);
export const useToast = () => useContext(Ctx)!;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const dismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setItems((l) => l.filter((t) => t.id !== id));
  }, []);
  const arm = useCallback(
    (id: number, ms: number) => {
      clearTimeout(timers.current.get(id));
      timers.current.set(id, setTimeout(() => dismiss(id), ms));
    },
    [dismiss],
  );
  const api = useMemo<Api>(
    () => ({
      show: (text, opts = {}) => {
        const id = next.current++;
        const { sticky, ...rest } = opts;
        setItems((l) => [...l.slice(-2), { id, text, ...rest }]);
        if (!sticky) arm(id, rest.tone === 'error' ? 8000 : 5000);
        return id;
      },
      update: (id, text, opts = {}) => {
        setItems((l) => l.map((t) => (t.id === id ? { ...t, text, href: undefined, action: undefined, tone: 'plain', ...opts } : t)));
        arm(id, opts.tone === 'error' ? 8000 : 5500);
      },
    }),
    [arm],
  );
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={'toast' + (t.tone === 'error' ? ' bad' : '')}>
            <span>{t.text}</span>
            {t.href && t.action && (
              <Link href={t.href} onClick={() => dismiss(t.id)}>
                {t.action}
              </Link>
            )}
            <button aria-label="Dismiss" onClick={() => dismiss(t.id)}>
              ×
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
