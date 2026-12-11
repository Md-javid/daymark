import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';
import { encodeWav, splitAtPauses, toPcm } from './audio';
import { useDictation } from './speech';

export type VoiceState = 'idle' | 'recording' | 'transcribing';
const MAX_SECONDS = 120;

/**
 * One voice input for the whole app.
 *
 * server mode: audio is recorded, cut at natural pauses into short pieces, and transcribed in
 * parallel by Gemini through Netlify AI Gateway (accurate, every browser). While you speak, the
 * browser's own listening shows a live preview, and its text is kept as a backup in case the
 * server cannot be reached.
 * browser mode: only the browser's own listening (used when no voice model is connected).
 */
export function useVoice(serverMode: boolean, onText: (text: string) => void) {
  const [state, setState] = useState<VoiceState>('idle');
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState('');
  const [retryable, setRetryable] = useState(false);
  const [fellBack, setFellBack] = useState(false);
  const cb = useRef(onText);
  cb.current = onText;
  const useServer = serverMode && !fellBack && typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  const serverRef = useRef(useServer);
  serverRef.current = useServer;
  const backup = useRef<string[]>([]);
  const dict = useDictation((t) => (serverRef.current ? backup.current.push(t) : cb.current(t)));

  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const pieces = useRef<Blob[]>([]);
  const results = useRef<(string | null)[]>([]);

  const cleanup = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    void audioCtx.current?.close();
    audioCtx.current = null;
    setLevel(0);
  }, []);
  useEffect(() => () => cleanup(), [cleanup]);

  /** Send every piece that has no transcript yet, all at once. */
  const send = useCallback(async () => {
    setState('transcribing');
    setError('');
    setRetryable(false);
    let unavailable = false;
    let lastError = '';
    let noSpeech = 0;
    await Promise.all(
      pieces.current.map(async (blob, i) => {
        if (results.current[i] !== null) return;
        try {
          const { text } = await api.transcribe(blob);
          results.current[i] = text;
        } catch (e) {
          if (e instanceof ApiError && e.code === 'voice_unavailable') unavailable = true;
          else if (e instanceof ApiError && e.code === 'no_speech') {
            results.current[i] = '';
            noSpeech++;
          } else lastError = e instanceof ApiError ? e.message : 'The recording could not be sent. Check your connection and try again.';
        }
      }),
    );
    const missing = results.current.some((r) => r === null);
    if (unavailable) {
      setFellBack(true);
      setError('Server voice is not connected, so Speak will use your browser’s listening. Press Speak again.');
    } else if (missing) {
      // Show what the server did manage, plus the browser's backup text if nothing came through.
      const done = results.current.filter(Boolean).join(' ').trim();
      const fallback = backup.current.join(' ').trim();
      if (!done && fallback) {
        cb.current(fallback);
        setError('Server transcription was unreachable, so this is your browser’s transcript. Check it before saving.');
        pieces.current = [];
        results.current = [];
      } else {
        if (done) cb.current(done);
        setError(lastError || 'Part of the recording could not be transcribed.');
        setRetryable(true);
        results.current = results.current.map((r) => (r ? '' : null)); // do not insert finished parts twice
      }
    } else {
      const text = results.current.filter(Boolean).join(' ').trim();
      if (text) cb.current(text);
      else if (noSpeech) setError('I could not hear any speech in that recording. Try again a little closer to the mic.');
      pieces.current = [];
      results.current = [];
    }
    setState('idle');
  }, []);

  const stop = useCallback(() => {
    dict.stop();
    if (!useServer) return;
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop();
  }, [useServer, dict]);

  const start = useCallback(async () => {
    setError('');
    if (!useServer) return dict.start();
    if (state !== 'idle') return;
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      stream.current = media;
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t));
      const r = new MediaRecorder(media, type ? { mimeType: type } : undefined);
      chunks.current = [];
      backup.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = async () => {
        const mime = r.mimeType || 'audio/webm';
        cleanup();
        rec.current = null;
        const raw = new Blob(chunks.current, { type: mime });
        if (raw.size < 1500) {
          setState('idle');
          setError('That was too short to hear. Hold Speak a little longer.');
          return;
        }
        setState('transcribing');
        try {
          const parts = splitAtPauses(await toPcm(raw));
          pieces.current = parts.map(encodeWav);
          results.current = parts.map(() => null);
        } catch {
          setState('idle');
          setError('This browser could not process the recording. Type it instead.');
          return;
        }
        await send();
      };
      rec.current = r;
      r.start(250);
      // Live preview: the browser's own listening runs alongside and is only shown, not inserted.
      try {
        dict.start();
      } catch {
        /* the preview is optional */
      }
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      audioCtx.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(media).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      const started = Date.now();
      setSeconds(0);
      setState('recording');
      timer.current = setInterval(() => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 5));
        const s = Math.floor((Date.now() - started) / 1000);
        setSeconds(s);
        if (s >= MAX_SECONDS) stop();
      }, 100);
    } catch (e) {
      cleanup();
      const name = (e as DOMException)?.name;
      setError(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? 'Microphone access is blocked. Allow it in your browser’s site settings, then try again.'
          : name === 'NotFoundError'
            ? 'No microphone was found on this device.'
            : 'The microphone could not start. You can type instead.',
      );
    }
  }, [useServer, dict, state, cleanup, send, stop]);

  const retry = useCallback(() => {
    if (pieces.current.length) void send();
  }, [send]);

  if (!useServer)
    return {
      supported: dict.supported,
      state: (dict.listening ? 'recording' : 'idle') as VoiceState,
      seconds: 0,
      level: 0,
      interim: dict.interim,
      error: error || dict.error,
      retryable: false,
      start: () => void start(),
      stop,
      retry,
      mode: 'browser' as const,
    };
  return {
    supported: true,
    state,
    seconds,
    level,
    interim: state === 'recording' ? dict.interim : '',
    error,
    retryable,
    start: () => void start(),
    stop,
    retry,
    mode: 'server' as const,
  };
}
