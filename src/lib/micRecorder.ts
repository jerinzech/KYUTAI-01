/**
 * Mic recorder: grabs the microphone, runs a 4-beat count-in, captures exactly
 * 4 bars with MediaRecorder, and exposes a live AnalyserNode waveform.
 */

export interface MicRecorder {
  /** Request mic access and wire the analyser. Resolves with the stream. */
  requestMic(): Promise<MediaStream>;
  /** 4-beat count-in, then 4-bar capture. Resolves with the recorded Blob. */
  beginSession(bpm: number): Promise<Blob>;
  cancel(): void;
  isRecording(): boolean;
  /** Live time-domain waveform from the mic (empty array before requestMic). */
  getWaveform(): Float32Array;
  /** Live RMS level 0..1. */
  getLevel(): number;
  onCountIn(cb: (beat: number) => void): void;
  onProgress(cb: (progress: number) => void): void;
  dispose(): void;
}

export function createMicRecorder(): MicRecorder {
  let ctx: AudioContext | null = null;
  let stream: MediaStream | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];
  let recording = false;
  let session = 0;
  const countInCbs: Array<(beat: number) => void> = [];
  const progressCbs: Array<(progress: number) => void> = [];

  async function ensureContext(): Promise<AudioContext> {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') await ctx.resume();
    return ctx;
  }

  function pickMimeType(): string {
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
    for (const m of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(m)) return m;
      } catch {
        /* unsupported */
      }
    }
    return '';
  }

  /** Short synthesized count-in tick scheduled on the audio clock. */
  function clickAt(time: number, freq: number, peak: number): void {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.05);
  }

  return {
    async requestMic() {
      const c = await ensureContext();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
      source = c.createMediaStreamSource(stream);
      analyser = c.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      return stream;
    },

    beginSession(bpm: number): Promise<Blob> {
      return (async () => {
        if (!stream) await this.requestMic();
        if (!ctx || !stream) throw new Error('microphone not ready');
        const c = ctx;
        const my = ++session;
        const beat = 60 / bpm;
        const countInSec = 4 * beat; // 4-beat count-in
        const captureSec = 16 * beat; // 4 bars of 4/4
        const t0 = c.currentTime + 0.1;

        recording = true;
        for (let b = 0; b < 4; b++) {
          const beatTime = t0 + b * beat;
          clickAt(beatTime, b === 0 ? 1600 : 1100, 0.5);
          const delayMs = Math.max(0, (beatTime - c.currentTime) * 1000);
          setTimeout(() => {
            if (my === session) countInCbs.forEach((cb) => cb(b + 1));
          }, delayMs);
        }

        return new Promise<Blob>((resolve, reject) => {
          const startDelayMs = Math.max(0, (t0 + countInSec - c.currentTime) * 1000);
          setTimeout(() => {
            if (my !== session || !stream) return;
            chunks = [];
            const mime = pickMimeType();
            try {
              recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
            } catch {
              recorder = new MediaRecorder(stream);
            }
            recorder.ondataavailable = (e: BlobEvent) => {
              if (e.data && e.data.size > 0) chunks.push(e.data);
            };
            recorder.onstop = () => {
              recording = false;
              const type = recorder?.mimeType || mime || 'audio/webm';
              const blob = new Blob(chunks, { type });
              chunks = [];
              resolve(blob);
            };
            recorder.onerror = () => {
              recording = false;
              reject(new Error('MediaRecorder error'));
            };
            recorder.start(100);
            const recStart = c.currentTime;
            const tick = (): void => {
              if (my !== session || !recorder || recorder.state === 'inactive') return;
              const p = Math.min(1, (c.currentTime - recStart) / captureSec);
              progressCbs.forEach((cb) => cb(p));
              if (p < 1) setTimeout(tick, 50);
              else recorder.stop();
            };
            tick();
          }, startDelayMs);
          // hard safety stop
          setTimeout(
            () => {
              if (my === session && recorder && recorder.state !== 'inactive') recorder.stop();
            },
            startDelayMs + captureSec * 1000 + 750
          );
        });
      })();
    },

    cancel() {
      session++;
      recording = false;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          /* already stopped */
        }
      }
    },

    isRecording() {
      return recording;
    },

    getWaveform(): Float32Array {
      if (!analyser) return new Float32Array(0);
      const out = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(out);
      return out;
    },

    getLevel(): number {
      const wave = this.getWaveform();
      if (wave.length === 0) return 0;
      let sum = 0;
      for (let i = 0; i < wave.length; i++) sum += wave[i] * wave[i];
      return Math.min(1, Math.sqrt(sum / wave.length) * 4);
    },

    onCountIn(cb: (beat: number) => void) {
      countInCbs.push(cb);
    },

    onProgress(cb: (progress: number) => void) {
      progressCbs.push(cb);
    },

    dispose() {
      session++;
      recording = false;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          /* already stopped */
        }
      }
      recorder = null;
      if (stream) {
        for (const track of stream.getTracks()) track.stop();
      }
      stream = null;
      source?.disconnect();
      source = null;
      analyser = null;
      if (ctx) {
        void ctx.close().catch(() => undefined);
        ctx = null;
      }
    }
  };
}
