import type { EngineMode, NoteEvent, TranscribeResponse, VocalSlice } from './types';

/**
 * Kyutai client: talks to the live backend (/api/muscriptor, /api/pocket-tts)
 * in 'live' mode, or falls back to fully local Web Audio DSP in 'local' mode.
 * No external audio files are ever required. If the backend is unreachable
 * while in 'live' mode (network error, timeout, non-OK response), both calls
 * degrade gracefully to the local implementation instead of throwing, so a
 * shared static deploy never dead-ends.
 */

/** Hard timeout for live backend requests (~10s). */
const LIVE_TIMEOUT_MS = 10_000;

/** fetch wrapper with an AbortController timeout so unreachable backends never hang the UI. */
async function fetchLive(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIVE_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Details of the most recent live->local fallback, for UI notifications. */
export interface KyutaiFallback {
  operation: 'transcribe' | 'chop';
  reason: string;
}

let lastFallback: KyutaiFallback | null = null;

/**
 * Returns the most recent live->local fallback, or null when the last live
 * call succeeded (or everything ran locally). Read this after awaiting
 * transcribeHum/generateVocalChop to tell the user what happened.
 */
export function getLastKyutaiFallback(): KyutaiFallback | null {
  return lastFallback;
}

function liveFailureReason(err: unknown, operation: string): string {
  if (err instanceof DOMException && err.name === 'AbortError') return `${operation} timed out`;
  if (err instanceof Error) return err.message || `${operation} unreachable`;
  return `${operation} unreachable`;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

function midiToNote(midi: number): string {
  return NOTE_NAMES[((midi % 12) + 12) % 12] + String(Math.floor(midi / 12) - 1);
}

function freqToMidi(freq: number): number {
  return Math.min(108, Math.max(21, Math.round(69 + 12 * Math.log2(freq / 440))));
}

async function decodeAudioData(data: ArrayBuffer): Promise<AudioBuffer> {
  // a throwaway OfflineAudioContext is enough to decode; it is GC'd with the buffer
  const ctx = new OfflineAudioContext(1, 1, 44100);
  return ctx.decodeAudioData(data);
}

async function decodeBlob(blob: Blob): Promise<AudioBuffer> {
  return decodeAudioData(await blob.arrayBuffer());
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const clean = b64.includes(',') ? b64.slice(b64.indexOf(',') + 1) : b64;
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

/* ------------------------------------------------------------------ */
/* Hum transcription                                                   */
/* ------------------------------------------------------------------ */

/** Normalized autocorrelation pitch detection on one frame. Returns Hz or null. */
function autocorrPitch(frame: Float32Array, sampleRate: number): number | null {
  const len = frame.length;
  let mean = 0;
  for (let i = 0; i < len; i++) mean += frame[i];
  mean /= len;
  const x = new Float32Array(len);
  let energy = 0;
  for (let i = 0; i < len; i++) {
    const s = frame[i] - mean;
    x[i] = s;
    energy += s * s;
  }
  if (energy / len < 0.004) return null; // silence gate

  const minLag = Math.max(2, Math.floor(sampleRate / 420));
  const maxLag = Math.min(Math.floor(sampleRate / 60), len - 1);
  const corrAt = (lag: number): number => {
    let c = 0;
    for (let i = 0; i + lag < len; i++) c += x[i] * x[i + lag];
    return c / (len - lag);
  };
  let bestLag = -1;
  let best = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const c = corrAt(lag);
    if (c > best) {
      best = c;
      bestLag = lag;
    }
  }
  const norm = best / (energy / len + 1e-12);
  if (bestLag < 0 || norm < 0.35) return null;
  // parabolic interpolation for sub-sample lag accuracy
  const y0 = best;
  const ym = bestLag > minLag ? corrAt(bestLag - 1) : y0;
  const yp = bestLag < maxLag ? corrAt(bestLag + 1) : y0;
  const denom = ym - 2 * y0 + yp;
  const shift = denom !== 0 ? 0.5 * (ym - yp) / denom : 0;
  return sampleRate / (bestLag + shift);
}

/** Local fallback: fast autocorrelation pitch-to-MIDI over the first seconds of the hum. */
async function transcribeLocal(blob: Blob, bpm: number): Promise<TranscribeResponse> {
  const buffer = await decodeBlob(blob);
  const data = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  const frameSize = 2048;
  const hop = 1024;
  const maxSeconds = 4;
  const maxFrames = Math.min(Math.floor((data.length - frameSize) / hop) + 1, Math.floor((maxSeconds * sampleRate) / hop));

  const stepDur = 60 / bpm / 4;
  const notes: NoteEvent[] = [];
  let idx = 0;
  let i = 0;
  let prevMidi: number | null = null;
  let segStart = 0;
  let segTime = 0;

  const flush = (midi: number, t0: number, t1: number): void => {
    const step = Math.round(t0 / stepDur);
    if (step < 0 || step >= 64) return;
    const durationSteps = Math.max(1, Math.min(64 - step, Math.round((t1 - t0) / stepDur)));
    notes.push({
      id: `hum-${idx++}`,
      step,
      note: midiToNote(midi),
      midi,
      velocity: 0.8,
      durationSteps,
      stem: 'vox',
      padIndex: idx % 4
    });
  };

  while (i < maxFrames) {
    const start = i * hop;
    const frame = data.subarray(start, start + frameSize);
    const freq = autocorrPitch(frame, sampleRate);
    const midi = freq !== null ? freqToMidi(freq) : null;
    const t = start / sampleRate;
    if (midi !== prevMidi) {
      if (prevMidi !== null) flush(prevMidi, segTime, t);
      prevMidi = midi;
      segStart = start;
      segTime = t;
    }
    i++;
  }
  if (prevMidi !== null) {
    const t1 = Math.min(data.length / sampleRate, maxSeconds);
    flush(prevMidi, segTime, Math.max(t1, segTime + hop / sampleRate));
  }
  return { bpm, notes, source: 'local-autocorr' };
}

/**
 * Transcribe a hummed melody into NoteEvents.
 * live: POST /api/muscriptor (multipart audio + bpm), falling back to the
 * local autocorrelation DSP (source: 'local-fallback') when the backend is
 * unreachable. local: Web Audio autocorrelation.
 */
export async function transcribeHum(blob: Blob, mode: EngineMode, bpm: number): Promise<TranscribeResponse> {
  if (mode === 'live') {
    try {
      const form = new FormData();
      form.append('audio', blob, 'hum.webm');
      form.append('bpm', String(bpm));
      const res = await fetchLive('/api/muscriptor', { method: 'POST', body: form });
      if (!res.ok) throw new Error(`muscriptor responded ${res.status}`);
      const json = (await res.json()) as Partial<TranscribeResponse> & { notes?: NoteEvent[] };
      lastFallback = null;
      return {
        bpm: typeof json.bpm === 'number' ? json.bpm : bpm,
        notes: Array.isArray(json.notes) ? json.notes : [],
        source: 'live-api'
      };
    } catch (err) {
      lastFallback = { operation: 'transcribe', reason: liveFailureReason(err, 'muscriptor') };
      const fallback = await transcribeLocal(blob, bpm);
      return { ...fallback, source: 'local-fallback' };
    }
  }
  return transcribeLocal(blob, bpm);
}

/* ------------------------------------------------------------------ */
/* Vocal chop generation                                               */
/* ------------------------------------------------------------------ */

/** Split text into exactly 4 syllable-ish labels. */
function splitSyllables(text: string): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 4) return words.slice(0, 4);
  const chars = text.replace(/\s+/g, ' ').trim();
  if (!chars) return ['la', 'la', 'la', 'la'];
  const chunks: string[] = [];
  const target = Math.ceil(chars.length / 4);
  let i = 0;
  for (let c = 0; c < 4 && i < chars.length; c++) {
    let end = Math.min(chars.length, i + target);
    if (c < 3) {
      // extend the chunk to the end of a syllable (past the next vowel)
      while (end < chars.length && !/[aeiouy]/i.test(chars[end - 1])) end++;
    }
    chunks.push(chars.slice(i, end));
    i = end;
  }
  while (chunks.length < 4) chunks.push('la');
  return chunks.slice(0, 4);
}

/** Formant triplets (F1, F2, F3) per vowel for the local formant synth. */
const FORMANTS: Record<string, [number, number, number]> = {
  a: [730, 1090, 2440],
  e: [530, 1840, 2480],
  i: [270, 2290, 3010],
  o: [570, 840, 2410],
  u: [300, 870, 2240],
  y: [300, 870, 2240]
};
const DEFAULT_FORMANTS: [number, number, number] = [320, 960, 2200];

function vowelFormants(syllable: string): [number, number, number] {
  for (const ch of syllable.toLowerCase()) {
    const f = FORMANTS[ch];
    if (f) return f;
  }
  return DEFAULT_FORMANTS;
}

function voiceBaseHz(voicePreset: string): number {
  const p = voicePreset.toLowerCase();
  if (p.includes('deep') || p.includes('bass') || p.includes('low')) return 98;
  if (p.includes('high') || p.includes('soprano') || p.includes('child')) return 196;
  if (p.includes('alto')) return 174;
  if (p.includes('tenor')) return 138;
  if (p.includes('baritone')) return 116;
  let h = 0;
  for (const c of voicePreset) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return 110 + (h % 70);
}

/** Local fallback: render 4 formant-synthesized syllable AudioBuffers (source-filter). */
async function synthesizeSlices(text: string, voicePreset: string): Promise<VocalSlice[]> {
  const syllables = splitSyllables(text);
  const sr = 44100;
  const dur = 0.34;
  const base = voiceBaseHz(voicePreset);
  const slices: VocalSlice[] = [];
  for (let i = 0; i < 4; i++) {
    const off = new OfflineAudioContext(1, Math.ceil(dur * sr), sr);
    const f0 = base * Math.pow(2, [0, 3, 5, 7][i] / 12);
    const osc = off.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0 * 1.03, 0);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.98, dur);

    const lfo = off.createOscillator();
    lfo.frequency.value = 5.2;
    const lfoGain = off.createGain();
    lfoGain.gain.value = f0 * 0.006;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    // Pre-filter warmth so raw sawtooth harmonics stay soft and vocal
    const warmth = off.createBiquadFilter();
    warmth.type = 'lowpass';
    warmth.frequency.value = 1800;

    // Shape amplitude BEFORE the parallel formant resonators so the entire chop fades smoothly
    const env = off.createGain();
    env.gain.setValueAtTime(0.0001, 0);
    env.gain.exponentialRampToValueAtTime(0.42, 0.025);
    env.gain.exponentialRampToValueAtTime(0.24, dur * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, dur);

    osc.connect(warmth);
    warmth.connect(env);

    const mix = off.createGain();
    mix.gain.value = 0.55;
    const [f1, f2, f3] = vowelFormants(syllables[i]);
    const formants: Array<[number, number]> = [
      [f1, 1],
      [f2, 0.45],
      [f3, 0.2]
    ];
    for (const [freq, amp] of formants) {
      const bp = off.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq;
      bp.Q.value = 6.5;
      const fg = off.createGain();
      fg.gain.value = amp;
      env.connect(bp);
      bp.connect(fg);
      fg.connect(mix);
    }
    mix.connect(off.destination);
    osc.start(0);
    osc.stop(dur);
    lfo.start(0);
    lfo.stop(dur);
    const buffer = await off.startRendering();
    const startSec = i * (dur + 0.06);
    slices.push({ index: i, label: syllables[i], startSec, endSec: startSec + dur, buffer });
  }
  return slices;
}

function sliceBuffer(buffer: AudioBuffer, startSec: number, endSec: number): AudioBuffer {
  const sr = buffer.sampleRate;
  const start = Math.max(0, Math.floor(startSec * sr));
  const end = Math.min(buffer.length, Math.max(start + 1, Math.ceil(endSec * sr)));
  const out = new AudioBuffer({ numberOfChannels: buffer.numberOfChannels, length: end - start, sampleRate: sr });
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    out.copyToChannel(buffer.getChannelData(ch), ch, start);
  }
  return out;
}

interface SliceMeta {
  label?: string;
  startSec?: number;
  endSec?: number;
  audio?: string;
}

function buildSlicesFromBuffer(buffer: AudioBuffer, metas: SliceMeta[] | undefined, text: string): VocalSlice[] {
  const syllables = splitSyllables(text);
  const metas4 = metas && metas.length >= 4 ? metas.slice(0, 4) : undefined;
  if (metas4) {
    return metas4.map((m, i) => {
      const startSec = typeof m.startSec === 'number' ? m.startSec : 0;
      const endSec = typeof m.endSec === 'number' ? m.endSec : buffer.duration;
      return {
        index: i,
        label: m.label ?? syllables[i],
        startSec,
        endSec,
        buffer: sliceBuffer(buffer, startSec, endSec)
      };
    });
  }
  // no explicit slice points: split the buffer into 4 equal slices
  const sliceDur = buffer.duration / 4;
  return [0, 1, 2, 3].map((i) => ({
    index: i,
    label: syllables[i],
    startSec: i * sliceDur,
    endSec: (i + 1) * sliceDur,
    buffer: sliceBuffer(buffer, i * sliceDur, (i + 1) * sliceDur)
  }));
}

/** Live-only TTS request; throws on network error, timeout, non-OK response or bad payload. */
async function liveVocalChop(text: string, voicePreset: string): Promise<VocalSlice[]> {
  const res = await fetchLive('/api/pocket-tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voicePreset })
  });
  if (!res.ok) throw new Error(`pocket-tts responded ${res.status}`);
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const json = (await res.json()) as {
      audio?: string;
      audioBase64?: string;
      slices?: SliceMeta[];
    };
    const audioB64 = json.audio ?? json.audioBase64;
    if (typeof audioB64 === 'string' && audioB64.length > 0) {
      const buffer = await decodeAudioData(base64ToArrayBuffer(audioB64));
      return buildSlicesFromBuffer(buffer, Array.isArray(json.slices) ? json.slices : undefined, text);
    }
    if (Array.isArray(json.slices) && json.slices.every((s) => typeof s.audio === 'string')) {
      const slices = json.slices as Array<SliceMeta & { audio: string }>;
      const syllables = splitSyllables(text);
      const out: VocalSlice[] = [];
      for (let i = 0; i < 4; i++) {
        const s = slices[i];
        const buffer = await decodeAudioData(base64ToArrayBuffer(s.audio));
        const startSec = i * 0.48;
        out.push({
          index: i,
          label: s.label ?? syllables[i],
          startSec,
          endSec: startSec + buffer.duration,
          buffer
        });
      }
      return out;
    }
    throw new Error('pocket-tts response contained no audio');
  }
  const blob = await res.blob();
  const buffer = await decodeBlob(blob);
  return buildSlicesFromBuffer(buffer, undefined, text);
}

/**
 * Generate 4 vocal chop slices for the given phrase.
 * live: POST /api/pocket-tts (JSON in, audio or slice metadata out), falling
 * back to the local formant synth when the backend is unreachable. local:
 * formant-synthesized 4-syllable AudioBuffers, zero audio files.
 */
export async function generateVocalChop(
  text: string,
  voicePreset: string,
  mode: EngineMode
): Promise<VocalSlice[]> {
  if (mode === 'live') {
    try {
      const slices = await liveVocalChop(text, voicePreset);
      lastFallback = null;
      return slices;
    } catch (err) {
      lastFallback = { operation: 'chop', reason: liveFailureReason(err, 'pocket-tts') };
      return synthesizeSlices(text, voicePreset);
    }
  }
  return synthesizeSlices(text, voicePreset);
}
