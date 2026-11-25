/** The four stems available in the KT-01 sampler. */
export type StemId = 'bass' | 'keys' | 'vox' | 'perc';

/** Built-in pattern presets. */
export type PresetId = 'hum-bass' | 'vox-chop' | 'dub-keys';

/** Whether audio runs entirely in the browser or against a live backend. */
export type EngineMode = 'local' | 'live';

/** Keyboard behavior: play the synth or trigger vocal chops. */
export type KeyMode = 'synth' | 'chop';

/** A single sequenced note. */
export interface NoteEvent {
  id: string;
  step: number;
  note: string;
  midi: number;
  velocity: number;
  durationSteps: number;
  stem: StemId;
  padIndex?: number;
}

/** A complete pattern/preset arrangement. */
export interface TrackPattern {
  id: PresetId;
  code: string;
  name: string;
  bpm: number;
  swing: number;
  notes: NoteEvent[];
  voxPhrase: string;
}

/** Global synth + transport parameters. */
export interface SynthParams {
  bpm: number;
  quantize: number;
  rvqCrush: number;
  space: number;
  metronome: boolean;
  stemsMuted: Record<StemId, boolean>;
  stemsSolo: Record<StemId, boolean>;
  keyMode: KeyMode;
}

/** A slice of the chopped vocal buffer. */
export interface VocalSlice {
  index: number;
  label: string;
  startSec: number;
  endSec: number;
  buffer: AudioBuffer | null;
}

/** One frame of engine telemetry for the display. */
export interface TelemetrySnapshot {
  rms: number;
  waveform: Float32Array;
  activeStep: number;
  activeBar: number;
  activeMidi: number | null;
  activeNoteLabel: string;
  rvqLevels: number[];
  hexTokens: string[];
  rvqActiveLayers: number;
  isRecording: boolean;
  countInBeat: number;
  recordProgress: number;
  isPlaying: boolean;
  /** First step of the active loop range, inclusive (0..63). */
  loopStartStep: number;
  /** End of the active loop range, exclusive (1..64, default 64). */
  loopEndStep: number;
}

/** Response from the transcription endpoint, local autocorrelation, or live->local fallback. */
export interface TranscribeResponse {
  bpm: number;
  notes: NoteEvent[];
  source: 'live-api' | 'local-autocorr' | 'local-fallback';
}
