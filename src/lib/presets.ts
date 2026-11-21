import type { NoteEvent, PresetId, StemId, TrackPattern } from './types';

/**
 * Built-in 4-bar (64-step, 16 steps per bar) groove presets for the KT-01.
 * Perc note mapping (consumed by audioEngine): 36 kick, 38 snare, 39 clap,
 * 42 closed hat, 46 open hat, 37 rim, 44 shaker.
 */

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export function midiToNoteName(midi: number): string {
  return NOTE_NAMES[((midi % 12) + 12) % 12] + String(Math.floor(midi / 12) - 1);
}

type Push = (
  stem: StemId,
  step: number,
  midi: number,
  durationSteps: number,
  velocity: number,
  padIndex?: number
) => void;

function stab(push: Push, step: number, chord: number[], durationSteps: number, velocity: number): void {
  for (const midi of chord) push('keys', step, midi, durationSteps, velocity);
}

function buildPattern(
  id: PresetId,
  code: string,
  name: string,
  bpm: number,
  swing: number,
  voxPhrase: string,
  fill: (push: Push) => void
): TrackPattern {
  const notes: NoteEvent[] = [];
  let n = 0;
  const push: Push = (stem, step, midi, durationSteps, velocity, padIndex) => {
    notes.push({
      id: `${id}-${n++}`,
      step,
      note: midiToNoteName(midi),
      midi,
      velocity,
      durationSteps,
      stem,
      ...(padIndex !== undefined ? { padIndex } : {})
    });
  };
  fill(push);
  notes.sort((a, b) => a.step - b.step || a.stem.localeCompare(b.stem));
  return { id, code, name, bpm, swing, notes, voxPhrase };
}

/** 01 — HUM BASS: 118bpm syncopated A-minor dub-techno. Four on the floor,
 *  backbeat snare, swung shaker, syncopated sub bass, offbeat Am/F/G stabs
 *  and four hummed vocal chops (padIndex 0..3). */
function humBass(push: Push): void {
  const bass: Array<[number, number, number, number]> = [
    [0, 33, 7, 0.95], [8, 33, 2, 0.8], [11, 36, 3, 0.85], [14, 33, 2, 0.75],
    [16, 33, 6, 0.95], [24, 31, 3, 0.8], [28, 31, 4, 0.85],
    [32, 29, 6, 0.9], [40, 29, 2, 0.75], [43, 33, 3, 0.85], [46, 31, 2, 0.8],
    [48, 28, 6, 0.9], [56, 28, 2, 0.75], [58, 31, 3, 0.85], [61, 33, 3, 0.95]
  ];
  for (const [step, midi, dur, vel] of bass) push('bass', step, midi, dur, vel);

  const stabsList: Array<[number, number[]]> = [
    [2, [57, 60, 64]], [10, [57, 60, 64]],
    [18, [53, 57, 60]], [26, [55, 59, 62]],
    [34, [53, 57, 60]], [42, [55, 59, 62]],
    [50, [52, 55, 59]], [58, [57, 60, 64]]
  ];
  for (const [step, chord] of stabsList) stab(push, step, chord, 2, 0.58);

  const vox: Array<[number, number]> = [[6, 0], [22, 1], [30, 0], [38, 2], [54, 3], [62, 1]];
  for (const [step, pad] of vox) push('vox', step, 69, 4, 0.8, pad);

  for (let bar = 0; bar < 4; bar++) {
    const b = bar * 16;
    for (const s of [0, 4, 8, 12]) push('perc', b + s, 36, 1, 0.95); // kick
    for (const s of [4, 12]) push('perc', b + s, 38, 1, 0.9); // snare
    for (const s of [2, 6, 10]) push('perc', b + s, 42, 1, 0.34); // closed hat
    push('perc', b + 14, 46, 1, 0.55); // open hat
  }
  push('perc', 30, 36, 1, 0.8); // extra kick pickup
  push('perc', 62, 36, 1, 0.85);
  push('perc', 28, 39, 1, 0.85); // clap layer bar 2
  push('perc', 60, 39, 1, 0.85); // clap layer bar 4
  for (const s of [7, 23, 39, 55]) push('perc', s, 37, 1, 0.7); // rim pops
  for (let s = 1; s < 64; s += 2) push('perc', s, 44, 1, 0.15); // 16th shaker
}

/** 02 — VOX CHOP: 124bpm F-minor vocal house. Driving 8th-note bass with
 *  octave pops, offbeat chord stabs, offbeat vocal chops cycling pads 0..3. */
function voxChop(push: Push): void {
  const roots = [29, 29, 32, 31]; // F1, F1, Ab1, G1 per bar
  const pops: Record<number, number> = { 6: 41, 14: 41, 22: 41, 38: 44, 46: 36, 54: 36, 62: 36 };
  for (let bar = 0; bar < 4; bar++) {
    for (let s = 0; s < 16; s += 2) {
      const abs = bar * 16 + s;
      const pop = pops[abs];
      if (pop !== undefined) push('bass', abs, pop, 2, 0.9);
      else push('bass', abs, roots[bar], 1, s % 4 === 0 ? 0.9 : 0.68);
    }
  }

  const chords = [[53, 56, 60], [53, 56, 60], [58, 62, 65], [60, 64, 67]];
  for (let bar = 0; bar < 4; bar++) {
    for (const s of [2, 6, 10, 14]) stab(push, bar * 16 + s, chords[bar], 1, 0.5);
  }

  let vi = 0;
  for (let bar = 0; bar < 4; bar++) {
    for (const s of [2, 6, 10, 14]) push('vox', bar * 16 + s, 65, 1, 0.85, vi++ % 4);
  }
  push('vox', 30, 65, 1, 0.8, 2);
  push('vox', 60, 72, 2, 0.85, 0);

  for (let bar = 0; bar < 4; bar++) {
    const b = bar * 16;
    for (const s of [0, 4, 8, 12]) push('perc', b + s, 36, 1, 0.95); // kick
    for (const s of [4, 12]) push('perc', b + s, 38, 1, 0.85); // snare
    if (bar % 2 === 1) for (const s of [4, 12]) push('perc', b + s, 39, 1, 0.7); // clap
    for (const s of [2, 6, 10, 14]) push('perc', b + s, 42, 1, 0.38); // closed hat
    push('perc', b + 14, 46, 1, 0.5); // open hat
  }
  for (const s of [8, 24, 40, 56]) push('perc', s, 37, 1, 0.6); // rim on the 3
}

/** 03 — DUB KEYS: 96bpm C-minor half-time dub. Long sparse bass notes, echoing
 *  minor-key stabs, four dub vocal pads and a half-time kick/snare feel. */
function dubKeys(push: Push): void {
  const bass: Array<[number, number, number, number]> = [
    [0, 24, 9, 0.95], [10, 24, 4, 0.8],
    [16, 27, 8, 0.9], [26, 27, 4, 0.75],
    [32, 29, 8, 0.9], [42, 31, 4, 0.8],
    [48, 24, 10, 0.95], [60, 31, 3, 0.85]
  ];
  for (const [step, midi, dur, vel] of bass) push('bass', step, midi, dur, vel);

  const chords: Array<[number, number[], number, number]> = [
    [4, [48, 51, 55], 7, 0.6], [14, [48, 51, 55], 2, 0.5], // Cm + echo
    [20, [44, 48, 51], 7, 0.6], [30, [44, 48, 51], 2, 0.5], // Ab + echo
    [36, [46, 50, 53], 7, 0.6], [46, [46, 50, 53], 2, 0.5], // Bb + echo
    [52, [55, 58, 62], 8, 0.65], [62, [48, 51, 55], 2, 0.5] // Gm -> Cm
  ];
  for (const [step, chord, dur, vel] of chords) stab(push, step, chord, dur, vel);

  const vox: Array<[number, number]> = [[8, 0], [24, 1], [40, 2], [56, 3]];
  for (const [step, pad] of vox) push('vox', step, 60, 6, 0.75, pad);

  for (const s of [0, 10, 16, 26, 32, 42, 48, 58]) push('perc', s, 36, 2, 0.95); // half-time kick
  for (const s of [8, 24, 40, 56]) push('perc', s, 38, 1, 0.9); // snare on beat 3
  for (const s of [14, 30, 46, 62]) push('perc', s, 37, 1, 0.7); // rim
  for (let bar = 0; bar < 4; bar++) {
    const b = bar * 16;
    for (const s of [4, 12]) push('perc', b + s, 46, 1, 0.5); // open hat 8ths
    for (const s of [6, 14]) push('perc', b + s, 42, 1, 0.3); // sparse closed hat
  }
}

export const PRESETS: Record<PresetId, TrackPattern> = {
  'hum-bass': buildPattern('hum-bass', '01', 'HUM BASS', 118, 0.08, 'hmm hmm hmm hmm', humBass),
  'vox-chop': buildPattern('vox-chop', '02', 'VOX CHOP', 124, 0.04, 'kyu tai kyu tai', voxChop),
  'dub-keys': buildPattern('dub-keys', '03', 'DUB KEYS', 96, 0.16, 'dub deep echo tone', dubKeys)
};
