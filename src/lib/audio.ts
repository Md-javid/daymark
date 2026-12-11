const RATE = 16000;

/** Decode whatever the browser recorded into 16 kHz mono samples. */
export async function toPcm(blob: Blob): Promise<Float32Array> {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  } finally {
    void ctx.close();
  }
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  return (await offline.startRendering()).getChannelData(0).slice();
}

/** 16-bit mono WAV, which every speech model accepts. */
export function encodeWav(pcm: Float32Array): Blob {
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  out.setUint32(4, 36 + pcm.length * 2, true);
  str(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, RATE, true);
  out.setUint32(28, RATE * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  str(36, 'data');
  out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const v = Math.max(-1, Math.min(1, pcm[i]));
    out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([out], { type: 'audio/wav' });
}

/**
 * The speech service accepts short clips only, so long recordings are cut into pieces of about
 * `target` seconds. Each cut lands in the quietest moment near the target, so words are not split.
 */
export function splitAtPauses(pcm: Float32Array, target = 13, window = 2.5): Float32Array[] {
  const out: Float32Array[] = [];
  let start = 0;
  const frame = Math.floor(RATE * 0.1);
  while (pcm.length - start > (target + window) * RATE) {
    const from = start + Math.floor((target - window) * RATE);
    const to = start + Math.floor((target + window) * RATE);
    let best = from;
    let bestEnergy = Infinity;
    for (let i = from; i + frame < to; i += frame) {
      let e = 0;
      for (let j = i; j < i + frame; j++) e += pcm[j] * pcm[j];
      if (e < bestEnergy) {
        bestEnergy = e;
        best = i + (frame >> 1);
      }
    }
    out.push(pcm.slice(start, best));
    start = best;
  }
  out.push(pcm.slice(start));
  return out;
}
