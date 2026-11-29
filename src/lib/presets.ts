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

/** 01 — HUM BASS: 116bpm A-minor acid electro-funk. Rolling 16th-note octave
 *  acid bass across Am -> F -> Dm -> E7, sparse arpeggiated sparks + minor-9th
 *  answering stabs, breathing call-and-response vocal chops, and broken electro drums. */
function humBass(push: Push): void {
  // Bass: Am -> F -> Dm -> E7 rolling acid octave line
  const bass: Array<[number, number, number, number]> = [
    // Bar 1 (Am)
    [0, 33, 3, 0.95], [3, 45, 2, 0.85], [6, 33, 2, 0.82], [10, 36, 2, 0.88], [12, 40, 2, 0.84], [14, 33, 2, 0.78],
    // Bar 2 (F)
    [16, 29, 3, 0.95], [19, 41, 2, 0.86], [22, 33, 2, 0.80], [26, 29, 2, 0.86], [29, 36, 2, 0.84], [31, 31, 1, 0.78],
    // Bar 3 (Dm)
    [32, 38, 3, 0.92], [35, 45, 2, 0.84], [38, 38, 2, 0.80], [42, 36, 2, 0.86], [44, 33, 2, 0.82], [46, 31, 2, 0.80],
    // Bar 4 (E7 driving 16th turnaround)
    [48, 28, 3, 0.94], [51, 40, 2, 0.88], [54, 28, 2, 0.82], [56, 31, 2, 0.84], [58, 33, 2, 0.88], [60, 40, 1, 0.86], [61, 43, 1, 0.88], [62, 45, 2, 0.94]
  ];
  for (const [step, midi, dur, vel] of bass) push('bass', step, midi, dur, vel);

  // Keys: arpeggiated sparks + warm minor-9th / maj7 answering stabs
  const arp: Array<[number, number, number, number]> = [
    [0, 69, 2, 0.56], [3, 72, 2, 0.52], [14, 76, 2, 0.54],
    [16, 65, 2, 0.55], [19, 69, 2, 0.50], [30, 72, 2, 0.54],
    [32, 62, 2, 0.55], [35, 65, 2, 0.50], [46, 69, 2, 0.54],
    [48, 64, 2, 0.56], [51, 67, 2, 0.52], [62, 71, 2, 0.58]
  ];
  for (const [step, midi, dur, vel] of arp) push('keys', step, midi, dur, vel);

  const stabsList: Array<[number, number[], number, number]> = [
    [6, [57, 60, 64, 71], 2, 0.58], // Am9
    [22, [53, 57, 60, 64], 3, 0.58], // Fmaj7
    [38, [50, 53, 57, 64], 3, 0.58], // Dm9
    [54, [52, 56, 59, 62], 2, 0.60]  // E7
  ];
  for (const [step, chord, dur, vel] of stabsList) stab(push, step, chord, dur, vel);

  // Vox: call-and-response hum chops with breathing room + bar-4 double-hit
  const vox: Array<[number, number, number]> = [
    [8, 0, 3],
    [24, 1, 3],
    [40, 2, 3],
    [56, 3, 2],
    [60, 1, 3]
  ];
  for (const [step, pad, dur] of vox) push('vox', step, 69, dur, 0.82, pad);

  // Perc: broken electro-funk kick (0, 6, 10, 14), backbeat snare, rim accents, 16th hats
  for (let bar = 0; bar < 4; bar++) {
    const b = bar * 16;
    for (const s of [0, 6, 10]) push('perc', b + s, 36, 1, s === 0 ? 0.96 : 0.88);
    if (bar === 1 || bar === 3) push('perc', b + 14, 36, 1, 0.82); // pickup kicks
    for (const s of [4, 12]) push('perc', b + s, 38, 1, 0.92); // snare
    if (bar === 1 || bar === 3) push('perc', b + 12, 39, 1, 0.78); // clap layer bars 2 & 4
    for (const s of [0, 2, 4, 8, 10, 12]) push('perc', b + s, 42, 1, 0.34); // syncopated closed hat
    push('perc', b + 14, 46, 1, 0.52); // open hat lift
    for (const s of [7, 15]) push('perc', b + s, 37, 1, 0.62); // ghost rim
  }
  push('perc', 63, 38, 1, 0.76); // turnaround snare ghost
}

/** 02 — VOX CHOP: 128bpm F-minor UK Garage / 2-step vocal chopper. Bouncy
 *  dotted-8th sub bass, jazzy offbeat Fm9/Dbmaj7/Bbm9/C7 electric piano stabs,
 *  hero choppy vocal melody with stutters, and authentic skipped-beat 2-step drums. */
function voxChop(push: Push): void {
  // Bass: Fm -> Db -> Bbm -> C7 bouncy 2-step sub contour
  const bass: Array<[number, number, number, number]> = [
    // Bar 1 (Fm)
    [0, 29, 3, 0.96], [3, 29, 2, 0.78], [6, 36, 2, 0.86], [10, 32, 3, 0.90], [14, 41, 2, 0.88],
    // Bar 2 (Db)
    [16, 37, 3, 0.94], [19, 37, 2, 0.76], [22, 32, 2, 0.84], [26, 34, 3, 0.88], [30, 39, 2, 0.86],
    // Bar 3 (Bbm)
    [32, 34, 3, 0.94], [35, 34, 2, 0.76], [38, 41, 2, 0.86], [42, 37, 3, 0.88], [46, 36, 2, 0.82],
    // Bar 4 (C7 -> F pickup)
    [48, 36, 3, 0.95], [51, 36, 2, 0.78], [54, 43, 2, 0.88], [58, 39, 2, 0.84], [60, 34, 2, 0.86], [62, 32, 2, 0.90]
  ];
  for (const [step, midi, dur, vel] of bass) push('bass', step, midi, dur, vel);

  // Keys: jazzy 7th/9th offbeat 2-step stabs
  const stabsList: Array<[number, number[], number, number]> = [
    [3, [53, 56, 60, 63], 2, 0.56], [11, [53, 56, 60, 67], 2, 0.52], // Fm7 / Fm9
    [19, [49, 53, 56, 60], 2, 0.55], [27, [53, 56, 60, 65], 2, 0.52], // Dbmaj7
    [35, [58, 61, 65, 68], 2, 0.55], [43, [58, 61, 65, 72], 2, 0.52], // Bbm7 / Bbm9
    [51, [55, 58, 60, 64], 2, 0.58], [59, [53, 56, 60, 64], 2, 0.54]  // C7 / Fm turnaround
  ];
  for (const [step, chord, dur, vel] of stabsList) stab(push, step, chord, dur, vel);

  // Vox: hero rhythmic chop melody + bar 2 & bar 4 stutters
  const vox: Array<[number, number, number, number]> = [
    // Bar 1
    [2, 65, 2, 0], [6, 68, 2, 1], [10, 65, 2, 2], [14, 72, 2, 3],
    // Bar 2 + stutter fill
    [18, 65, 2, 0], [22, 68, 2, 1], [26, 70, 2, 2], [28, 72, 1, 3], [30, 72, 1, 2], [31, 68, 1, 1],
    // Bar 3
    [34, 65, 2, 1], [38, 68, 2, 0], [42, 70, 2, 3], [46, 65, 2, 2],
    // Bar 4 + stutter fill
    [50, 67, 2, 2], [54, 72, 2, 3], [58, 68, 1, 0], [60, 70, 1, 1], [62, 72, 2, 3]
  ];
  for (const [step, midi, dur, pad] of vox) push('vox', step, midi, dur, 0.88, pad);

  // Perc: authentic 2-step UKG (kick on 0 & 10 only — skipped beats!)
  for (let bar = 0; bar < 4; bar++) {
    const b = bar * 16;
    push('perc', b + 0, 36, 1, 0.96); // downbeat kick
    push('perc', b + 10, 36, 1, 0.92); // classic 2-step offbeat kick
    if (bar === 3) push('perc', b + 14, 36, 1, 0.80); // turnaround kick
    for (const s of [4, 12]) {
      push('perc', b + s, 38, 1, 0.88); // snare
      push('perc', b + s, 39, 1, 0.72); // crisp clap stack
    }
    for (const s of [2, 3, 6, 9, 10, 14]) push('perc', b + s, 42, 1, 0.36); // skipping 2-step hats
    push('perc', b + 6, 46, 1, 0.45); // mid-bar open hat shimmer
    push('perc', b + 7, 37, 1, 0.56); // ghost rim
    push('perc', b + 15, 37, 1, 0.50);
  }
  for (let s = 1; s < 64; s += 2) push('perc', s, 44, 1, 0.16); // swung 16th garage shaker
}

/** 03 — DUB KEYS: 92bpm C-minor half-time dub / ambient trip-hop. Hypnotic
 *  subterranean sub-bass with bar-3 dropout, dub chord skanks with cascading
 *  velocity-decayed echoes, high sparse melody, wide vocal drifts, and one-drop drums. */
function dubKeys(push: Push): void {
  // Bass: long subterranean Cm -> Fm -> (dropout) -> G turnaround
  const bass: Array<[number, number, number, number]> = [
    [0, 24, 10, 0.96], [12, 27, 4, 0.82],
    [16, 29, 9, 0.92], [28, 31, 4, 0.80],
    // Bar 3 spacious dropout on beat 1, enters late on beat 3
    [40, 32, 6, 0.88],
    // Bar 4 rolling return to C
    [48, 31, 6, 0.90], [56, 29, 4, 0.84], [60, 24, 4, 0.94]
  ];
  for (const [step, midi, dur, vel] of bass) push('bass', step, midi, dur, vel);

  // Keys: classic dub chord skanks with dotted-8th velocity-decayed echo taps
  const skankEchoes: Array<[number, number[], number, number]> = [
    // Bar 1 Cm7 skank + echo
    [4, [48, 51, 55, 58], 2, 0.74], [7, [48, 51, 55, 58], 2, 0.44], [10, [48, 51, 55, 58], 2, 0.24],
    // Bar 2 Fm7 skank + echo
    [20, [53, 56, 60, 63], 2, 0.72], [23, [53, 56, 60, 63], 2, 0.42], [26, [53, 56, 60, 63], 2, 0.22],
    // Bar 3 Abmaj7 skank + echo
    [36, [44, 48, 51, 55], 2, 0.70], [39, [44, 48, 51, 55], 2, 0.40], [42, [44, 48, 51, 55], 2, 0.22],
    // Bar 4 G7 skank + echo
    [52, [43, 47, 50, 53], 2, 0.74], [55, [43, 47, 50, 53], 2, 0.44], [58, [43, 47, 50, 53], 2, 0.24]
  ];
  for (const [step, chord, dur, vel] of skankEchoes) stab(push, step, chord, dur, vel);

  // Sparse melancholic high melody floating across bars 3 & 4
  const melody: Array<[number, number, number, number]> = [
    [32, 67, 4, 0.56], [44, 63, 4, 0.54],
    [48, 65, 3, 0.56], [54, 62, 4, 0.52], [60, 60, 4, 0.58]
  ];
  for (const [step, midi, dur, vel] of melody) push('keys', step, midi, dur, vel);

  // Vox: wide ethereal vocal pads floating across bars 1..4
  const vox: Array<[number, number, number]> = [
    [10, 0, 6],
    [26, 1, 6],
    [42, 2, 6],
    [56, 3, 6]
  ];
  for (const [step, pad, dur] of vox) push('vox', step, 60, dur, 0.76, pad);

  // Perc: heavy half-time one-drop dub (snare+clap ONLY on beat 3 = step 8!)
  for (let bar = 0; bar < 4; bar++) {
    const b = bar * 16;
    push('perc', b + 0, 36, 2, 0.96); // deep downbeat kick
    if (bar !== 2) push('perc', b + 10, 36, 2, 0.84); // skip bar 3 for dub space
    if (bar === 1 || bar === 3) push('perc', b + 7, 36, 1, 0.72); // syncopated pickup
    push('perc', b + 8, 38, 1, 0.94); // heavy half-time snare on beat 3
    if (bar % 2 === 1) push('perc', b + 8, 39, 1, 0.78); // dub clap reverb feed
    for (const s of [4, 12]) push('perc', b + s, 46, 1, 0.46); // spacious open hat
    for (const s of [2, 6, 14]) push('perc', b + s, 42, 1, 0.28); // quiet closed hat
    for (const s of [11, 14]) push('perc', b + s, 37, 1, 0.66); // echoing dub rimshots
  }
}

export const PRESETS: Record<PresetId, TrackPattern> = {
  'hum-bass': buildPattern('hum-bass', '01', 'HUM BASS', 116, 0.06, 'hmm low pulse hum', humBass),
  'vox-chop': buildPattern('vox-chop', '02', 'VOX CHOP', 128, 0.14, 'kyu tai cut step', voxChop),
  'dub-keys': buildPattern('dub-keys', '03', 'DUB KEYS', 92, 0.18, 'dub deep echo drift', dubKeys)
};
