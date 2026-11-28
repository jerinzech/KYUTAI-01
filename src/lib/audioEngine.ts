import * as Tone from 'tone';
import type {
  EngineMode,
  KeyMode,
  NoteEvent,
  StemId,
  SynthParams,
  TelemetrySnapshot,
  TrackPattern,
  VocalSlice
} from './types';

/** 64 steps = 4 bars of 16th notes. */
export const STEPS_PER_PATTERN = 64;
/** RVQ codec chain depth: layers run 8 bits down to 1 bit. */
export const RVQ_LAYER_COUNT = 8;

const STEMS: StemId[] = ['bass', 'keys', 'vox', 'perc'];

type PercKind = 'kick' | 'snare' | 'clap' | 'hat' | 'openhat' | 'rim' | 'shaker';
/** GM-flavoured mapping from perc NoteEvent midi -> synthesized drum. */
const PERC_MAP: Record<number, PercKind> = {
  36: 'kick',
  38: 'snare',
  39: 'clap',
  42: 'hat',
  46: 'openhat',
  37: 'rim',
  44: 'shaker'
};

/** Semitone offsets (from a base of 180Hz) used for the 4 vocal pads / chop fallback. */
const PAD_SEMITONES = [0, 3, 5, 7] as const;

export interface RecordingState {
  isRecording: boolean;
  countInBeat: number;
  recordProgress: number;
}

export interface KyutaiAudioEngine {
  readonly mode: EngineMode;
  /** Create the Web Audio graph and resume the context. Safe to call once. */
  start(): Promise<void>;
  dispose(): void;
  loadPreset(pattern: TrackPattern): void;
  getPattern(): TrackPattern | null;
  /** Replace the active note list without touching transport state or playhead. */
  setNotes(notes: NoteEvent[]): void;
  setParams(params: Partial<SynthParams>): void;
  getParams(): SynthParams;
  /** Jump the sequencer to a step (clamped to 0..63). */
  seekToStep(step: number): void;
  /** Set an exclusive loop range. Enforces end > start and a 4-step minimum. */
  setLoopRange(startStep: number, endStep: number): void;
  /** Play a short one-shot preview of a note on its stem. */
  auditionNote(note: NoteEvent): void;
  play(): void;
  pause(): void;
  toggle(): void;
  /** Playable key: poly synth in 'synth' mode, vocal chop in 'chop' mode. */
  playNote(midi: number, velocity?: number, duration?: number | string): void;
  setKeyMode(mode: KeyMode): void;
  /** Z/X/C/V pads: one-shot chop tap. */
  triggerPad(index: number, velocity?: number): void;
  /** Hold-to-sustain pad (looping vocal slice). */
  padDown(index: number): void;
  padUp(index: number): void;
  /** <15ms mechanical UI click. */
  playClick(): void;
  setVocalSlices(slices: VocalSlice[]): void;
  getVocalSlices(): VocalSlice[];
  setRecordingState(state: Partial<RecordingState>): void;
  getTelemetrySnapshot(): TelemetrySnapshot;
}

interface RvqLayer {
  filter: Tone.BiquadFilter;
  gain: Tone.Gain;
  analyser: Tone.Analyser;
}

interface Graph {
  master: Tone.Gain;
  limiter: Tone.Limiter;
  masterAnalyser: Tone.Analyser;
  stems: Record<StemId, Tone.Gain>;
  rvqIn: Tone.Gain;
  rvqShaper: Tone.WaveShaper;
  rvqOut: Tone.Gain;
  rvqLayers: RvqLayer[];
  spaceIn: Tone.Gain;
  spaceOut: Tone.Gain;
  reverb: Tone.Reverb;
  delay: Tone.FeedbackDelay;
  keys: Tone.PolySynth<Tone.Synth>;
  acid: Tone.MonoSynth;
  sub: Tone.Synth;
  kick: Tone.MembraneSynth;
  snare: Tone.NoiseSynth;
  snareTone: Tone.Synth;
  clap: Tone.NoiseSynth;
  hat: Tone.NoiseSynth;
  openHat: Tone.NoiseSynth;
  shaker: Tone.NoiseSynth;
  rim: Tone.Synth;
  clickOsc: Tone.Synth;
  clickNoise: Tone.NoiseSynth;
  voxBlip: Tone.Synth;
  voxBlipFilter: Tone.Filter;
  voxBus: Tone.Gain;
  voxPlayers: (Tone.Player | null)[];
  voxGains: Tone.Gain[];
  padLoopers: (Tone.Player | null)[];
  padGains: Tone.Gain[];
  padActive: boolean[];
  stepEventId: number;
  disposables: { dispose(): unknown }[];
}

function rmsOf(analyser: Tone.Analyser): number {
  const raw = analyser.getValue();
  const data = (Array.isArray(raw) ? raw[0] : raw) as Float32Array;
  if (!data || data.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  return Math.sqrt(sum / data.length);
}

function clampPad(index: number): number {
  return ((Math.round(index) % 4) + 4) % 4;
}

const MIN_LOOP_STEPS = 4;

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function buildNoteIndex(notes: NoteEvent[]): Map<number, NoteEvent[]> {
  const index = new Map<number, NoteEvent[]>();
  for (const note of notes) {
    const list = index.get(note.step) ?? [];
    list.push(note);
    index.set(note.step, list);
  }
  return index;
}

function normalizeLoopRange(
  startStep: number,
  endStep: number
): { start: number; end: number } {
  let start = clampInt(startStep, 0, STEPS_PER_PATTERN - 1);
  let end = clampInt(endStep, 1, STEPS_PER_PATTERN);

  if (end <= start) {
    end = Math.min(STEPS_PER_PATTERN, start + MIN_LOOP_STEPS);
  }
  if (end - start < MIN_LOOP_STEPS) {
    if (start + MIN_LOOP_STEPS <= STEPS_PER_PATTERN) {
      end = start + MIN_LOOP_STEPS;
    } else {
      start = Math.max(0, end - MIN_LOOP_STEPS);
    }
  }

  return { start, end };
}

export function createAudioEngine(options: { mode?: EngineMode } = {}): KyutaiAudioEngine {
  const mode: EngineMode = options.mode ?? 'local';

  let g: Graph | null = null;
  let pattern: TrackPattern | null = null;
  let swing = 0.08; // swing lives on TrackPattern, not SynthParams
  let byStep = new Map<number, NoteEvent[]>();
  let slices: VocalSlice[] = [];
  let rvqActiveLayers = 1;
  let lastNote: { midi: number | null; label: string; at: number } = {
    midi: null,
    label: '',
    at: -Infinity
  };
  let recState: RecordingState = { isRecording: false, countInBeat: 0, recordProgress: 0 };
  let loopStartStep = 0;
  let loopEndStep = STEPS_PER_PATTERN;
  /** Next step the scheduler will trigger. */
  let currentStep = 0;
  /** Last step triggered, used by telemetry/UI. */
  let playheadStep = 0;
  /** Last callback handed to Tone's scheduler, used to avoid re-triggering on seek. */
  let lastScheduled: { step: number; time: number } | null = null;
  /** Step already queued in Tone's lookahead that should not be scheduled twice. */
  let skipStepOnce: number | null = null;
  /** Steps queued in Tone's lookahead with their exact Web Audio speaker times. */
  let scheduledSteps: Array<{ step: number; time: number; dur: number }> = [];

  const params: SynthParams = {
    bpm: 118,
    quantize: 0.15,
    rvqCrush: 0.35,
    space: 0.25,
    metronome: false,
    stemsMuted: { bass: false, keys: false, vox: false, perc: false },
    stemsSolo: { bass: false, keys: false, vox: false, perc: false },
    keyMode: 'synth'
  };

  function stemAudible(stem: StemId): boolean {
    const anySolo = STEMS.some((s) => params.stemsSolo[s]);
    if (anySolo) return params.stemsSolo[stem];
    return !params.stemsMuted[stem];
  }

  function applyStems(): void {
    if (!g) return;
    const t = Tone.now();
    for (const s of STEMS) {
      g.stems[s].gain.setTargetAtTime(stemAudible(s) ? 1 : 0, t, 0.015);
    }
  }

  function makeQuantizeCurve(levels: number): Float32Array {
    const len = 1024;
    const curve = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const x = (i / (len - 1)) * 2 - 1;
      curve[i] = Math.round(x * levels) / levels;
    }
    return curve;
  }

  function applyRvq(crush: number): void {
    if (!g) return;
    const t = Tone.now();
    const clampedCrush = Math.min(1, Math.max(0, crush));
    // Active RVQ codebook layers drop from 8 down to 1 as rvqCrush increases
    rvqActiveLayers = Math.max(1, Math.round(RVQ_LAYER_COUNT - clampedCrush * (RVQ_LAYER_COUNT - 1)));
    const levels = Math.max(2, Math.pow(2, Math.max(1, 8 - clampedCrush * 6.2)));
    g.rvqShaper.curve = makeQuantizeCurve(levels);
    g.rvqLayers.forEach((layer, i) => {
      layer.gain.gain.setTargetAtTime(i < rvqActiveLayers ? 1 : 0, t, 0.025);
    });
    g.rvqOut.gain.setTargetAtTime(clampedCrush * 0.45, t, 0.04);
  }

  function applySpace(space: number): void {
    if (!g) return;
    const t = Tone.now();
    g.spaceOut.gain.setTargetAtTime(space * 0.85, t, 0.05);
    g.reverb.wet.setTargetAtTime(0.25 + space * 0.55, t, 0.05);
    g.delay.wet.setTargetAtTime(0.12 + space * 0.4, t, 0.05);
  }

  function applyTransport(): void {
    const transport = Tone.getTransport();
    transport.bpm.value = params.bpm;
    transport.swing = swing;
  }

  function wrapToLoop(step: number): number {
    const length = loopEndStep - loopStartStep;
    if (length <= 0) return loopStartStep;
    const offset = step - loopStartStep;
    return loopStartStep + (((offset % length) + length) % length);
  }

  function advanceStep(step: number): number {
    return wrapToLoop(step + 1);
  }

  /**
   * Sample-accurate playhead derived from the Web Audio clock: finds the
   * latest step whose exact speaker time has arrived and interpolates toward
   * the next step using the ACTUAL scheduled gap (tracks swing + live BPM).
   * Called with the speaker clock (`Tone.immediate()`); `Tone.now()` includes
   * the ~100ms lookahead and would keep the playhead a step ahead of the sound.
   */
  function computeAudioPlayhead(now: number): { step: number; fractional: number } {
    if (scheduledSteps.length === 0) {
      return { step: playheadStep, fractional: playheadStep };
    }
    let idx = -1;
    for (let i = scheduledSteps.length - 1; i >= 0; i--) {
      if (scheduledSteps[i].time <= now) {
        idx = i;
        break;
      }
    }
    if (idx === -1) {
      // Lookahead queued, but the first step has not reached speaker time yet.
      return { step: playheadStep, fractional: playheadStep };
    }
    const entry = scheduledSteps[idx];
    const next = scheduledSteps[idx + 1];
    const actualDur = next && next.time > entry.time ? next.time - entry.time : entry.dur;
    const frac = Math.min(0.999, Math.max(0, (now - entry.time) / Math.max(0.01, actualDur)));
    return { step: entry.step, fractional: entry.step + frac };
  }

  function playVoxSlice(index: number, time: number, velocity: number, durSec: number): void {
    if (!g) return;
    const i = clampPad(index);
    const player = g.voxPlayers[i];
    const gain = g.voxGains[i];
    if (player && slices[i]?.buffer) {
      gain.gain.setValueAtTime(velocity, time);
      player.stop(time);
      player.start(time, 0, Math.max(0.05, durSec));
    } else {
      g.voxBlipFilter.frequency.setValueAtTime(700 + i * 260, time);
      g.voxBlip.triggerAttackRelease(
        180 * Math.pow(2, PAD_SEMITONES[i] / 12),
        Math.max(0.08, durSec),
        time,
        velocity
      );
    }
  }

  function triggerPerc(midi: number, time: number, velocity: number, durSec: number): void {
    if (!g) return;
    switch (PERC_MAP[midi] ?? 'hat') {
      case 'kick':
        g.kick.triggerAttackRelease('C2', Math.max(0.28, durSec), time, velocity);
        break;
      case 'snare':
        g.snare.triggerAttackRelease(0.2, time, velocity);
        g.snareTone.triggerAttackRelease(190, 0.08, time, velocity * 0.6);
        break;
      case 'clap':
        g.clap.triggerAttackRelease(0.3, time, velocity);
        break;
      case 'hat':
        g.hat.triggerAttackRelease(0.04, time, velocity);
        break;
      case 'openhat':
        g.openHat.triggerAttackRelease(0.3, time, velocity);
        break;
      case 'rim':
        g.rim.triggerAttackRelease(1750, 0.03, time, velocity);
        break;
      case 'shaker':
        g.shaker.triggerAttackRelease(0.05, time, velocity);
        break;
    }
  }

  function scheduleNote(
    note: NoteEvent,
    time: number,
    stepDur: number,
    durationOverride?: number
  ): void {
    if (!g) return;
    const dur =
      durationOverride !== undefined
        ? Math.max(0.03, durationOverride)
        : Math.max(0.03, note.durationSteps * stepDur * 0.92);
    switch (note.stem) {
      case 'bass': {
        g.acid.triggerAttackRelease(note.note, dur, time, note.velocity * 0.85);
        const subHz = Tone.Frequency(Math.max(24, note.midi - 12), 'midi').toFrequency();
        g.sub.triggerAttackRelease(subHz, dur, time, note.velocity * 0.72);
        break;
      }
      case 'keys':
        g.keys.triggerAttackRelease(note.note, dur, time, note.velocity * 0.78);
        break;
      case 'vox':
        playVoxSlice(note.padIndex ?? 0, time, note.velocity, dur);
        break;
      case 'perc':
        triggerPerc(note.midi, time, note.velocity, dur);
        break;
    }
    Tone.getDraw().schedule(() => {
      lastNote = { midi: note.midi, label: note.note, at: Tone.now() };
    }, time);
  }

  function onStep(time: number, step: number): void {
    if (!g) return;
    const stepDur = 60 / params.bpm / 4;
    // quantize jitter: push timing slightly forward within a fraction of a 16th note (never backward into past)
    const jitter = params.quantize > 0 ? Math.random() * params.quantize * stepDur * 0.35 : 0;
    const t = Math.max(time, Tone.now() + 0.002) + jitter;
    if (params.metronome && step % 4 === 0) {
      const accent = step % 16 === 0;
      g.clickOsc.triggerAttackRelease(accent ? 3800 : 2600, 0.03, time, accent ? 0.5 : 0.28);
    }
    const notes = byStep.get(step);
    if (!notes) return;
    for (const note of notes) {
      if (stemAudible(note.stem)) scheduleNote(note, t, stepDur);
    }
  }

  async function build(): Promise<void> {
    await Tone.start();
    const disposables: { dispose(): unknown }[] = [];
    const d = <T extends { dispose(): unknown }>(node: T): T => {
      disposables.push(node);
      return node;
    };

    // --- master + limiter + analysis ---
    const limiter = d(new Tone.Limiter(-1).toDestination());
    const master = d(new Tone.Gain(0.85));
    master.connect(limiter);
    const masterAnalyser = d(new Tone.Analyser('waveform', 1024));
    master.connect(masterAnalyser);

    // --- RVQ/CRUSH send bus: 8 parallel codec band taps + staircase WaveShaper (zero Effect diamond recursion) ---
    const rvqIn = d(new Tone.Gain(1));
    const rvqShaper = d(new Tone.WaveShaper(makeQuantizeCurve(256), 1024));
    const rvqOut = d(new Tone.Gain(0));
    const rvqLayers: RvqLayer[] = [];
    const bandFreqs = [90, 180, 360, 720, 1400, 2600, 4600, 7800];
    for (let i = 0; i < RVQ_LAYER_COUNT; i++) {
      const filter = d(
        new Tone.BiquadFilter({
          type: i === 0 ? 'lowpass' : 'bandpass',
          frequency: bandFreqs[i],
          Q: i === 0 ? 0.7 : 1.4
        })
      );
      const gain = d(new Tone.Gain(1));
      const analyser = d(new Tone.Analyser('waveform', 128));
      rvqIn.connect(filter);
      filter.connect(gain);
      gain.connect(analyser);
      gain.connect(rvqShaper);
      rvqLayers.push({ filter, gain, analyser });
    }
    rvqShaper.connect(rvqOut);
    rvqOut.connect(master);

    // --- SPACE send bus: reverb + feedback delay in parallel ---
    const spaceIn = d(new Tone.Gain(1));
    const reverb = d(new Tone.Reverb({ decay: 1.8, preDelay: 0.025, wet: 0.45 }));
    const delay = d(new Tone.FeedbackDelay({ delayTime: '8n.', feedback: 0.34, wet: 0.32, maxDelay: 1 }));
    const spaceOut = d(new Tone.Gain(0));
    spaceIn.connect(reverb);
    spaceIn.connect(delay);
    reverb.connect(spaceOut);
    delay.connect(spaceOut);
    spaceOut.connect(master);

    // --- 4 stems: each feeds master (dry) + rvq + space sends ---
    const stems = {} as Record<StemId, Tone.Gain>;
    for (const s of STEMS) {
      const gn = d(new Tone.Gain(1));
      gn.connect(master);
      gn.connect(rvqIn);
      gn.connect(spaceIn);
      stems[s] = gn;
    }

    // --- keys: poly synth ---
    const keys = d(
      new Tone.PolySynth<Tone.Synth>({
        voice: Tone.Synth,
        maxPolyphony: 8,
        options: {
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.005, decay: 0.2, sustain: 0.4, release: 0.6 }
        }
      })
    );
    keys.connect(stems.keys);

    // --- bass: acid (filtered saw + filter env) + sub (sine octave below) ---
    const acid = d(
      new Tone.MonoSynth({
        oscillator: { type: 'sawtooth' },
        filter: { type: 'lowpass', frequency: 240, Q: 4.5 },
        envelope: { attack: 0.005, decay: 0.28, sustain: 0.35, release: 0.25 },
        filterEnvelope: { attack: 0.004, decay: 0.22, sustain: 0.18, release: 0.2, baseFrequency: 130, octaves: 2.8 }
      })
    );
    const sub = d(
      new Tone.Synth({
        oscillator: { type: 'sine' },
        envelope: { attack: 0.008, decay: 0.32, sustain: 0.5, release: 0.3 }
      })
    );
    const bassMix = d(new Tone.Gain(0.68));
    acid.connect(bassMix);
    sub.connect(bassMix);
    bassMix.connect(stems.bass);

    // --- perc: fully synthesized drums ---
    const kick = d(
      new Tone.MembraneSynth({
        pitchDecay: 0.09,
        octaves: 5.5,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.001, decay: 0.45, sustain: 0.0001, release: 0.4 }
      })
    );
    const snare = d(
      new Tone.NoiseSynth({
        noise: { type: 'pink' },
        envelope: { attack: 0.001, decay: 0.16, sustain: 0, release: 0.16 }
      })
    );
    const snareTone = d(
      new Tone.Synth({
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.001, decay: 0.09, sustain: 0, release: 0.09 }
      })
    );
    const clap = d(
      new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.002, decay: 0.28, sustain: 0, release: 0.28 }
      })
    );
    const clapFilter = d(new Tone.Filter({ type: 'bandpass', frequency: 1600, Q: 1.2 }));
    const hat = d(
      new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.0005, decay: 0.035, sustain: 0, release: 0.035 }
      })
    );
    const hatFilter = d(new Tone.Filter({ type: 'highpass', frequency: 7800 }));
    const openHat = d(
      new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.3 }
      })
    );
    const openHatFilter = d(new Tone.Filter({ type: 'highpass', frequency: 6500 }));
    const shaker = d(
      new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.05 }
      })
    );
    const shakerFilter = d(new Tone.Filter({ type: 'highpass', frequency: 6000 }));
    const rim = d(
      new Tone.Synth({
        oscillator: { type: 'square' },
        envelope: { attack: 0.0005, decay: 0.028, sustain: 0, release: 0.02 }
      })
    );
    const rimFilter = d(new Tone.Filter({ type: 'bandpass', frequency: 1900, Q: 9 }));
    kick.connect(stems.perc);
    snare.connect(stems.perc);
    snareTone.connect(stems.perc);
    clap.connect(clapFilter);
    clapFilter.connect(stems.perc);
    hat.connect(hatFilter);
    hatFilter.connect(stems.perc);
    openHat.connect(openHatFilter);
    openHatFilter.connect(stems.perc);
    shaker.connect(shakerFilter);
    shakerFilter.connect(stems.perc);
    rim.connect(rimFilter);
    rimFilter.connect(stems.perc);

    // --- <15ms mechanical click synth (UI + metronome) ---
    const clickBus = d(new Tone.Gain(0.9));
    clickBus.connect(master);
    const clickOsc = d(
      new Tone.Synth({
        oscillator: { type: 'square' },
        envelope: { attack: 0.0002, decay: 0.004, sustain: 0, release: 0.006 }
      })
    );
    const clickNoise = d(
      new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.0002, decay: 0.006, sustain: 0, release: 0.006 }
      })
    );
    const clickFilter = d(new Tone.Filter({ type: 'highpass', frequency: 2800 }));
    clickOsc.connect(clickBus);
    clickNoise.connect(clickFilter);
    clickFilter.connect(clickBus);

    // --- vox bus + fallback blip + pad gains ---
    const voxBus = d(new Tone.Gain(1));
    voxBus.connect(stems.vox);
    const voxBlip = d(
      new Tone.Synth({
        oscillator: { type: 'sawtooth' },
        envelope: { attack: 0.01, decay: 0.1, sustain: 0.3, release: 0.1 }
      })
    );
    const voxBlipFilter = d(new Tone.Filter({ type: 'bandpass', frequency: 900, Q: 6 }));
    voxBlip.connect(voxBlipFilter);
    voxBlipFilter.connect(voxBus);
    const voxGains = [0, 1, 2, 3].map(() => d(new Tone.Gain(1)));
    const padGains = [0, 1, 2, 3].map(() => d(new Tone.Gain(0)));
    for (const gn of [...voxGains, ...padGains]) gn.connect(voxBus);

    // --- transport + 64-step sequencer ---
    // The step counter owns looping (not Tone.Transport), so custom loop ranges
    // wrap without transport-boundary glitches or duplicate triggers.
    const transport = Tone.getTransport();
    transport.swingSubdivision = '16n';
    transport.loop = false;
    applyTransport();
    const stepEventId = transport.scheduleRepeat((time) => {
      const step = currentStep;
      const alreadyQueued = skipStepOnce === step;
      skipStepOnce = null;
      if (!alreadyQueued) {
        // Tone may have queued this step in its lookahead before the seek.
        onStep(time, step);
        // Record the exact speaker time so the OLED playhead can be derived
        // sample-accurately from the Web Audio clock (never set playheadStep
        // here: this callback runs inside the lookahead window).
        scheduledSteps.push({ step, time, dur: 60 / params.bpm / 4 });
        while (scheduledSteps.length > 0 && scheduledSteps[0].time < time - 2.0) {
          scheduledSteps.shift();
        }
        if (scheduledSteps.length > 16) {
          scheduledSteps.splice(0, scheduledSteps.length - 16);
        }
      }
      currentStep = advanceStep(step);
      lastScheduled = { step, time };
    }, '16n', 0);

    g = {
      master,
      limiter,
      masterAnalyser,
      stems,
      rvqIn,
      rvqShaper,
      rvqOut,
      rvqLayers,
      spaceIn,
      spaceOut,
      reverb,
      delay,
      keys,
      acid,
      sub,
      kick,
      snare,
      snareTone,
      clap,
      hat,
      openHat,
      shaker,
      rim,
      clickOsc,
      clickNoise,
      voxBlip,
      voxBlipFilter,
      voxBus,
      voxPlayers: [null, null, null, null],
      voxGains,
      padLoopers: [null, null, null, null],
      padGains,
      padActive: [false, false, false, false],
      stepEventId,
      disposables
    };
    applyRvq(params.rvqCrush);
    applySpace(params.space);
    applyStems();
  }

  function rebuildVoxPlayers(): void {
    if (!g) return;
    for (const p of g.voxPlayers) p?.dispose();
    for (const p of g.padLoopers) p?.dispose();
    g.voxPlayers = slices.map((s) => {
      if (!s.buffer) return null;
      const p = new Tone.Player({ url: s.buffer, loop: false, fadeIn: 0.004, fadeOut: 0.03 });
      return p;
    });
    g.padLoopers = slices.map((s) => {
      if (!s.buffer) return null;
      const p = new Tone.Player({ url: s.buffer, loop: true, fadeIn: 0.01, fadeOut: 0.06 });
      return p;
    });
    for (let i = 0; i < 4; i++) {
      const player = g.voxPlayers[i];
      const looper = g.padLoopers[i];
      if (player) player.connect(g.voxGains[i]);
      if (looper) looper.connect(g.padGains[i]);
    }
  }

  return {
    get mode() {
      return mode;
    },

    async start() {
      if (!g) await build();
    },

    dispose() {
      const transport = Tone.getTransport();
      transport.stop();
      transport.cancel();
      if (g) {
        for (const p of g.voxPlayers) p?.dispose();
        for (const p of g.padLoopers) p?.dispose();
        for (const node of g.disposables) {
          try {
            node.dispose();
          } catch {
            /* already disposed */
          }
        }
      }
      g = null;
    },

    loadPreset(next: TrackPattern) {
      pattern = next;
      byStep = buildNoteIndex(next.notes);
      params.bpm = next.bpm;
      swing = next.swing;
      if (g) applyTransport();
    },

    getPattern() {
      return pattern;
    },

    setNotes(notes: NoteEvent[]) {
      // Hot-swap the note index only. Never stop/rewind the transport here.
      byStep = buildNoteIndex(notes);
      if (pattern) pattern = { ...pattern, notes };
    },

    setParams(partial: Partial<SynthParams>) {
      Object.assign(params, partial);
      if (!g) return;
      applyTransport();
      applyRvq(params.rvqCrush);
      applySpace(params.space);
      applyStems();
    },

    getParams() {
      return {
        ...params,
        stemsMuted: { ...params.stemsMuted },
        stemsSolo: { ...params.stemsSolo }
      };
    },

    seekToStep(step: number) {
      if (!Number.isFinite(step)) return;
      const next = clampInt(step, 0, STEPS_PER_PATTERN - 1);
      const queued = lastScheduled?.step === next && lastScheduled.time > Tone.immediate() + 0.001;
      skipStepOnce = queued ? next : null;
      scheduledSteps = [];
      currentStep = next;
      playheadStep = next;
    },

    setLoopRange(startStep: number, endStep: number) {
      const range = normalizeLoopRange(startStep, endStep);
      loopStartStep = range.start;
      loopEndStep = range.end;
      skipStepOnce = null;
      const clampedCurrent = currentStep < loopStartStep || currentStep >= loopEndStep;
      const clampedPlayhead = playheadStep < loopStartStep || playheadStep >= loopEndStep;
      if (clampedCurrent) {
        currentStep = loopStartStep;
      }
      if (clampedPlayhead) {
        playheadStep = loopStartStep;
      }
      // Prune lookahead entries outside the new range (clear all when the
      // current or playhead step was clamped into it).
      if (clampedCurrent || clampedPlayhead) {
        scheduledSteps = [];
      } else {
        scheduledSteps = scheduledSteps.filter((e) => e.step >= loopStartStep && e.step < loopEndStep);
      }
    },

    auditionNote(note: NoteEvent) {
      if (!g) return;
      const stepDur = 60 / params.bpm / 4;
      const previewDur = Math.min(0.3, Math.max(0.08, note.durationSteps * stepDur));
      const t = Tone.now() + 0.005;
      scheduleNote(note, t, stepDur, previewDur);
      lastNote = { midi: note.midi, label: note.note, at: t };
    },

    play() {
      scheduledSteps = [];
      skipStepOnce = null;
      currentStep = wrapToLoop(playheadStep);
      void Tone.getTransport().start();
    },

    pause() {
      // Freeze on the exact beat currently heard, so resume never skips steps.
      const ph = computeAudioPlayhead(Tone.immediate());
      playheadStep = ph.step;
      currentStep = ph.step;
      scheduledSteps = [];
      skipStepOnce = null;
      Tone.getTransport().pause();
    },

    toggle() {
      const transport = Tone.getTransport();
      if (transport.state === 'started') {
        const ph = computeAudioPlayhead(Tone.immediate());
        playheadStep = ph.step;
        currentStep = ph.step;
        scheduledSteps = [];
        skipStepOnce = null;
        transport.pause();
      } else {
        scheduledSteps = [];
        skipStepOnce = null;
        currentStep = wrapToLoop(playheadStep);
        void transport.start();
      }
    },

    playNote(midi: number, velocity = 0.8, duration: number | string = '8n') {
      if (!g) return;
      const t = Tone.now();
      if (params.keyMode === 'chop') {
        const sliceIndex = Math.min(3, Math.max(0, Math.floor((midi - 36) / 12)));
        playVoxSlice(sliceIndex, t, velocity, 0.35);
      } else {
        g.keys.triggerAttackRelease(midi, duration, t, velocity);
      }
      lastNote = { midi, label: Tone.Frequency(midi, 'midi').toNote(), at: t };
    },

    setKeyMode(keyMode: KeyMode) {
      params.keyMode = keyMode;
    },

    triggerPad(index: number, velocity = 0.85) {
      playVoxSlice(index, Tone.now(), velocity, 0.45);
    },

    padDown(index: number) {
      if (!g) return;
      const i = clampPad(index);
      const t = Tone.now();
      const looper = g.padLoopers[i];
      if (looper && slices[i]?.buffer) {
        if (looper.state !== 'started') looper.start(t);
        g.padGains[i].gain.setTargetAtTime(0.85, t, 0.03);
      } else {
        g.voxBlipFilter.frequency.setValueAtTime(700 + i * 260, t);
        g.voxBlip.triggerAttack(180 * Math.pow(2, PAD_SEMITONES[i] / 12), t, 0.8);
        g.padActive[i] = true;
      }
    },

    padUp(index: number) {
      if (!g) return;
      const i = clampPad(index);
      const t = Tone.now();
      const looper = g.padLoopers[i];
      if (looper && slices[i]?.buffer) {
        g.padGains[i].gain.setTargetAtTime(0, t, 0.04);
        looper.stop(t + 0.15);
      } else if (g.padActive[i]) {
        g.voxBlip.triggerRelease(t);
        g.padActive[i] = false;
      }
    },

    playClick() {
      if (!g) return;
      const t = Tone.now();
      // total envelope ~12ms, well under the 15ms mechanical budget
      g.clickOsc.triggerAttackRelease(2400, 0.012, t, 0.7);
      g.clickNoise.triggerAttackRelease(0.012, t, 0.5);
    },

    setVocalSlices(next: VocalSlice[]) {
      slices = next;
      rebuildVoxPlayers();
    },

    getVocalSlices() {
      return slices;
    },

    setRecordingState(state: Partial<RecordingState>) {
      recState = { ...recState, ...state };
    },

    getTelemetrySnapshot(): TelemetrySnapshot {
      if (!g) {
        return {
          rms: 0,
          waveform: new Float32Array(0),
          activeStep: playheadStep,
          activeBar: Math.floor(playheadStep / 16),
          activeMidi: null,
          activeNoteLabel: '',
          rvqLevels: new Array(RVQ_LAYER_COUNT).fill(0),
          hexTokens: [],
          rvqActiveLayers: 1,
          isRecording: recState.isRecording,
          countInBeat: recState.countInBeat,
          recordProgress: recState.recordProgress,
          isPlaying: false,
          loopStartStep,
          loopEndStep
        };
      }
      const raw = g.masterAnalyser.getValue();
      const waveData = (Array.isArray(raw) ? raw[0] : raw) as Float32Array;
      const waveform = Float32Array.from(waveData ?? []);
      let sum = 0;
      for (let i = 0; i < waveform.length; i++) sum += waveform[i] * waveform[i];
      const rms = waveform.length > 0 ? Math.sqrt(sum / waveform.length) : 0;

      const transport = Tone.getTransport();
      const stepDur = 60 / params.bpm / 4;
      // Sample-accurate playhead: while playing, interpolate from the exact
      // Web Audio speaker times of the scheduled steps; when paused, freeze on
      // the integer step stored at pause time.
      let activeStep: number;
      let activeBar: number;
      if (transport.state === 'started') {
        const ph = computeAudioPlayhead(Tone.immediate());
        playheadStep = ph.step;
        activeStep = Math.min(63.999, Math.max(0, ph.fractional));
        activeBar = Math.floor(ph.step / 16);
      } else {
        activeStep = playheadStep;
        activeBar = Math.floor(playheadStep / 16);
      }

      const age = Tone.now() - lastNote.at;
      const fresh = lastNote.midi !== null && age >= 0 && age < stepDur * 2.5;
      const activeMidi = fresh ? lastNote.midi : null;

      const rvqLevels = g.rvqLayers.map((layer) => rmsOf(layer.analyser));
      const hexTokens = [activeStep, activeBar, activeMidi ?? 0, rvqActiveLayers].map((v) =>
        v.toString(16).padStart(2, '0')
      );

      return {
        rms,
        waveform,
        activeStep,
        activeBar,
        activeMidi,
        activeNoteLabel: fresh ? lastNote.label : '',
        rvqLevels,
        hexTokens,
        rvqActiveLayers,
        isRecording: recState.isRecording,
        countInBeat: recState.countInBeat,
        recordProgress: recState.recordProgress,
        isPlaying: transport.state === 'started',
        loopStartStep,
        loopEndStep
      };
    }
  };
}
