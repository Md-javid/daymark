import { useCallback, useEffect, useRef, useState } from 'react';

interface Recognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
}
const Ctor = (): (new () => Recognition) | null =>
  typeof window === 'undefined' ? null : ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition ?? null);

/** Browser dictation. Final phrases go to onFinal; the phrase still being spoken is `interim`. */
export function useDictation(onFinal: (text: string) => void) {
  const supported = Boolean(Ctor());
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  const rec = useRef<Recognition | null>(null);
  const cb = useRef(onFinal);
  cb.current = onFinal;

  const stop = useCallback(() => rec.current?.stop(), []);
  const start = useCallback(() => {
    const C = Ctor();
    if (!C || rec.current) return;
    setError('');
    const r = new C();
    r.continuous = true;
    r.interimResults = true;
    r.lang = navigator.language || 'en-US';
    r.onresult = (e) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text: string = e.results[i][0].transcript;
        if (e.results[i].isFinal) cb.current(text.trim());
        else live += text;
      }
      setInterim(live);
    };
    r.onerror = (e) => {
      const code = e.error as string;
      if (code === 'not-allowed' || code === 'service-not-allowed')
        setError('Microphone access is blocked. Allow it in your browser’s site settings, then try again.');
      else if (code === 'no-speech') setError('I did not hear anything. Try again closer to the mic.');
      else if (code !== 'aborted') setError('Voice input stopped (' + code + '). You can type instead.');
    };
    r.onend = () => {
      rec.current = null;
      setListening(false);
      setInterim('');
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      rec.current = null;
    }
  }, []);
  useEffect(() => () => rec.current?.stop(), []);
  return { supported, listening, interim, error, start, stop };
}
