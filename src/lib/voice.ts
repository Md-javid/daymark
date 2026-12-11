import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';
import { toWav } from './audio';
import { useDictation } from './speech';

export type VoiceState = 'idle' | 'recording' | 'transcribing';
const MAX_SECONDS = 100;

/**
 * One voice input for the whole app.
 * server mode: record audio and transcribe it with Gemini through Netlify AI Gateway (accurate, every browser).
 * browser mode: the browser's own speech recognition (used when the server has no voice model connected).
 */
export function useVoice(serverMode: boolean, onText: (text: string) => void) {
  const dict = useDictation(onText);
  const [state, setState] = useState<VoiceState>('idle');
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState('');
  const [retryable, setRetryable] = useState(false);
  const [fellBack, setFellBack] = useState(false);
  const cb = useRef(onText);
  cb.current = onText;
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const wav = useRef<Blob | null>(null);

  const useServer = serverMode && !fellBack && typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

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

  const send = useCallback(
    async (blob: Blob) => {
      setState('transcribing');
      setError('');
      setRetryable(false);
      try {
        const { text } = await api.transcribe(blob);
        wav.current = null;
        if (text) cb.current(text);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'voice_unavailable') {
          setFellBack(true);
          setError('Server voice is not connected, so Speak will use your browser’s listening. Press Speak again.');
          wav.current = null;
        } else {
          setError(e instanceof ApiError ? e.message : 'The recording could not be sent. Check your connection and try again.');
          setRetryable(e instanceof ApiError ? e.code !== 'no_speech' : true);
          if (e instanceof ApiError && e.code === 'no_speech') wav.current = null;
        }
      } finally {
        setState('idle');
      }
    },
    [],
  );

  const stop = useCallback(() => {
    if (!useServer) return dict.stop();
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
          wav.current = await toWav(raw);
        } catch {
          setState('idle');
          setError('This browser could not process the recording. Type it instead.');
          return;
        }
        await send(wav.current);
      };
      rec.current = r;
      r.start(250);
      // level meter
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
    if (wav.current) void send(wav.current);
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
  return { supported: true, state, seconds, level, interim: '', error, retryable, start: () => void start(), stop, retry, mode: 'server' as const };
}
