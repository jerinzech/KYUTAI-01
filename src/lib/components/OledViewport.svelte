<script lang="ts">
  import type { EngineMode, NoteEvent, StemId, TelemetrySnapshot } from '../types';

  interface Props {
    telemetry: TelemetrySnapshot;
    notes: NoteEvent[];
    bpm: number;
    quantize: number;
    rvqCrush: number;
    stemsMuted: Record<StemId, boolean>;
    engineMode: EngineMode;
    activePresetCode: string;
    loopStartStep?: number;
    loopEndStep?: number;
    selectedStem?: StemId | null;
    onSelectStem?: (stem: StemId) => void;
    onSeekStep?: (step: number) => void;
    onSetLoopRange?: (startStep: number, endStep: number) => void;
    onToggleOrAddNote?: (step: number, stem: StemId, midi?: number, padIndex?: number) => void;
    onDeleteNote?: (noteId: string) => void;
    onUpdateNote?: (noteId: string, patch: Partial<NoteEvent>) => void;
    class?: string;
  }

  let {
    telemetry,
    notes,
    bpm,
    quantize,
    rvqCrush,
    stemsMuted,
    engineMode,
    activePresetCode,
    loopStartStep,
    loopEndStep,
    selectedStem = null,
    onSelectStem,
    onSeekStep,
    onSetLoopRange,
    onToggleOrAddNote,
    onDeleteNote,
    onUpdateNote,
    class: className = ''
  }: Props = $props();

  let viewportEl: HTMLDivElement | undefined = $state();
  let canvasEl: HTMLCanvasElement | undefined = $state();
  let canvasCursor = $state<string>('default');

  const STEMS: readonly StemId[] = ['bass', 'keys', 'vox', 'perc'];
  const STEM_LABELS: Record<StemId, string> = {
    bass: 'bass',
    keys: 'keys',
    vox: 'vox',
    perc: 'perc'
  };

  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
  const MINOR_SCALE_INTERVALS = [0, 2, 3, 5, 7, 8, 10] as const;

  // Drum rows 0..3 (top to bottom): HAT, CLAP, SNARE, KICK
  const PERC_ROW_VOICES: ReadonlyArray<{ midi: number; label: string; short: string }> = [
    { midi: 42, label: 'HAT', short: 'H' },
    { midi: 39, label: 'CLAP', short: 'C' },
    { midi: 38, label: 'SNARE', short: 'S' },
    { midi: 36, label: 'KICK', short: 'K' }
  ];
  const PERC_ROW_BY_MIDI: Record<number, number> = {
    42: 0,
    46: 0,
    44: 0,
    39: 1,
    37: 1,
    38: 2,
    36: 3
  };
  const VOX_PAD_MIDIS = [60, 63, 65, 67] as const;

  // ------------------------------------------------------------------
  // TE OP-1 Field / OP-XY vector AMOLED palette on pure #000000
  // ------------------------------------------------------------------
  const TE_STEM: Record<StemId, string> = {
    bass: '#4b96ff', // TE Blue
    keys: '#34d399', // TE Mint
    vox: '#f5a623', // TE Ochre
    perc: '#ff5500' // TE Signal Orange
  };
  const C_GUIDE_STEP = '#141417';
  const C_GUIDE_BEAT = '#18181d';
  const C_BAR_DIV = '#242429';
  const C_LANE_HAIR = '#16161a';
  const C_TEXT_MUTED = '#767680'; // >= 4.5:1 on #000000
  const C_TEXT_WHITE = '#ffffff';
  const C_RAIL = '#222226';
  const C_DOT_DIM = '#383840';
  const C_LED_DIM = '#333338';
  const C_TEXT_MUTED2 = '#484850';
  const C_LIVE_GREEN = '#23a57d';
  const C_SIGNAL = '#ff5500';
  const C_RVQ_TRACK = '#121215';
  const C_RVQ_CRUSHED = '#1e1e23';
  const C_CRUSH_IDX = '#323238';
  const C_SCOPE_AXIS = '#1a1a1f';
  const C_HEX_BASE = '#52525c';
  const C_MUTED_WIRE = '#383842';
  const C_PROG_TRACK = '#16161a';
  const C_DIM_LOOP = 'rgba(0,0,0,0.65)';
  const C_REC_PILL = 'rgba(255,85,0,0.16)';
  const C_REC_BLINK_DIM = 'rgba(255,85,0,0.3)';
  const C_WAKE_END = 'rgba(255,255,255,0.14)';

  const FONT_UI = "'Inter', -apple-system, sans-serif";
  const FONT_MONO = "'JetBrains Mono', ui-monospace, monospace";

  // Precomputed font strings (no per-frame template allocation)
  const F_TITLE = `600 12.5px ${FONT_UI}`;
  const F_READOUT = `600 12.5px ${FONT_MONO}`;
  const F_TAG_UI = `600 11px ${FONT_UI}`;
  const F_TAG_MONO = `600 11px ${FONT_MONO}`;
  const F_HINT = `600 10px ${FONT_MONO}`;
  const F_RULER_NUM = `600 11px ${FONT_UI}`;
  const F_BADGE = `600 11.5px ${FONT_UI}`;
  const F_SUBROW = `600 9px ${FONT_UI}`;
  const F_SUBROW_BIG = `600 9.5px ${FONT_UI}`;
  const F_NOTE_LBL = `700 9.5px ${FONT_MONO}`;
  const F_NOTE_LBL_BIG = `700 10px ${FONT_MONO}`;
  const F_SCOPE_HDR = `600 10.5px ${FONT_UI}`;
  const F_RVQ_HDR = `600 10.5px ${FONT_UI}`;
  const F_RVQ_COUNT = `600 11px ${FONT_MONO}`;
  const F_LAYER_IDX = `600 10px ${FONT_MONO}`;
  const F_FOOT_LBL = `600 10px ${FONT_UI}`;
  const F_FOOT_VAL = `600 11px ${FONT_MONO}`;
  const F_TAPE = `600 10.5px ${FONT_MONO}`;
  const F_REC_PILL = `700 11.5px ${FONT_MONO}`;
  const F_REC_TITLE = `600 12.5px ${FONT_UI}`;
  const F_REC_STATUS = `600 10.5px ${FONT_UI}`;
  const F_CAPTURE_LBL = `600 10px ${FONT_UI}`;
  const F_CAPTURE_VAL = `600 11px ${FONT_MONO}`;

  function hexToRgba(hex: string, alpha: number): string {
    const v = hex.replace('#', '');
    const r = parseInt(v.slice(0, 2), 16);
    const g = parseInt(v.slice(2, 4), 16);
    const b = parseInt(v.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  // Precomputed stem alpha tables (built once; zero per-frame string churn)
  function stemAlphaTable(alpha: number): Record<StemId, string> {
    const t = {} as Record<StemId, string>;
    for (const s of STEMS) t[s] = hexToRgba(TE_STEM[s], alpha);
    return t;
  }
  const ST_A07 = stemAlphaTable(0.07); // halo outer ring
  const ST_A10 = stemAlphaTable(0.1); // muted tint / ghost preview fill
  const ST_A12 = stemAlphaTable(0.12); // halo inner ring
  const ST_A14 = stemAlphaTable(0.14); // ghost percussion tile
  const ST_A28 = stemAlphaTable(0.28); // rest fill
  const ST_A35 = stemAlphaTable(0.35); // ghost onset
  const ST_A75 = stemAlphaTable(0.75); // ghost preview stroke

  function formatMidiName(midi: number): string {
    const m = Math.round(midi);
    return NOTE_NAMES[((m % 12) + 12) % 12] + String(Math.floor(m / 12) - 1);
  }

  function scaleRootForPreset(code: string): number {
    const up = (code || '').toUpperCase();
    if (up.includes('02') || up.includes('VOX')) return 5; // F minor
    if (up.includes('03') || up.includes('DUB')) return 0; // C minor
    return 9; // A minor
  }

  function snapMidiToPresetScale(rawMidi: number, code: string, minMidi: number, maxMidi: number): number {
    const root = scaleRootForPreset(code);
    let best = clamp(Math.round(rawMidi), minMidi, maxMidi);
    let bestDist = Infinity;
    for (let m = minMidi; m <= maxMidi; m++) {
      const pc = (((m - root) % 12) + 12) % 12;
      if ((MINOR_SCALE_INTERVALS as readonly number[]).includes(pc)) {
        const dist = Math.abs(m - rawMidi);
        if (dist < bestDist) {
          bestDist = dist;
          best = m;
        }
      }
    }
    return best;
  }

  function getPercRow(note: NoteEvent): number {
    if (note.midi in PERC_ROW_BY_MIDI) return PERC_ROW_BY_MIDI[note.midi];
    if (note.padIndex !== undefined) return clamp(Math.round(note.padIndex), 0, 3);
    return Math.abs(Math.round(note.midi)) % 4;
  }

  function getVoxRow(note: NoteEvent): number {
    if (note.padIndex !== undefined && Number.isFinite(note.padIndex)) {
      return clamp(Math.round(note.padIndex), 0, 3);
    }
    return ((Math.round(note.step) % 4) + 4) % 4;
  }

  function getBlockLabel(note: NoteEvent): string {
    if (note.stem === 'vox') return `P${getVoxRow(note) + 1}`;
    if (note.stem === 'perc') return PERC_ROW_VOICES[getPercRow(note)].short + PERC_ROW_VOICES[getPercRow(note)].short;
    return (note.note || formatMidiName(note.midi)).toUpperCase();
  }

  function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
  }

  function wrapStep(step: number): number {
    const m = step % 64;
    return m < 0 ? m + 64 : m;
  }

  /** Rounded-rect path helper (radius clamped to half extent). */
  function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    g.beginPath();
    g.moveTo(x + rad, y);
    g.lineTo(x + w - rad, y);
    g.arcTo(x + w, y, x + w, y + rad, rad);
    g.lineTo(x + w, y + h - rad);
    g.arcTo(x + w, y + h, x + w - rad, y + h, rad);
    g.lineTo(x + rad, y + h);
    g.arcTo(x, y + h, x, y + h - rad, rad);
    g.lineTo(x, y + rad);
    g.arcTo(x, y, x + rad, y, rad);
    g.closePath();
  }

  /** Rising zero-crossing index in the first half of the buffer (steady scope trigger). */
  function findZeroCrossing(wf: Float32Array): number {
    let peak = 0;
    const half = Math.floor(wf.length * 0.5);
    for (let i = 0; i < wf.length; i++) {
      const av = Math.abs(wf[i]);
      if (av > peak) peak = av;
    }
    if (peak <= 0.02 || half < 5) return 0;
    for (let i = 1; i < half; i++) {
      if (wf[i - 1] < 0 && wf[i] >= 0) return i;
    }
    return 0;
  }

  interface SequencerLayout {
    splitX: number;
    compact: boolean;
    padL: number;
    padR: number;
    topRowH: number;
    barRowH: number;
    headerH: number;
    gutterW: number;
    pillX: number;
    pillW: number;
    gridX: number;
    gridW: number;
    gridY: number;
    gridH: number;
    laneGap: number;
    laneH: number;
    stepW: number;
    barW: number;
  }

  function computeSequencerLayout(w: number, h: number): SequencerLayout {
    const splitX = Math.round(w * 0.72);
    const compact = splitX < 470 || h < 220;
    // Doubled-chassis tall mode (380–460px): roomier header + wider lane gaps.
    const tall = !compact && h >= 320;
    const padL = compact ? 8 : 10;
    const padR = 10;
    const topRowH = tall ? 28 : compact ? 22 : 26;
    const barRowH = tall ? 22 : compact ? 17 : 20;
    const headerH = topRowH + barRowH;
    const gutterW = compact ? 60 : 78;
    // Uniform compact pill width so the capsule frames "• bass" cleanly and
    // leaves room for the H/C/S/K + 1..4 sub-row micro-labels on vox/perc.
    const pillX = padL - 1;
    const pillW = compact ? gutterW - 10 : gutterW - 22;
    const gridX = padL + gutterW;
    const gridW = Math.max(64, splitX - padR - gridX);
    const gridY = headerH + (tall ? 6 : 4);
    const gridH = Math.max(84, h - gridY - 8);
    const laneGap = tall ? 6 : compact ? 3 : 4;
    const laneH = (gridH - laneGap * 3) / 4;
    return {
      splitX,
      compact,
      padL,
      padR,
      topRowH,
      barRowH,
      headerH,
      gutterW,
      pillX,
      pillW,
      gridX,
      gridW,
      gridY,
      gridH,
      laneGap,
      laneH,
      stepW: gridW / 64,
      barW: gridW / 4
    };
  }

  function getLaneTop(stemIdx: number, layout: SequencerLayout): number {
    return layout.gridY + stemIdx * (layout.laneH + layout.laneGap);
  }

  function computeStemMinMax(allNotes: NoteEvent[]): Record<StemId, { min: number; max: number }> {
    const stemMinMax: Record<StemId, { min: number; max: number }> = {
      bass: { min: 26, max: 50 },
      keys: { min: 48, max: 74 },
      vox: { min: 0, max: 3 },
      perc: { min: 0, max: 3 }
    };
    for (const stem of STEMS) {
      if (stem === 'perc' || stem === 'vox') continue;
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < allNotes.length; i++) {
        const n = allNotes[i];
        if (n.stem === stem) {
          if (n.midi < lo) lo = n.midi;
          if (n.midi > hi) hi = n.midi;
        }
      }
      if (lo <= hi) {
        const span = hi - lo;
        if (span < 12) {
          const mid = (lo + hi) / 2;
          lo = Math.floor(mid - 6);
          hi = Math.ceil(mid + 6);
        } else {
          lo -= 2;
          hi += 2;
        }
        stemMinMax[stem] = { min: lo, max: hi };
      }
    }
    return stemMinMax;
  }

  function getNoteBox(
    note: NoteEvent,
    layout: SequencerLayout,
    stemMinMax: Record<StemId, { min: number; max: number }>
  ): { stemIdx: number; laneTop: number; nx: number; nw: number; ny: number; nh: number; dur: number } {
    const stemIdx = STEMS.indexOf(note.stem);
    const laneTop = getLaneTop(stemIdx, layout);
    const lanePad = note.stem === 'perc' || note.stem === 'vox' ? 2 : 3;
    const usableH = Math.max(12, layout.laneH - lanePad * 2);
    const dur = Math.max(0.75, note.durationSteps || 1);
    const startStep = clamp(note.step, 0, 63.9);
    const rawX = Math.round(layout.gridX + startStep * layout.stepW) + 1;
    const maxRight = Math.round(layout.gridX + layout.gridW) - 1;
    const nx = Math.min(rawX, maxRight - 5);
    const nw = Math.max(5, Math.min(maxRight - nx, Math.round(dur * layout.stepW) - 2));

    let ny = laneTop + lanePad;
    let nh = clamp(Math.floor(usableH * 0.28), 9, 15);

    if (note.stem === 'perc') {
      const row = getPercRow(note);
      const rowH = usableH / 4;
      nh = clamp(Math.floor(rowH) - 2, 7, 19);
      ny = Math.round(laneTop + lanePad + row * rowH + (rowH - nh) * 0.5);
    } else if (note.stem === 'vox') {
      const row = getVoxRow(note);
      const rowH = usableH / 4;
      nh = clamp(Math.floor(rowH) - 2, 8, 20);
      ny = Math.round(laneTop + lanePad + row * rowH + (rowH - nh) * 0.5);
    } else {
      nh = note.stem === 'bass'
        ? clamp(Math.floor(usableH * 0.30), 11, 24)
        : clamp(Math.floor(usableH * 0.25), 9, 19);
      const { min, max } = stemMinMax[note.stem];
      const normPitch = clamp((note.midi - min) / Math.max(1, max - min), 0, 1);
      ny = Math.round(laneTop + lanePad + (1 - normPitch) * Math.max(0, usableH - nh));
    }

    return { stemIdx, laneTop, nx, nw, ny, nh, dur };
  }

  interface HoverState {
    area: 'ruler' | 'grid' | 'gutter';
    step: number;
    stem: StemId | null;
    midi?: number;
    padIndex?: number;
    previewLabel: string;
    shortTag: string;
    note: NoteEvent | null;
    edgeHover: boolean;
    shiftHeld: boolean;
    cellY: number;
    cellH: number;
    previewSteps: number;
  }

  type DragState =
    | { kind: 'seek'; lastStep: number }
    | { kind: 'loop'; anchorSlot: number; lastStart: number; lastEnd: number }
    | {
        kind: 'pending-note';
        note: NoteEvent;
        edgeHit: boolean;
        shiftHeld: boolean;
        startX: number;
        startY: number;
        noteX: number;
        startStep: number;
        grabOffsetSteps: number;
      }
    | { kind: 'move'; note: NoteEvent; grabOffsetSteps: number; lastStep: number }
    | { kind: 'resize'; note: NoteEvent; noteX: number; lastDur: number }
    | { kind: 'transpose'; note: NoteEvent; startY: number; startMidi: number; lastMidi: number }
    | {
        kind: 'paint';
        stem: StemId;
        midi: number;
        padIndex?: number;
        rowIndex?: number;
        lastStep: number;
        paintedSteps: Set<number>;
      };

  interface RenderRuntime {
    bufW: number;
    bufH: number;
    /** Display context (non-null after effect setup), dpr-scaled transform applied. */
    ctx: CanvasRenderingContext2D;
    // Playhead state (exact audio clock; no JS-timer guessing)
    prevSmoothStep: number;
    elapsedPlaySteps: number;
    wasPlaying: boolean;
    // RVQ bar smoothing & peak hold
    smoothedRvq: Float32Array;
    rvqPeaks: Float32Array;
    rvqPeakAges: Float32Array;
    // Hex token stream buffer
    hexStream: Array<{ text: string; energy: number }>;
    lastHexSig: string;
    hexScrollPx: number;
    lastFrameMs: number;
    reducedMotion: boolean;
    // Interactive timeline state
    hover: HoverState | null;
    drag: DragState | null;
    activeHint: string | null;
    // ---- per-frame allocation caches (rebuilt only on change) ----
    /** Playhead wake gradient, created once in logical [0, 18] space, drawn via translate. */
    wakeGrad: CanvasGradient | null;
    titleSrc: string;
    titleText: string;
    readoutKey: number;
    readoutText: string;
    readoutW: number;
    loopKey: number;
    loopText: string;
    loopW: number;
    tagMode: string;
    tagW: number;
    rvqLayers: number;
    rvqCountText: string;
    footKey: number;
    footVals: [string, string, string];
    recKey: number;
    recStatusText: string;
    capKey: number;
    capText: string;
    countInSize: number;
    countInFont: string;
    /** Stem pitch-range cache keyed by the notes array identity. */
    notesRef: NoteEvent[] | null;
    stemMinMax: Record<StemId, { min: number; max: number }>;
    /** Per-frame stem hit flash (reused record, zero allocation). */
    stemFlash: Record<StemId, number>;
  }

  let runtimeRef: RenderRuntime | null = null;

  /** Cached stem pitch ranges: recomputed only when the notes array identity changes. */
  function cachedStemMinMax(
    rt: RenderRuntime,
    allNotes: NoteEvent[]
  ): Record<StemId, { min: number; max: number }> {
    if (rt.notesRef !== allNotes) {
      rt.notesRef = allNotes;
      rt.stemMinMax = computeStemMinMax(allNotes);
    }
    return rt.stemMinMax;
  }

  function toBufferCoords(clientX: number, clientY: number, rt: RenderRuntime): { bx: number; by: number } | null {
    if (!canvasEl || rt.bufW <= 0 || rt.bufH <= 0) return null;
    const rect = canvasEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      bx: ((clientX - rect.left) / rect.width) * rt.bufW,
      by: ((clientY - rect.top) / rect.height) * rt.bufH
    };
  }

  function findStemAtY(by: number, layout: SequencerLayout): number {
    for (let i = 0; i < 4; i++) {
      const top = getLaneTop(i, layout);
      if (by >= top - layout.laneGap * 0.5 && by <= top + layout.laneH + layout.laneGap * 0.5) {
        return i;
      }
    }
    return -1;
  }

  function inspectPointer(
    bx: number,
    by: number,
    shiftHeld: boolean,
    rt: RenderRuntime
  ): HoverState | null {
    if (telemetry.isRecording || rt.bufW <= 0 || rt.bufH <= 0) return null;
    const layout = computeSequencerLayout(rt.bufW, rt.bufH);

    // Clickable left stem gutter pills (exact pill geometry, shared with the renderer)
    for (let stemIdx = 0; stemIdx < 4; stemIdx++) {
      const laneTop = getLaneTop(stemIdx, layout);
      if (
        bx >= layout.pillX &&
        bx <= layout.pillX + layout.pillW &&
        by >= laneTop &&
        by <= laneTop + layout.laneH
      ) {
        const stem = STEMS[stemIdx];
        return {
          area: 'gutter',
          step: 0,
          stem,
          previewLabel: `select ${STEM_LABELS[stem]}`,
          shortTag: STEM_LABELS[stem],
          note: null,
          edgeHover: false,
          shiftHeld,
          cellY: laneTop,
          cellH: layout.laneH,
          previewSteps: 1
        };
      }
    }

    if (bx < layout.gridX || bx > layout.gridX + layout.gridW) return null;

    const step = clamp(Math.floor((bx - layout.gridX) / layout.stepW), 0, 63);

    // Top ruler zone
    if (by >= layout.topRowH && by < layout.gridY) {
      return {
        area: 'ruler',
        step,
        stem: null,
        previewLabel: shiftHeld
          ? `loop · drag from s${String(Math.floor(step / 4) * 4 + 1).padStart(2, '0')}`
          : `seek ${String(step + 1).padStart(2, '0')}/64`,
        shortTag: `s${step + 1}`,
        note: null,
        edgeHover: false,
        shiftHeld,
        cellY: layout.topRowH,
        cellH: layout.barRowH,
        previewSteps: 1
      };
    }

    if (by < layout.gridY || by > layout.gridY + layout.gridH) return null;

    const stemIdx = findStemAtY(by, layout);
    if (stemIdx < 0) return null;
    const stem = STEMS[stemIdx];
    const stemMinMax = cachedStemMinMax(rt, notes);
    const laneTop = getLaneTop(stemIdx, layout);
    const lanePad = stem === 'perc' || stem === 'vox' ? 2 : 3;
    const usableH = Math.max(12, layout.laneH - lanePad * 2);

    // Hit-test existing notes in this stem first: exact bounds take precedence over edge padding
    let hitNote: NoteEvent | null = null;
    let hitBox: ReturnType<typeof getNoteBox> | null = null;
    for (let pass = 0; pass < 2 && !hitNote; pass++) {
      const padL = pass === 0 ? 0 : 2;
      const padR = pass === 0 ? 1 : 4;
      const padY = pass === 0 ? 1 : 3;
      for (let i = notes.length - 1; i >= 0; i--) {
        const n = notes[i];
        if (n.stem !== stem) continue;
        const box = getNoteBox(n, layout, stemMinMax);
        if (
          bx >= box.nx - padL &&
          bx <= box.nx + box.nw + padR &&
          by >= box.ny - padY &&
          by <= box.ny + box.nh + padY
        ) {
          hitNote = n;
          hitBox = box;
          break;
        }
      }
    }

    if (hitNote && hitBox) {
      const edgeZone = hitBox.nw >= 14 ? 6 : Math.max(3, Math.floor(hitBox.nw * 0.42));
      const edgeHover = !shiftHeld && bx >= hitBox.nx + hitBox.nw - edgeZone && bx <= hitBox.nx + hitBox.nw + 4;
      const tag = getBlockLabel(hitNote);
      const durDisp = Math.max(1, Math.round(hitNote.durationSteps || 1));
      const hint =
        shiftHeld && (stem === 'bass' || stem === 'keys')
          ? `${tag.toLowerCase()} · drag up/dn`
          : edgeHover
            ? `${tag.toLowerCase()} · ${durDisp} stp · drag edge`
            : `${tag.toLowerCase()} · click del · drag move`;
      return {
        area: 'grid',
        step: clamp(Math.round(hitNote.step), 0, 63),
        stem,
        midi: hitNote.midi,
        padIndex: hitNote.padIndex,
        previewLabel: hint,
        shortTag: tag,
        note: hitNote,
        edgeHover,
        shiftHeld,
        cellY: hitBox.ny,
        cellH: hitBox.nh,
        previewSteps: durDisp
      };
    }

    // Empty cell target pitch / voice calculation
    let midi = 60;
    let padIndex: number | undefined;
    let cellY = laneTop + lanePad;
    let cellH = clamp(Math.floor(usableH * 0.28), 9, 15);
    let previewLabel = '';
    let shortTag = '';
    let previewSteps = stem === 'perc' ? 1 : 2;

    if (stem === 'perc') {
      const row = clamp(Math.floor(((by - (laneTop + lanePad)) / usableH) * 4), 0, 3);
      const voice = PERC_ROW_VOICES[row];
      const rowH = usableH / 4;
      midi = voice.midi;
      padIndex = row;
      cellH = clamp(Math.floor(rowH) - 2, 7, 19);
      cellY = Math.round(laneTop + lanePad + row * rowH + (rowH - cellH) * 0.5);
      shortTag = voice.short;
      previewLabel = `+ ${voice.label.toLowerCase()} · s${String(step + 1).padStart(2, '0')}`;
    } else if (stem === 'vox') {
      const row = clamp(Math.floor(((by - (laneTop + lanePad)) / usableH) * 4), 0, 3);
      const rowH = usableH / 4;
      padIndex = row;
      midi = VOX_PAD_MIDIS[row];
      cellH = clamp(Math.floor(rowH) - 2, 8, 20);
      cellY = Math.round(laneTop + lanePad + row * rowH + (rowH - cellH) * 0.5);
      shortTag = `P${row + 1}`;
      previewLabel = `+ vox p${row + 1} · s${String(step + 1).padStart(2, '0')}`;
    } else {
      cellH = stem === 'bass'
        ? clamp(Math.floor(usableH * 0.30), 11, 24)
        : clamp(Math.floor(usableH * 0.25), 9, 19);
      const { min, max } = stemMinMax[stem];
      // Center vertical pitch picking on the cursor (cellH/2 offset), so the
      // ghost preview lands on the pitch under the pointer, not the top edge.
      const normY = clamp((by - cellH * 0.5 - (laneTop + lanePad)) / Math.max(1, usableH - cellH), 0, 1);
      const rawMidi = min + (1 - normY) * (max - min);
      midi = snapMidiToPresetScale(rawMidi, activePresetCode, min, max);
      const normSnapped = clamp((midi - min) / Math.max(1, max - min), 0, 1);
      cellY = Math.round(laneTop + lanePad + (1 - normSnapped) * Math.max(0, usableH - cellH));
      shortTag = formatMidiName(midi);
      previewLabel = `+ ${STEM_LABELS[stem]} ${shortTag} · s${String(step + 1).padStart(2, '0')}`;
    }

    return {
      area: 'grid',
      step,
      stem,
      midi,
      padIndex,
      previewLabel,
      shortTag,
      note: null,
      edgeHover: false,
      shiftHeld,
      cellY,
      cellH,
      previewSteps
    };
  }

  function updateCursorFromHover(hover: HoverState | null, drag: DragState | null): void {
    if (telemetry.isRecording) {
      canvasCursor = 'default';
      return;
    }
    if (drag) {
      if (drag.kind === 'resize') canvasCursor = 'ew-resize';
      else if (drag.kind === 'transpose') canvasCursor = 'ns-resize';
      else if (drag.kind === 'move') canvasCursor = 'grabbing';
      else if (drag.kind === 'loop' || drag.kind === 'seek') canvasCursor = 'col-resize';
      else canvasCursor = 'crosshair';
      return;
    }
    if (!hover) {
      canvasCursor = 'default';
      return;
    }
    if (hover.area === 'gutter') {
      canvasCursor = 'pointer';
    } else if (hover.area === 'ruler') {
      canvasCursor = 'col-resize';
    } else if (hover.note) {
      if (hover.shiftHeld && (hover.stem === 'bass' || hover.stem === 'keys')) {
        canvasCursor = 'ns-resize';
      } else if (hover.edgeHover) {
        canvasCursor = 'ew-resize';
      } else {
        canvasCursor = 'grab';
      }
    } else {
      canvasCursor = 'crosshair';
    }
  }

  function hasNoteAtCell(step: number, stem: StemId, rowIndex?: number): boolean {
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (n.stem !== stem || Math.round(n.step) !== step) continue;
      if (stem === 'perc' && rowIndex !== undefined) {
        if (getPercRow(n) === rowIndex) return true;
      } else if (stem === 'vox' && rowIndex !== undefined) {
        if (getVoxRow(n) === rowIndex) return true;
      } else {
        return true;
      }
    }
    return false;
  }

  function handleCanvasPointerMove(event: PointerEvent): void {
    const rt = runtimeRef;
    if (!rt || rt.drag) return;
    const coords = toBufferCoords(event.clientX, event.clientY, rt);
    if (!coords) {
      rt.hover = null;
      updateCursorFromHover(null, null);
      return;
    }
    rt.hover = inspectPointer(coords.bx, coords.by, event.shiftKey, rt);
    updateCursorFromHover(rt.hover, null);
  }

  function handleCanvasPointerLeave(): void {
    const rt = runtimeRef;
    if (!rt || rt.drag) return;
    rt.hover = null;
    updateCursorFromHover(null, null);
  }

  function handleCanvasContextMenu(event: MouseEvent): void {
    const rt = runtimeRef;
    if (!rt || telemetry.isRecording) return;
    const coords = toBufferCoords(event.clientX, event.clientY, rt);
    if (!coords) return;
    const hit = inspectPointer(coords.bx, coords.by, event.shiftKey, rt);
    if (hit?.note) {
      event.preventDefault();
      onDeleteNote?.(hit.note.id);
    }
  }

  function handleCanvasPointerDown(event: PointerEvent): void {
    const rt = runtimeRef;
    if (!rt || telemetry.isRecording) return;
    const coords = toBufferCoords(event.clientX, event.clientY, rt);
    if (!coords) return;

    const hit = inspectPointer(coords.bx, coords.by, event.shiftKey, rt);
    if (!hit) return;

    // Right-click deletes existing note cleanly
    if (event.button === 2) {
      if (hit.note) {
        event.preventDefault();
        onDeleteNote?.(hit.note.id);
      }
      return;
    }
    if (event.button !== 0) return;

    event.preventDefault();

    if (hit.area === 'gutter' && hit.stem) {
      onSelectStem?.(hit.stem);
      return;
    }

    const layout = computeSequencerLayout(rt.bufW, rt.bufH);

    if (hit.area === 'ruler') {
      if (event.shiftKey) {
        const anchorSlot = clamp(Math.floor(hit.step / 4), 0, 15);
        const start = anchorSlot * 4;
        const end = (anchorSlot + 1) * 4;
        rt.drag = { kind: 'loop', anchorSlot, lastStart: start, lastEnd: end };
        rt.activeHint = `loop s${start + 1}–s${end}`;
        onSetLoopRange?.(start, end);
      } else {
        rt.drag = { kind: 'seek', lastStep: hit.step };
        rt.activeHint = `seek s${String(hit.step + 1).padStart(2, '0')}`;
        onSeekStep?.(hit.step);
      }
    } else if (hit.note) {
      const stemMinMax = cachedStemMinMax(rt, notes);
      const box = getNoteBox(hit.note, layout, stemMinMax);
      const startStep = clamp(Math.round(hit.note.step), 0, 63);
      rt.drag = {
        kind: 'pending-note',
        note: hit.note,
        edgeHit: hit.edgeHover,
        shiftHeld: event.shiftKey,
        startX: coords.bx,
        startY: coords.by,
        noteX: box.nx,
        startStep,
        grabOffsetSteps: Math.max(0, (coords.bx - box.nx) / layout.stepW)
      };
      rt.activeHint = hit.previewLabel;
    } else if (hit.stem && hit.midi !== undefined) {
      const rowIndex = hit.stem === 'perc' || hit.stem === 'vox' ? hit.padIndex : undefined;
      rt.drag = {
        kind: 'paint',
        stem: hit.stem,
        midi: hit.midi,
        padIndex: hit.padIndex,
        rowIndex,
        lastStep: hit.step,
        paintedSteps: new Set([hit.step])
      };
      rt.activeHint = hit.previewLabel;
      onToggleOrAddNote?.(hit.step, hit.stem, hit.midi, hit.padIndex);
    }

    updateCursorFromHover(hit, rt.drag);

    const onWinMove = (moveEvent: PointerEvent) => {
      if (!rt.drag) return;
      const mc = toBufferCoords(moveEvent.clientX, moveEvent.clientY, rt);
      if (!mc) return;
      const d = rt.drag;
      const curStep = clamp(Math.floor((mc.bx - layout.gridX) / layout.stepW), 0, 63);

      if (d.kind === 'seek') {
        if (curStep !== d.lastStep) {
          d.lastStep = curStep;
          rt.activeHint = `seek s${String(curStep + 1).padStart(2, '0')}`;
          onSeekStep?.(curStep);
        }
      } else if (d.kind === 'loop') {
        const curSlot = clamp(Math.floor(curStep / 4), 0, 15);
        const start = Math.min(d.anchorSlot, curSlot) * 4;
        const end = (Math.max(d.anchorSlot, curSlot) + 1) * 4;
        if (start !== d.lastStart || end !== d.lastEnd) {
          d.lastStart = start;
          d.lastEnd = end;
          rt.activeHint = `loop s${start + 1}–s${end}`;
          onSetLoopRange?.(start, end);
        }
      } else if (d.kind === 'pending-note') {
        const dx = mc.bx - d.startX;
        const dy = mc.by - d.startY;
        if (Math.abs(dx) >= 4 || Math.abs(dy) >= 4) {
          if ((d.shiftHeld || moveEvent.shiftKey) && (d.note.stem === 'bass' || d.note.stem === 'keys')) {
            rt.drag = {
              kind: 'transpose',
              note: d.note,
              startY: d.startY,
              startMidi: d.note.midi,
              lastMidi: d.note.midi
            };
          } else if (d.edgeHit) {
            rt.drag = {
              kind: 'resize',
              note: d.note,
              noteX: d.noteX,
              lastDur: Math.max(1, Math.round(d.note.durationSteps || 1))
            };
          } else if (Math.abs(dx) >= 5) {
            rt.drag = {
              kind: 'move',
              note: d.note,
              grabOffsetSteps: d.grabOffsetSteps,
              lastStep: d.startStep
            };
          }
          updateCursorFromHover(null, rt.drag);
        }
      } else if (d.kind === 'move') {
        const dur = Math.max(1, Math.round(d.note.durationSteps || 1));
        const maxStep = Math.max(0, 64 - dur);
        const nextStep = clamp(
          Math.round((mc.bx - layout.gridX) / layout.stepW - d.grabOffsetSteps),
          0,
          maxStep
        );
        if (nextStep !== d.lastStep) {
          d.lastStep = nextStep;
          rt.activeHint = `move ${getBlockLabel(d.note).toLowerCase()} → s${String(nextStep + 1).padStart(2, '0')}`;
          onUpdateNote?.(d.note.id, { step: nextStep });
        }
      } else if (d.kind === 'resize') {
        const maxDur = Math.max(1, Math.min(8, 64 - Math.round(d.note.step)));
        const nextDur = clamp(Math.round((mc.bx - d.noteX) / layout.stepW), 1, maxDur);
        if (nextDur !== d.lastDur) {
          d.lastDur = nextDur;
          rt.activeHint = `resize ${getBlockLabel(d.note).toLowerCase()} → ${nextDur} stp`;
          onUpdateNote?.(d.note.id, { durationSteps: nextDur });
        }
      } else if (d.kind === 'transpose') {
        const minM = d.note.stem === 'bass' ? 21 : 36;
        const maxM = d.note.stem === 'bass' ? 60 : 88;
        const deltaSemi = Math.round((d.startY - mc.by) / 4);
        const nextMidi = clamp(d.startMidi + deltaSemi, minM, maxM);
        if (nextMidi !== d.lastMidi) {
          d.lastMidi = nextMidi;
          const noteName = formatMidiName(nextMidi);
          rt.activeHint = `pitch ${noteName.toLowerCase()} (${nextMidi})`;
          onUpdateNote?.(d.note.id, { midi: nextMidi, note: noteName });
        }
      } else if (d.kind === 'paint') {
        const from = Math.min(d.lastStep, curStep);
        const to = Math.max(d.lastStep, curStep);
        for (let s = from; s <= to; s++) {
          if (d.paintedSteps.has(s)) continue;
          d.paintedSteps.add(s);
          if (!hasNoteAtCell(s, d.stem, d.rowIndex)) {
            onToggleOrAddNote?.(s, d.stem, d.midi, d.padIndex);
          }
        }
        d.lastStep = curStep;
        rt.activeHint = `paint ${STEM_LABELS[d.stem]} · s${String(curStep + 1).padStart(2, '0')}`;
      }
    };

    const onWinUp = (upEvent: PointerEvent) => {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp);
      window.removeEventListener('pointercancel', onWinUp);
      const d = rt.drag;
      rt.drag = null;
      rt.activeHint = null;
      if (d?.kind === 'pending-note' && !d.shiftHeld) {
        onDeleteNote?.(d.note.id);
      }
      const uc = toBufferCoords(upEvent.clientX, upEvent.clientY, rt);
      rt.hover = uc ? inspectPointer(uc.bx, uc.by, upEvent.shiftKey, rt) : null;
      updateCursorFromHover(rt.hover, null);
    };

    window.addEventListener('pointermove', onWinMove);
    window.addEventListener('pointerup', onWinUp);
    window.addEventListener('pointercancel', onWinUp);
  }

  $effect(() => {
    const container = viewportEl;
    const canvas = canvasEl;
    if (!container || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    const rt: RenderRuntime = {
      bufW: 0,
      bufH: 0,
      ctx,
      prevSmoothStep: 0,
      elapsedPlaySteps: 0,
      wasPlaying: false,
      smoothedRvq: new Float32Array(8),
      rvqPeaks: new Float32Array(8),
      rvqPeakAges: new Float32Array(8),
      hexStream: [],
      lastHexSig: '',
      hexScrollPx: 0,
      lastFrameMs: performance.now(),
      reducedMotion: motionQuery.matches,
      hover: null,
      drag: null,
      activeHint: null,
      wakeGrad: null,
      titleSrc: '',
      titleText: 'kt-01',
      readoutKey: -1,
      readoutText: '01.01',
      readoutW: 0,
      loopKey: -1,
      loopText: '',
      loopW: 0,
      tagMode: '',
      tagW: 0,
      rvqLayers: -1,
      rvqCountText: '8/8',
      footKey: -1,
      footVals: ['', '', ''],
      recKey: -1,
      recStatusText: 'capturing',
      capKey: -1,
      capText: '',
      countInSize: -1,
      countInFont: '',
      notesRef: null,
      stemMinMax: computeStemMinMax([]),
      stemFlash: { bass: 0, keys: 0, vox: 0, perc: 0 }
    };
    runtimeRef = rt;

    const onMotionChange = (e: MediaQueryListEvent) => {
      rt.reducedMotion = e.matches;
    };
    motionQuery.addEventListener('change', onMotionChange);

    function resizeBuffers(cssW: number, cssH: number): void {
      if (!canvas) return;
      const g = rt.ctx;
      const w = Math.max(300, Math.round(cssW));
      const h = Math.max(160, Math.round(cssH));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (rt.bufW === w && rt.bufH === h) return;
      rt.bufW = w;
      rt.bufH = h;
    }

    const rect = container.getBoundingClientRect();
    resizeBuffers(rect.width || 640, rect.height || 240);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cr = entry.contentRect;
        if (cr.width > 0 && cr.height > 0) {
          resizeBuffers(cr.width, cr.height);
        }
      }
    });
    ro.observe(container);

    function updatePlayheadAndMeters(
      dtSec: number,
      tel: TelemetrySnapshot,
      currentBpm: number,
      effStart: number,
      effEnd: number
    ): number {
      const rawStep = Number.isFinite(tel.activeStep) ? tel.activeStep : 0;

      // Exact audio-clock playhead: tel.activeStep is already continuous and
      // sample-accurate while playing (engine interpolates from the Web Audio
      // clock), so use it directly — no JS-timer sub-step guessing.
      const smoothStep = wrapStep(rawStep);
      if (tel.isPlaying) {
        if (!rt.wasPlaying) {
          rt.elapsedPlaySteps = 0;
          rt.prevSmoothStep = smoothStep;
        } else {
          // Accumulate positive progress within the active loop; large jumps
          // (seeks) are rejected so elapsedPlaySteps stays monotonic.
          const loopLen = Math.max(4, effEnd - effStart);
          const delta = (smoothStep - rt.prevSmoothStep + loopLen) % loopLen;
          if (delta < loopLen * 0.5) {
            rt.elapsedPlaySteps += delta;
          }
          rt.prevSmoothStep = smoothStep;
        }
      } else {
        rt.elapsedPlaySteps = 0;
        rt.prevSmoothStep = smoothStep;
      }
      rt.wasPlaying = tel.isPlaying;

      // Smooth RVQ bar ballistics (fast attack, smooth decay + peak hold)
      const levels = tel.rvqLevels;
      const attackRate = 1 - Math.exp(-dtSec * 28);
      const decayRate = 1 - Math.exp(-dtSec * 9);
      for (let i = 0; i < 8; i++) {
        const rawVal = levels && i < levels.length && Number.isFinite(levels[i]) ? clamp(levels[i], 0, 1) : 0;
        const cur = rt.smoothedRvq[i];
        rt.smoothedRvq[i] = rawVal >= cur ? cur + (rawVal - cur) * attackRate : cur + (rawVal - cur) * decayRate;

        if (rt.smoothedRvq[i] >= rt.rvqPeaks[i]) {
          rt.rvqPeaks[i] = rt.smoothedRvq[i];
          rt.rvqPeakAges[i] = 0;
        } else {
          rt.rvqPeakAges[i] += dtSec;
          if (rt.rvqPeakAges[i] > 0.35) {
            rt.rvqPeaks[i] = Math.max(0, rt.rvqPeaks[i] - dtSec * 1.1);
          }
        }
      }

      // Update scrolling hex token stream from telemetry.hexTokens
      const tokens = tel.hexTokens ?? [];
      const sig = tokens.join('|');
      const rms = Number.isFinite(tel.rms) ? clamp(tel.rms, 0, 1) : 0;
      if (sig !== rt.lastHexSig && tokens.length > 0) {
        rt.lastHexSig = sig;
        for (let i = 0; i < tokens.length; i++) {
          const formatted = String(tokens[i]).trim().toUpperCase();
          if (!formatted) continue;
          rt.hexStream.push({ text: formatted, energy: Math.max(0.3, rms) });
        }
        if (rt.hexStream.length > 36) {
          rt.hexStream.splice(0, rt.hexStream.length - 36);
        }
      } else if (rt.hexStream.length === 0 && tokens.length > 0) {
        for (let i = 0; i < tokens.length; i++) {
          const formatted = String(tokens[i]).trim().toUpperCase();
          if (formatted) rt.hexStream.push({ text: formatted, energy: 0.45 });
        }
      }

      // Advance scroll proportional to live audio output
      if (!rt.reducedMotion && (rms > 0.015 || tel.isPlaying || tel.isRecording)) {
        const speedPxPerSec = 18 + rms * 96 + (tel.isRecording ? 14 : 0);
        rt.hexScrollPx += speedPxPerSec * dtSec;
      }
      for (let i = 0; i < rt.hexStream.length; i++) {
        rt.hexStream[i].energy = Math.max(0.22, rt.hexStream[i].energy - dtSec * 0.85);
      }

      return smoothStep;
    }

    // =================================================================
    // LEFT ~72%: Minimal geometric 4-lane sequencer (TE vector)
    // =================================================================
    function renderSequencerView(
      W: number,
      splitX: number,
      H: number,
      smoothStep: number,
      tel: TelemetrySnapshot,
      allNotes: NoteEvent[],
      muted: Record<StemId, boolean>,
      presetCode: string,
      effLoopStart: number,
      effLoopEnd: number,
      activeStem: StemId | null,
      mode: EngineMode
    ): void {
      const g = rt.ctx;
      const layout = computeSequencerLayout(W, H);
      const {
        compact,
        padL,
        padR,
        topRowH,
        barRowH,
        pillX,
        pillW,
        gridX,
        gridW,
        gridY,
        gridH,
        laneGap,
        laneH,
        stepW,
        barW
      } = layout;

      const draggedNoteId =
        rt.drag &&
        (rt.drag.kind === 'move' ||
          rt.drag.kind === 'resize' ||
          rt.drag.kind === 'transpose' ||
          rt.drag.kind === 'pending-note')
          ? rt.drag.note.id
          : null;

      const hasCustomLoop = effLoopStart > 0 || effLoopEnd < 64;
      const lx0 = gridX + effLoopStart * stepW;
      const lx1 = gridX + effLoopEnd * stepW;

      // ----------------------------------------------------------------
      // 1) Header row: 6px live dot + 12.5px title + tabular cluster
      // ----------------------------------------------------------------
      const midY = Math.round(topRowH / 2) + 0.5;
      const dotR = 3;
      g.fillStyle = tel.isPlaying ? C_SIGNAL : C_DOT_DIM;
      g.beginPath();
      g.arc(padL + dotR, midY, dotR, 0, Math.PI * 2);
      g.fill();

      if (rt.titleSrc !== presetCode) {
        rt.titleSrc = presetCode;
        rt.titleText = (presetCode || 'kt-01').toLowerCase();
      }
      const titleX = padL + dotR * 2 + 6;
      const rightX = splitX - padR;
      const rowAvail = Math.max(24, rightX - titleX);
      const hint = rt.activeHint ?? rt.hover?.previewLabel ?? null;

      if (hint) {
        // Transient interaction feedback replaces the resting cluster.
        const titleMaxW = Math.max(36, rowAvail * 0.5 - 4);
        g.font = F_TITLE;
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.fillStyle = C_TEXT_WHITE;
        g.fillText(rt.titleText, titleX, midY, titleMaxW);
        g.font = F_HINT;
        g.textAlign = 'right';
        g.fillText(hint, rightX, midY, Math.max(24, rowAvail - titleMaxW - 6));
      } else {
        // Resting cluster, right to left: bar.step readout · loop tag · engine tag.
        const barIdx = clamp(Math.floor(smoothStep / 16), 0, 3);
        const stepIdx = clamp(Math.floor(smoothStep) - barIdx * 16, 0, 15);
        const rk = barIdx * 100 + stepIdx;
        if (rt.readoutKey !== rk) {
          rt.readoutKey = rk;
          rt.readoutText =
            `${String(barIdx + 1).padStart(2, '0')}.${String(stepIdx + 1).padStart(2, '0')}`;
          g.font = F_READOUT;
          rt.readoutW = g.measureText(rt.readoutText).width;
        }
        if (rt.tagMode !== mode) {
          rt.tagMode = mode;
          g.font = F_TAG_UI;
          rt.tagW = g.measureText(mode).width;
        }
        let clusterW = rt.readoutW + 9 + rt.tagW;
        if (hasCustomLoop) {
          const lk = effLoopStart * 100 + effLoopEnd;
          if (rt.loopKey !== lk) {
            rt.loopKey = lk;
            rt.loopText = `s${effLoopStart + 1}–s${effLoopEnd}`;
            g.font = F_TAG_MONO;
            rt.loopW = g.measureText(rt.loopText).width;
          }
          clusterW += 9 + rt.loopW;
        }

        g.font = F_TITLE;
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.fillStyle = C_TEXT_WHITE;
        g.fillText(rt.titleText, titleX, midY, Math.max(36, rightX - titleX - clusterW - 8));

        let rx = rightX;
        g.font = F_READOUT;
        g.textAlign = 'right';
        g.fillStyle = C_TEXT_WHITE;
        g.fillText(rt.readoutText, rx, midY);
        rx -= rt.readoutW + 9;
        if (hasCustomLoop) {
          g.font = F_TAG_MONO;
          g.fillStyle = C_SIGNAL;
          g.fillText(rt.loopText, rx, midY);
          rx -= rt.loopW + 9;
        }
        g.font = F_TAG_UI;
        g.fillStyle = mode === 'live' ? C_LIVE_GREEN : C_TEXT_MUTED;
        g.fillText(mode, rx, midY);
      }

      // ----------------------------------------------------------------
      // 2) Bar ruler: 11px numerals + 2.5px loop bracket
      // ----------------------------------------------------------------
      const rulerY = topRowH;
      const rulerH = barRowH;
      const activeBarIdx = clamp(Math.floor(smoothStep / 16), 0, 3);

      g.font = F_RULER_NUM;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      for (let b = 0; b < 4; b++) {
        const isCur = b === activeBarIdx && (tel.isPlaying || tel.activeStep > 0);
        g.fillStyle = isCur ? C_TEXT_WHITE : C_TEXT_MUTED;
        g.fillText(String(b + 1), gridX + b * barW + 3, rulerY + rulerH / 2 + 0.5);
      }

      // Quiet 4-step ticks along the ruler baseline
      g.fillStyle = C_GUIDE_BEAT;
      for (let s = 4; s < 64; s += 4) {
        const sx = Math.round(gridX + s * stepW);
        if (s % 16 === 0) continue;
        g.fillRect(sx, rulerY + rulerH - 5, 1, 4);
      }

      // Bold 2.5px signal-orange loop bracket along the top of the ruler
      if (hasCustomLoop) {
        g.fillStyle = C_SIGNAL;
        g.fillRect(lx0, rulerY + 1, Math.max(2.5, lx1 - lx0), 2.5);
        g.fillRect(lx0, rulerY + 1, 2, rulerH - 3);
        g.fillRect(Math.max(lx0, lx1 - 2), rulerY + 1, 2, rulerH - 3);
      }

      // ----------------------------------------------------------------
      // 3) Lane geometry: separators, 16th guides, beat + bar dividers
      // ----------------------------------------------------------------
      g.fillStyle = C_LANE_HAIR;
      for (let i = 1; i < 4; i++) {
        const y = Math.round(getLaneTop(i, layout) - laneGap / 2);
        g.fillRect(gridX, y, gridW, 1);
      }

      if (stepW >= 5) {
        g.fillStyle = C_GUIDE_STEP;
        for (let s = 1; s < 64; s++) {
          if (s % 4 === 0) continue;
          const sx = Math.round(gridX + s * stepW);
          g.fillRect(sx, gridY + 1, 1, gridH - 2);
        }
      }

      g.fillStyle = C_GUIDE_BEAT;
      for (let s = 4; s < 64; s += 4) {
        if (s % 16 === 0) continue;
        const sx = Math.round(gridX + s * stepW);
        g.fillRect(sx, gridY + 1, 1, gridH - 2);
      }

      g.fillStyle = C_BAR_DIV;
      for (let s = 16; s < 64; s += 16) {
        const sx = Math.round(gridX + s * stepW);
        g.fillRect(sx, gridY + 1, 1, gridH - 2);
      }

      // ----------------------------------------------------------------
      // 4) Note blocks: radius 3, 1.5px border, 2.5px onset bar
      // ----------------------------------------------------------------
      const stemMinMax = cachedStemMinMax(rt, allNotes);
      const stemFlash = rt.stemFlash;
      stemFlash.bass = 0;
      stemFlash.keys = 0;
      stemFlash.vox = 0;
      stemFlash.perc = 0;
      const hoveredNoteId = rt.hover && !rt.drag ? rt.hover.note?.id ?? null : null;
      let hoveredBox: ReturnType<typeof getNoteBox> | null = null;

      for (let i = 0; i < allNotes.length; i++) {
        const note = allNotes[i];
        const box = getNoteBox(note, layout, stemMinMax);
        if (box.stemIdx === -1) continue;
        // Track the hovered block (muted included) for the post-loop outline.
        if (hoveredNoteId === note.id) hoveredBox = box;

        const isMuted = Boolean(muted[note.stem]);
        const { nx, nw, ny, nh, dur } = box;
        const vel = note.velocity > 1 ? clamp(note.velocity / 127, 0.12, 1) : clamp(note.velocity, 0.12, 1);
        const isGhostPerc = note.stem === 'perc' && vel < 0.25;
        const isDragged = draggedNoteId === note.id;
        const color = TE_STEM[note.stem];

        // Hit flash & sustain: loop-safe so notes outside a custom loop never
        // falsely flash, and loop wraparound flashes match the audible loop.
        let hitFlash = 0;
        let isSustained = false;
        const noteStep = wrapStep(note.step);
        const inLoop = !hasCustomLoop || (noteStep >= effLoopStart && noteStep < effLoopEnd);
        if (tel.isPlaying && !isMuted && inLoop) {
          const loopLen = hasCustomLoop ? Math.max(4, effLoopEnd - effLoopStart) : 64;
          const stepsSinceOnset = hasCustomLoop
            ? ((smoothStep - effLoopStart) - (noteStep - effLoopStart) + loopLen) % loopLen
            : (smoothStep - noteStep + 64) % 64;
          if (stepsSinceOnset <= rt.elapsedPlaySteps + 0.05) {
            isSustained = stepsSinceOnset < dur;
            if (stepsSinceOnset < 1.25) {
              hitFlash = 1 - stepsSinceOnset / 1.25;
            }
          }
        }
        if (hitFlash > stemFlash[note.stem] || isSustained) {
          stemFlash[note.stem] = Math.max(stemFlash[note.stem], isSustained ? 0.9 : hitFlash);
        }

        const rx = nx;
        const ry = ny;
        const rw = nw;
        const rh = nh;
        const isActive = isSustained || hitFlash > 0.35 || isDragged;

        if (isMuted) {
          // Clean dim wireframe (still clickable/editable)
          g.fillStyle = ST_A10[note.stem];
          rr(g, rx, ry, rw, rh, 3);
          g.fill();
          g.strokeStyle = C_MUTED_WIRE;
          g.lineWidth = 1.5;
          rr(g, rx + 0.75, ry + 0.75, rw - 1.5, rh - 1.5, 2.25);
          g.stroke();
          continue;
        }

        if (isActive) {
          // Soft glow via two concentric rounded rings (no per-frame gradients)
          g.fillStyle = ST_A07[note.stem];
          rr(g, rx - 4, ry - 4, rw + 8, rh + 8, 6);
          g.fill();
          g.fillStyle = ST_A12[note.stem];
          rr(g, rx - 2, ry - 2, rw + 4, rh + 4, 4.5);
          g.fill();

          g.fillStyle = color;
          rr(g, rx, ry, rw, rh, 3);
          g.fill();
          // Crisp white onset accent on the left edge
          g.fillStyle = C_TEXT_WHITE;
          g.fillRect(rx, ry + 1, 2.5, Math.max(1, rh - 2));
        } else if (isGhostPerc) {
          // Quiet 16th ghost percussion tile
          g.fillStyle = ST_A14[note.stem];
          rr(g, rx, ry, rw, rh, 3);
          g.fill();
          g.fillStyle = ST_A35[note.stem];
          g.fillRect(rx, ry + 1, 2.5, Math.max(1, rh - 2));
        } else {
          // Rest state: 28% fill + crisp 1.5px border + solid 2.5px onset bar
          g.fillStyle = ST_A28[note.stem];
          rr(g, rx, ry, rw, rh, 3);
          g.fill();
          g.strokeStyle = color;
          g.lineWidth = 1.5;
          rr(g, rx + 0.75, ry + 0.75, rw - 1.5, rh - 1.5, 2.25);
          g.stroke();
          g.fillStyle = color;
          g.fillRect(rx, ry + 1, 2.5, Math.max(1, rh - 2));
        }

        // Inline pitch / pad micro-label (melodic + vox only); 10px inside tall blocks
        if (note.stem !== 'perc' && rw >= 24 && rh >= 12) {
          const lbl = getBlockLabel(note);
          g.font = rh >= 16 ? F_NOTE_LBL_BIG : F_NOTE_LBL;
          g.textAlign = 'left';
          g.textBaseline = 'middle';
          g.fillStyle = isActive ? '#000000' : C_TEXT_WHITE;
          g.fillText(lbl, rx + 5.5, ry + rh / 2 + 0.5, Math.max(4, rw - 8));
        }
      }

      // ----------------------------------------------------------------
      // 5) Dim steps outside the active custom loop range
      // ----------------------------------------------------------------
      if (hasCustomLoop) {
        g.fillStyle = C_DIM_LOOP;
        if (lx0 > gridX) {
          g.fillRect(gridX, rulerY, lx0 - gridX, rulerH);
          g.fillRect(gridX, gridY, lx0 - gridX, gridH);
        }
        if (lx1 < gridX + gridW) {
          g.fillRect(lx1, rulerY, gridX + gridW - lx1, rulerH);
          g.fillRect(lx1, gridY, gridX + gridW - lx1, gridH);
        }
      }

      // ----------------------------------------------------------------
      // 6) Hover reticles: flush note outline + ruler caret + ghost preview
      // ----------------------------------------------------------------
      const hv = rt.hover;
      if (hv && !rt.drag) {
        // Hovered note outline: flush on the exact block rect, drawn after the
        // note loop so stacked chord blocks never paint over it (muted included).
        if (hoveredBox) {
          const { nx, ny, nw, nh } = hoveredBox;
          g.strokeStyle = C_TEXT_WHITE;
          g.lineWidth = 1.5;
          rr(g, nx + 0.75, ny + 0.75, nw - 1.5, nh - 1.5, 2.25);
          g.stroke();
          if (rt.hover?.edgeHover) {
            g.fillStyle = C_TEXT_WHITE;
            g.fillRect(nx + nw - 1.5, ny, 3, nh);
          }
        }

        if (hv.area === 'ruler') {
          const sx = gridX + hv.step * stepW;
          g.fillStyle = 'rgba(255,255,255,0.28)';
          g.fillRect(Math.round(sx), rulerY + rulerH - 1, 1, gridH + 2);
          g.fillStyle = C_TEXT_WHITE;
          g.beginPath();
          g.moveTo(sx - 4, rulerY + 3);
          g.lineTo(sx + 4, rulerY + 3);
          g.lineTo(sx, rulerY + 7);
          g.closePath();
          g.fill();
        } else if (hv.area === 'grid' && !hv.note && hv.stem) {
          const color = TE_STEM[hv.stem];
          // X/width unified with getNoteBox so the ghost matches the created block 1:1
          const rawX = Math.round(gridX + hv.step * stepW) + 1;
          const maxRight = Math.round(gridX + gridW) - 1;
          const cx = Math.min(rawX, maxRight - 5);
          const cw = Math.max(5, Math.min(maxRight - cx, Math.round(hv.previewSteps * stepW) - 2));
          const cy = Math.round(hv.cellY);
          const ch = Math.round(hv.cellH);

          g.fillStyle = ST_A10[hv.stem];
          rr(g, cx, cy, cw, ch, 3);
          g.fill();
          g.strokeStyle = ST_A75[hv.stem];
          g.lineWidth = 1.5;
          g.setLineDash([3, 2]);
          rr(g, cx + 0.75, cy + 0.75, cw - 1.5, ch - 1.5, 2.25);
          g.stroke();
          g.setLineDash([]);

          if (cw >= 18 && ch >= 11 && hv.shortTag) {
            g.font = F_NOTE_LBL;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillStyle = color;
            g.fillText(hv.shortTag, cx + cw / 2, cy + ch / 2 + 0.5, cw - 4);
          }
        }
      }

      // ----------------------------------------------------------------
      // 7) Left stem gutter: 6.5px LEDs, 11.5px badges, 9px sub-labels
      // ----------------------------------------------------------------
      for (let i = 0; i < 4; i++) {
        const stem = STEMS[i];
        const isMuted = Boolean(muted[stem]);
        const isSelected = activeStem === stem;
        const isGutterHover = hv?.area === 'gutter' && hv.stem === stem;
        const lTop = getLaneTop(i, layout);
        const lH = laneH;
        const laneMidY = lTop + lH * 0.5;
        const label = STEM_LABELS[stem];

        const pillH = clamp(lH - 8, 16, 24);
        const pillY = Math.round(laneMidY - pillH / 2);

        if (isSelected) {
          g.fillStyle = 'rgba(255,255,255,0.12)';
          rr(g, pillX, pillY, pillW, pillH, pillH / 2);
          g.fill();
          g.strokeStyle = 'rgba(255,255,255,0.4)';
          g.lineWidth = 1.5;
          rr(g, pillX + 0.75, pillY + 0.75, pillW - 1.5, pillH - 1.5, (pillH - 1.5) / 2);
          g.stroke();
        } else if (isGutterHover) {
          g.strokeStyle = 'rgba(255,255,255,0.28)';
          g.lineWidth = 1.5;
          rr(g, pillX + 0.75, pillY + 0.75, pillW - 1.5, pillH - 1.5, (pillH - 1.5) / 2);
          g.stroke();
        }

        // Colored 7px LED dot (dim when muted, flashes white on note hit)
        const flash = stemFlash[stem];
        g.fillStyle = isMuted ? C_LED_DIM : flash > 0.3 ? C_TEXT_WHITE : TE_STEM[stem];
        g.beginPath();
        g.arc(pillX + 8.5, laneMidY, 3.5, 0, Math.PI * 2);
        g.fill();

        // Lowercase stem badge
        g.font = F_BADGE;
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.fillStyle = isSelected || isGutterHover ? C_TEXT_WHITE : isMuted ? C_TEXT_MUTED2 : C_TEXT_MUTED;
        g.fillText(label, pillX + 16.5, laneMidY + 0.5);

        // Clean 1px strikethrough on muted stems
        if (isMuted) {
          g.fillStyle = C_TEXT_MUTED2;
          g.fillRect(pillX + 15.5, Math.round(laneMidY), Math.max(8, pillW - 25), 1);
        }

        // Sub-row micro labels (H/C/S/K for perc, 1..4 for vox)
        const hasSubRows = (stem === 'perc' || stem === 'vox') && lH >= 36 && !compact;
        if (hasSubRows) {
          const innerTop = lTop + 2;
          const innerH = lH - 4;
          const rowH = innerH / 4;
          g.font = lH >= 56 ? F_SUBROW_BIG : F_SUBROW;
          g.textAlign = 'right';
          g.textBaseline = 'middle';
          g.fillStyle = isMuted ? C_CRUSH_IDX : C_TEXT_MUTED;
          for (let rIdx = 0; rIdx < 4; rIdx++) {
            const ry = innerTop + (rIdx + 0.5) * rowH + 0.5;
            const subChar = stem === 'perc' ? PERC_ROW_VOICES[rIdx].short : String(rIdx + 1);
            g.fillText(subChar, gridX - 4, ry);
          }
        }
      }

      // ----------------------------------------------------------------
      // 8) Playhead: cached wake gradient + crisp 2px line + 8px caret
      // ----------------------------------------------------------------
      const headX = gridX + (smoothStep / 64) * gridW;
      if (tel.isPlaying && headX > gridX) {
        if (!rt.wakeGrad) {
          const grad = g.createLinearGradient(0, 0, 18, 0);
          grad.addColorStop(0, 'rgba(255,255,255,0)');
          grad.addColorStop(1, C_WAKE_END);
          rt.wakeGrad = grad;
        }
        const tx = Math.max(gridX, headX - 18);
        g.save();
        g.translate(tx, 0);
        g.fillStyle = rt.wakeGrad;
        g.fillRect(0, gridY, headX - tx, gridH);
        g.restore();
      }

      g.fillStyle = tel.isPlaying ? C_TEXT_WHITE : 'rgba(255,255,255,0.45)';
      g.fillRect(headX - 1, gridY, 2, gridH);

      // 8px signal-orange inverted-triangle caret at the ruler
      g.fillStyle = tel.isPlaying ? C_SIGNAL : 'rgba(255,85,0,0.55)';
      g.beginPath();
      g.moveTo(headX - 4, rulerY + rulerH - 7);
      g.lineTo(headX + 4, rulerY + rulerH - 7);
      g.lineTo(headX, rulerY + rulerH - 1);
      g.closePath();
      g.fill();
    }

    // =================================================================
    // Recording mode view (left panel while telemetry.isRecording)
    // =================================================================
    function renderRecordingView(
      splitX: number,
      H: number,
      nowMs: number,
      tel: TelemetrySnapshot,
      presetCode: string
    ): void {
      const g = rt.ctx;
      const compact = splitX < 440 || H < 210;
      const padL = compact ? 8 : 10;
      const padR = 10;
      const contentW = Math.max(80, splitX - padL - padR);
      const headerH = compact ? 24 : 28;
      const midY = Math.round(headerH / 2) + 0.5;

      // rec badge: signal-orange pill with blinking 6.5px dot
      const blinkOn = rt.reducedMotion || Math.floor(nowMs / 320) % 2 === 0;
      const pillW = 48;
      const pillH = 18;
      g.fillStyle = C_REC_PILL;
      rr(g, padL, midY - pillH / 2, pillW, pillH, pillH / 2);
      g.fill();
      g.strokeStyle = C_SIGNAL;
      g.lineWidth = 1.5;
      rr(g, padL + 0.75, midY - pillH / 2 + 0.75, pillW - 1.5, pillH - 1.5, (pillH - 1.5) / 2);
      g.stroke();
      g.fillStyle = blinkOn ? C_SIGNAL : C_REC_BLINK_DIM;
      g.beginPath();
      g.arc(padL + 9, midY, 3.25, 0, Math.PI * 2);
      g.fill();
      g.font = F_REC_PILL;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillStyle = C_SIGNAL;
      g.fillText('rec', padL + 16, midY + 0.5);

      if (rt.titleSrc !== presetCode) {
        rt.titleSrc = presetCode;
        rt.titleText = (presetCode || 'kt-01').toLowerCase();
      }
      g.font = F_REC_TITLE;
      g.fillStyle = C_TEXT_WHITE;
      g.fillText(rt.titleText, padL + pillW + 10, midY, Math.max(40, contentW - pillW - 110));

      const countIn = Number.isFinite(tel.countInBeat) ? Math.round(tel.countInBeat) : 0;
      const rk = countIn * 1000 + (countIn > 0 ? 1 : 0);
      if (rt.recKey !== rk) {
        rt.recKey = rk;
        rt.recStatusText = countIn > 0 ? `count-in ${clamp(countIn, 1, 4)}/4` : 'capturing';
      }
      g.font = F_REC_STATUS;
      g.textAlign = 'right';
      g.fillStyle = countIn > 0 ? C_TEXT_WHITE : C_TEXT_MUTED;
      g.fillText(rt.recStatusText, splitX - padR, midY);

      // 12px-tall 4-segment capture progress bar at the bottom
      const progBarH = 12;
      const progTop = H - progBarH - 8;
      const prog = Number.isFinite(tel.recordProgress) ? clamp(tel.recordProgress, 0, 1) : 0;
      const capBar = clamp(Math.floor(prog * 4) + 1, 1, 4);
      const pct = Math.round(prog * 100);

      g.font = F_CAPTURE_LBL;
      g.textAlign = 'left';
      g.textBaseline = 'top';
      g.fillStyle = C_TEXT_MUTED;
      g.fillText('capture', padL, progTop - 15);
      const ck = capBar * 1000 + pct;
      if (rt.capKey !== ck) {
        rt.capKey = ck;
        rt.capText = `${capBar}/4 · ${pct}%`;
      }
      g.font = F_CAPTURE_VAL;
      g.textAlign = 'right';
      g.fillStyle = C_TEXT_WHITE;
      g.fillText(rt.capText, splitX - padR, progTop - 15);

      const segGap = 3;
      const segW = (contentW - segGap * 3) / 4;
      for (let b = 0; b < 4; b++) {
        const bx = padL + b * (segW + segGap);
        g.fillStyle = C_PROG_TRACK;
        rr(g, bx, progTop, segW, progBarH, 2.5);
        g.fill();
        const segFill = clamp(prog * 4 - b, 0, 1);
        if (segFill > 0) {
          g.fillStyle = C_SIGNAL;
          rr(g, bx, progTop, Math.max(2.5, segW * segFill), progBarH, 2.5);
          g.fill();
        }
      }

      // Large centered vector oscilloscope (2.2px signal-orange stroke)
      const scopeX = padL;
      const scopeY = headerH + 10;
      const scopeW = contentW;
      const scopeH = Math.max(60, progTop - 20 - scopeY);
      const midScopeY = scopeY + scopeH / 2;

      // Minimal quarter-bar guides
      g.fillStyle = C_RAIL;
      for (let b = 1; b < 4; b++) {
        const qx = Math.round(scopeX + (scopeW * b) / 4);
        g.fillRect(qx, scopeY + 2, 1, scopeH - 4);
      }

      // Subtle corner ticks
      g.fillStyle = 'rgba(255,255,255,0.22)';
      const tk = 6;
      g.fillRect(scopeX, scopeY, tk, 1);
      g.fillRect(scopeX, scopeY, 1, tk);
      g.fillRect(scopeX + scopeW - tk, scopeY, tk, 1);
      g.fillRect(scopeX + scopeW - 1, scopeY, 1, tk);
      g.fillRect(scopeX, scopeY + scopeH - 1, tk, 1);
      g.fillRect(scopeX, scopeY + scopeH - tk, 1, tk);
      g.fillRect(scopeX + scopeW - tk, scopeY + scopeH - 1, tk, 1);
      g.fillRect(scopeX + scopeW - 1, scopeY + scopeH - tk, 1, tk);

      const wf = tel.waveform;
      if (wf && wf.length > 1) {
        const cols = Math.max(24, Math.min(256, Math.floor(scopeW / 2)));
        const trigger = findZeroCrossing(wf);
        const avail = wf.length - trigger;
        const ampScale = scopeH * 0.44;
        if (avail > 4) {
          g.strokeStyle = C_SIGNAL;
          g.lineWidth = 2.2;
          g.lineCap = 'round';
          g.lineJoin = 'round';
          g.beginPath();
          for (let c = 0; c < cols; c++) {
            const idx = trigger + Math.floor((c / (cols - 1)) * (avail - 1));
            const raw = wf[idx];
            const sample = Number.isFinite(raw) ? clamp(raw, -1, 1) : 0;
            const px = scopeX + (c / (cols - 1)) * scopeW;
            const py = clamp(midScopeY - sample * ampScale, scopeY + 2, scopeY + scopeH - 2);
            if (c === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
          }
          g.stroke();
        }
      } else {
        g.fillStyle = C_SCOPE_AXIS;
        g.fillRect(scopeX + 2, Math.round(midScopeY), scopeW - 4, 1);
      }

      // Large bold centered geometric count-in numeral
      if (countIn > 0) {
        const beat = clamp(countIn, 1, 4);
        const numSize = clamp(Math.round(scopeH * 0.52), 32, 56);
        if (rt.countInSize !== numSize) {
          rt.countInSize = numSize;
          rt.countInFont = `700 ${numSize}px ${FONT_MONO}`;
        }
        g.font = rt.countInFont;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = C_TEXT_WHITE;
        g.fillText(String(beat), scopeX + scopeW / 2, midScopeY + numSize * 0.04);
      }
    }

    // =================================================================
    // RIGHT ~28%: Clean minimal TE vector telemetry sidebar
    // (padX = 10 desktop / 7 compact; strict clip inside [sx, sx + sw])
    // =================================================================
    function renderTelemetrySidebar(
      sideX: number,
      W: number,
      H: number,
      tel: TelemetrySnapshot,
      currentBpm: number,
      currentQuantize: number,
      currentCrush: number
    ): void {
      const g = rt.ctx;
      const compact = sideX < 470 || H < 220;
      const padX = compact ? 7 : 10;
      const sx = sideX + padX;
      // CRITICAL MOBILE BOUNDARY RULE: everything strictly inside [sx, sx + sw].
      const sw = Math.max(40, W - sx - padX);
      if (sw < 8) return;

      const rms = Number.isFinite(tel.rms) ? clamp(tel.rms, 0, 1) : 0;

      g.save();
      g.beginPath();
      g.rect(sx, 0, sw, H);
      g.clip();

      // Section budget: scope ~34%, rvq ~42%, foot ~24%
      const padTop = 8;
      const availH = Math.max(64, H - padTop - 5);
      const scopeH = Math.max(34, Math.round(availH * 0.34));
      const rvqH = Math.max(40, Math.round(availH * 0.42));

      // ----------------------------------------------------------------
      // 1) Scope (~34%): 10.5px header, 6px RMS dot, 2px vector trace
      // ----------------------------------------------------------------
      const scopeHeaderY = padTop;
      g.font = F_SCOPE_HDR;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillStyle = C_TEXT_MUTED;
      g.fillText('scope', sx, scopeHeaderY + 5);

      // 6px RMS activity dot (globalAlpha: no per-frame string churn)
      g.globalAlpha = 0.35 + 0.65 * rms;
      g.fillStyle = C_SIGNAL;
      g.beginPath();
      g.arc(sx + sw - 4, scopeHeaderY + 5, 3 + rms * 1.5, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;

      const scopeY = scopeHeaderY + 15;
      const scopeH2 = scopeH - 15;
      const midScopeY = scopeY + scopeH2 / 2;

      // Quiet center axis
      g.fillStyle = C_SCOPE_AXIS;
      g.fillRect(sx, Math.round(midScopeY), sw, 1);

      const wf = tel.waveform;
      if (wf && wf.length > 1) {
        const cols = Math.max(24, Math.min(192, Math.floor(sw / 2)));
        const trigger = findZeroCrossing(wf);
        const avail = wf.length - trigger;
        const ampScale = scopeH2 * 0.42;
        if (avail > 4) {
          const loudThresh = 0.55;
          const xStep = sw / (cols - 1);

          // Pass 1: base white trace (no per-frame arrays)
          g.lineCap = 'round';
          g.lineJoin = 'round';
          g.lineWidth = 2;
          g.strokeStyle = C_TEXT_WHITE;
          g.beginPath();
          let anyLoud = false;
          for (let c = 0; c < cols; c++) {
            const idx = trigger + Math.floor((c / (cols - 1)) * (avail - 1));
            const raw = wf[idx];
            const sample = Number.isFinite(raw) ? clamp(raw, -1, 1) : 0;
            if (Math.abs(sample) > loudThresh) anyLoud = true;
            const px = sx + c * xStep;
            const py = clamp(midScopeY - sample * ampScale, scopeY + 1.5, scopeY + scopeH2 - 1.5);
            if (c === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
          }
          g.stroke();

          // Pass 2: signal-orange accents on loud runs (recomputed inline)
          if (anyLoud) {
            g.strokeStyle = C_SIGNAL;
            let inRun = false;
            for (let c = 0; c < cols; c++) {
              const idx = trigger + Math.floor((c / (cols - 1)) * (avail - 1));
              const raw = wf[idx];
              const sample = Number.isFinite(raw) ? clamp(raw, -1, 1) : 0;
              const loud = Math.abs(sample) > loudThresh;
              const px = sx + c * xStep;
              const py = clamp(midScopeY - sample * ampScale, scopeY + 1.5, scopeY + scopeH2 - 1.5);
              if (loud) {
                if (!inRun) {
                  g.beginPath();
                  g.moveTo(px, py);
                  inRun = true;
                } else {
                  g.lineTo(px, py);
                }
              } else if (inRun) {
                g.stroke();
                inRun = false;
              }
            }
            if (inRun) g.stroke();
          }
        }
      }

      // ----------------------------------------------------------------
      // 2) RVQ meter (~42%): thicker bars, 2px peak caps, 10px indices
      // ----------------------------------------------------------------
      const rvqTop = padTop + scopeH + 10;
      const activeLayers = clamp(Math.round(tel.rvqActiveLayers ?? 8), 0, 8);

      g.font = F_RVQ_HDR;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillStyle = C_TEXT_MUTED;
      g.fillText('rvq', sx, rvqTop + 5);
      if (rt.rvqLayers !== activeLayers) {
        rt.rvqLayers = activeLayers;
        rt.rvqCountText = `${activeLayers}/8`;
      }
      g.font = F_RVQ_COUNT;
      g.textAlign = 'right';
      g.fillStyle = C_TEXT_WHITE;
      g.fillText(rt.rvqCountText, sx + sw, rvqTop + 5);

      const barsTop = rvqTop + 14;
      const idxH = 12;
      const meterH = Math.max(16, rvqH - 14 - idxH);
      const gap = sw >= 120 ? 4 : 3;
      const barW = Math.max(3, (sw - gap * 7) / 8);

      for (let i = 0; i < 8; i++) {
        const bx = sx + i * (barW + gap);
        const layer = i + 1;
        const crushed = layer > activeLayers;

        g.fillStyle = crushed ? C_RVQ_CRUSHED : C_RVQ_TRACK;
        rr(g, bx, barsTop, barW, meterH, 2);
        g.fill();

        if (crushed) {
          // Quiet centered x
          const cx = bx + barW / 2;
          const cy = barsTop + meterH / 2;
          const s = Math.min(3.5, barW / 2 - 0.5);
          g.strokeStyle = C_CRUSH_IDX;
          g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(cx - s, cy - s);
          g.lineTo(cx + s, cy + s);
          g.moveTo(cx + s, cy - s);
          g.lineTo(cx - s, cy + s);
          g.stroke();
        } else {
          const lvl = clamp(rt.smoothedRvq[i], 0, 1);
          if (lvl > 0.012) {
            const fillH = Math.max(2, lvl * (meterH - 2));
            const band = i < 2 ? TE_STEM.bass : i < 4 ? TE_STEM.keys : i < 6 ? TE_STEM.vox : TE_STEM.perc;
            g.fillStyle = band;
            rr(g, bx, barsTop + meterH - 1 - fillH, barW, fillH, 2);
            g.fill();
          }
          const peak = clamp(rt.rvqPeaks[i], 0, 1);
          if (peak > 0.02) {
            const py = barsTop + meterH - 1 - Math.max(2, peak * (meterH - 2)) - 2;
            g.fillStyle = C_TEXT_WHITE;
            g.fillRect(bx, py, barW, 2);
          }
        }

        g.font = F_LAYER_IDX;
        g.textAlign = 'center';
        g.textBaseline = 'top';
        g.fillStyle = crushed ? C_CRUSH_IDX : C_TEXT_MUTED;
        g.fillText(String(layer), bx + barW / 2, barsTop + meterH + 4);
      }

      // ----------------------------------------------------------------
      // 3) Foot (~24%): 11px tabular params + 10.5px quiet hex tape,
      //    vertically balanced inside its region on tall (340–460px) panels;
      //    >= 6px clear gap between the numeric row and the hex stream
      // ----------------------------------------------------------------
      const footTop = padTop + scopeH + rvqH + 12;
      const footRegionH = Math.max(30, H - 4 - footTop);
      const footOff = Math.max(0, Math.round((footRegionH - 36) / 2));
      const footBase = footTop + footOff;
      const safeBpm = Math.round(Number.isFinite(currentBpm) ? currentBpm : 120);
      const safeQ = Math.round(clamp(Number.isFinite(currentQuantize) ? currentQuantize : 0, 0, 100));
      const safeC = Math.round(clamp(Number.isFinite(currentCrush) ? currentCrush : 0, 0, 100));
      const fk = safeBpm * 10000 + safeQ * 100 + safeC;
      if (rt.footKey !== fk) {
        rt.footKey = fk;
        rt.footVals = [String(safeBpm), String(safeQ), String(safeC)];
      }

      const colW = sw / 3;
      g.font = F_FOOT_LBL;
      g.textAlign = 'left';
      g.textBaseline = 'top';
      g.fillStyle = C_TEXT_MUTED;
      g.fillText('bpm', sx, footBase);
      g.fillText('qnt', sx + colW, footBase);
      g.fillText('crsh', sx + colW * 2, footBase);
      g.font = F_FOOT_VAL;
      g.fillStyle = C_TEXT_WHITE;
      g.fillText(rt.footVals[0], sx, footBase + 12);
      g.fillText(rt.footVals[1], sx + colW, footBase + 12);
      g.fillText(rt.footVals[2], sx + colW * 2, footBase + 12);

      // Quiet single-row scrolling hex token strip (strictly clipped);
      // values ink ends ~footBase+20, tape ink starts ~footBase+27 -> >= 6px clear.
      const tapeY = footBase + 31;
      const items = rt.hexStream;
      g.font = F_TAPE;
      g.textAlign = 'left';
      g.textBaseline = 'middle';

      if (items.length === 0) {
        g.fillStyle = C_CRUSH_IDX;
        g.fillText('standby', sx, tapeY, sw);
      } else {
        let maxTokLen = 2;
        for (let i = 0; i < items.length; i++) {
          if (items[i].text.length > maxTokLen) maxTokLen = items[i].text.length;
        }
        const tokenSlotW = Math.max(16, Math.min(26, maxTokLen >= 4 ? 26 : maxTokLen === 3 ? 22 : 18));
        const tapeLen = items.length * tokenSlotW;
        const offset = rt.hexScrollPx % tapeLen;
        const visibleCols = Math.ceil(sw / tokenSlotW) + 2;
        const baseIdx = Math.floor(offset / tokenSlotW);
        const subPx = offset % tokenSlotW;

        for (let c = -1; c < visibleCols; c++) {
          const idx = ((baseIdx + c) % items.length + items.length) % items.length;
          const tok = items[idx];
          const tx = sx + c * tokenSlotW - subPx;
          // Skip tokens that would slice mid-character at either clip edge.
          if (tx < sx - 1 || tx + tokenSlotW - 4 > sx + sw) continue;
          const relX = clamp((tx - sx) / Math.max(1, sw), 0, 1);
          if (relX > 0.62) {
            // Incoming token: white when active, signal orange with RMS
            g.fillStyle = rms > 0.25 ? C_SIGNAL : C_TEXT_WHITE;
          } else {
            g.fillStyle = C_HEX_BASE;
          }
          g.fillText(tok.text, tx, tapeY, tokenSlotW - 4);
        }
      }

      g.restore();
    }

    let rafId = 0;
    let alive = true;

    const tick = (nowMs: number) => {
      if (!alive || !canvas) return;
      const g = rt.ctx;

      const dtSec = clamp((nowMs - rt.lastFrameMs) / 1000, 0.001, 0.1);
      rt.lastFrameMs = nowMs;

      if (rt.bufW > 0 && rt.bufH > 0) {
        const w = rt.bufW;
        const h = rt.bufH;
        const splitX = Math.round(w * 0.72);

        // Pure black OLED clear
        g.fillStyle = '#000000';
        g.fillRect(0, 0, w, h);

        const tel = telemetry;
        const effStart = clamp(Math.round(loopStartStep ?? tel.loopStartStep ?? 0), 0, 60);
        const effEnd = clamp(Math.round(loopEndStep ?? tel.loopEndStep ?? 64), effStart + 4, 64);
        const smoothStep = updatePlayheadAndMeters(dtSec, tel, bpm, effStart, effEnd);

        // Single 1px hairline separating sequencer and telemetry
        g.fillStyle = C_RAIL;
        g.fillRect(splitX - 0.5, 0, 1, h);

        if (tel.isRecording) {
          renderRecordingView(splitX, h, nowMs, tel, activePresetCode);
        } else {
          renderSequencerView(
            w,
            splitX,
            h,
            smoothStep,
            tel,
            notes,
            stemsMuted,
            activePresetCode,
            effStart,
            effEnd,
            selectedStem,
            engineMode
          );
        }

        renderTelemetrySidebar(splitX, w, h, tel, bpm, quantize, rvqCrush);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      motionQuery.removeEventListener('change', onMotionChange);
      if (runtimeRef === rt) runtimeRef = null;
    };
  });

  const ariaSummary = $derived(
    telemetry.isRecording
      ? `KT-01 OLED Display: Recording active, preset ${activePresetCode || 'KT-01'}, ${Math.round(bpm)} BPM, engine ${engineMode}`
      : `KT-01 OLED Display: ${telemetry.isPlaying ? 'Playing' : 'Idle'}, preset ${activePresetCode || 'KT-01'}, ${Math.round(bpm)} BPM, quantize ${Math.round(quantize)}%, engine ${engineMode}`
  );
</script>

<!-- Flush matte-black AMOLED glass window -->
<div class={`kt-oled-window ${className}`}>
  <div bind:this={viewportEl} class="kt-oled-stage" role="img" aria-label={ariaSummary}>
    <canvas
      bind:this={canvasEl}
      class="kt-oled-canvas"
      style:cursor={canvasCursor}
      aria-hidden="true"
      onpointermove={handleCanvasPointerMove}
      onpointerleave={handleCanvasPointerLeave}
      onpointerdown={handleCanvasPointerDown}
      oncontextmenu={handleCanvasContextMenu}
    ></canvas>
  </div>
</div>

<style>
  .kt-oled-window {
    position: relative;
    display: flex;
    flex: 1 1 0%;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    background: #000000;
    border: 1px solid rgb(24 24 26 / 0.25);
    border-radius: 8px;
    /* Subtle milled aluminum outer lip */
    box-shadow:
      inset 0 1px 3px rgb(0 0 0 / 0.8),
      0 1px 0 rgb(255 255 255 / 0.8);
  }

  .kt-oled-stage {
    position: relative;
    flex: 1 1 auto;
    width: 100%;
    min-height: 0;
    overflow: hidden;
    border-radius: 7px;
  }

  .kt-oled-canvas {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 7px;
  }
</style>
