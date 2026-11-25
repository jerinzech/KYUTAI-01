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
    bass: 'BASS',
    keys: 'KEYS',
    vox: 'VOX',
    perc: 'PERC'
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

  interface SequencerLayout {
    splitX: number;
    compact: boolean;
    padL: number;
    padR: number;
    topRowH: number;
    barRowH: number;
    headerH: number;
    gutterW: number;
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
    const splitX = Math.round(w * 0.71);
    const compact = splitX < 470 || h < 205;
    const padL = compact ? 8 : 11;
    const padR = 10;
    const topRowH = compact ? 18 : 21;
    const barRowH = compact ? 16 : 19;
    const headerH = topRowH + barRowH;
    const gutterW = compact ? 50 : 62;
    const gridX = padL + gutterW;
    const gridW = Math.max(64, splitX - padR - gridX);
    const gridY = headerH + 5;
    const gridH = Math.max(84, h - gridY - 9);
    const laneGap = compact ? 3 : 4;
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
      nh = clamp(Math.floor(rowH) - 2, 6, 14);
      ny = Math.round(laneTop + lanePad + row * rowH + (rowH - nh) * 0.5);
    } else if (note.stem === 'vox') {
      const row = getVoxRow(note);
      const rowH = usableH / 4;
      nh = clamp(Math.floor(rowH) - 1, 7, 15);
      ny = Math.round(laneTop + lanePad + row * rowH + (rowH - nh) * 0.5);
    } else {
      nh = note.stem === 'bass'
        ? clamp(Math.floor(usableH * 0.30), 10, 16)
        : clamp(Math.floor(usableH * 0.24), 8, 13);
      const { min, max } = stemMinMax[note.stem];
      const normPitch = clamp((note.midi - min) / Math.max(1, max - min), 0, 1);
      ny = Math.round(laneTop + lanePad + (1 - normPitch) * Math.max(0, usableH - nh));
    }

    return { stemIdx, laneTop, nx, nw, ny, nh, dur };
  }

  const FONT_STACK = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, monospace";

  // Standard 4x4 Bayer ordered dithering thresholds scaled across 0..255.
  // Max threshold is 247 so full-white (255) pixels stay solid #E4F1E8.
  const BAYER_THRESH = new Uint8Array([
      8, 135,  40, 167,
    199,  72, 231, 104,
     56, 183,  24, 151,
    247, 120, 215,  88
  ]);

  const IS_LITTLE_ENDIAN = (() => {
    const buf = new ArrayBuffer(4);
    new Uint32Array(buf)[0] = 0x0a0b0c0d;
    return new Uint8Array(buf)[0] === 0x0d;
  })();

  function packRgba(r: number, g: number, b: number, a = 255): number {
    return IS_LITTLE_ENDIAN
      ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0
      : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
  }

  // Exact hardware OLED palette from src/app.css
  const COLOR_ON = packRgba(228, 241, 232, 255); // #E4F1E8 Phosphor Mint/White
  const COLOR_OFF = packRgba(11, 12, 11, 255);   // #0B0C0B Pitch Black

  function clamp(v: number, min: number, max: number): number {
    return v < min ? min : v > max ? max : v;
  }

  function wrapStep(step: number): number {
    const m = step % 64;
    return m < 0 ? m + 64 : m;
  }

  function drawDottedHLine(
    ctx: CanvasRenderingContext2D,
    x0: number,
    x1: number,
    y: number,
    pitch = 3,
    alpha = 0.35
  ): void {
    const iy = Math.round(y);
    const start = Math.round(x0);
    const end = Math.round(x1);
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    for (let x = start; x <= end; x += pitch) {
      ctx.fillRect(x, iy, 1, 1);
    }
  }

  function drawDottedVLine(
    ctx: CanvasRenderingContext2D,
    x: number,
    y0: number,
    y1: number,
    pitch = 3,
    alpha = 0.45
  ): void {
    const ix = Math.round(x);
    const start = Math.round(y0);
    const end = Math.round(y1);
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    for (let y = start; y <= end; y += pitch) {
      ctx.fillRect(ix, y, 1, 1);
    }
  }

  function drawHardwareBadge(
    gfxCtx: CanvasRenderingContext2D,
    textCtx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    inverted: boolean,
    fontSize: number,
    withDot = false
  ): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const rw = Math.round(w);
    const rh = Math.round(h);

    if (inverted) {
      gfxCtx.fillStyle = '#ffffff';
      gfxCtx.fillRect(rx, ry, rw, rh);
      textCtx.fillStyle = '#000000';
    } else {
      gfxCtx.strokeStyle = 'rgba(255,255,255,0.85)';
      gfxCtx.lineWidth = 1;
      gfxCtx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
      textCtx.fillStyle = '#ffffff';
    }

    if (withDot) {
      const dotX = rx + 5;
      const dotY = Math.round(ry + rh / 2) - 2;
      if (inverted) {
        gfxCtx.fillStyle = '#000000';
        gfxCtx.fillRect(dotX, dotY, 4, 4);
      } else {
        gfxCtx.strokeStyle = '#ffffff';
        gfxCtx.lineWidth = 1;
        gfxCtx.strokeRect(dotX + 0.5, dotY + 0.5, 3, 3);
      }
      textCtx.font = `700 ${fontSize}px ${FONT_STACK}`;
      textCtx.textAlign = 'center';
      textCtx.textBaseline = 'middle';
      textCtx.fillText(label, rx + 6 + (rw - 6) / 2, ry + rh / 2 + 0.5, rw - 11);
      return;
    }

    textCtx.font = `700 ${fontSize}px ${FONT_STACK}`;
    textCtx.textAlign = 'center';
    textCtx.textBaseline = 'middle';
    textCtx.fillText(label, rx + rw / 2, ry + rh / 2 + 0.5, rw - 4);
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
    gfxCanvas: HTMLCanvasElement;
    gfxCtx: CanvasRenderingContext2D;
    textCanvas: HTMLCanvasElement;
    textCtx: CanvasRenderingContext2D;
    outCanvas: HTMLCanvasElement;
    outCtx: CanvasRenderingContext2D;
    outImageData: ImageData;
    out32: Uint32Array;
    // Playhead interpolation state
    lastIntStep: number;
    subStepPhase: number;
    elapsedPlaySteps: number;
    wasPlaying: boolean;
    // Oscilloscope phosphor afterglow
    prevScopeY: Float32Array;
    prevScopeLen: number;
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
  }

  let runtimeRef: RenderRuntime | null = null;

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

    // Clickable left stem gutter pills
    if (bx >= layout.padL - 2 && bx < layout.gridX - 2 && by >= layout.gridY && by <= layout.gridY + layout.gridH) {
      const stemIdx = findStemAtY(by, layout);
      if (stemIdx >= 0) {
        const stem = STEMS[stemIdx];
        const laneTop = getLaneTop(stemIdx, layout);
        return {
          area: 'gutter',
          step: 0,
          stem,
          previewLabel: `SELECT ${STEM_LABELS[stem]} TRACK`,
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
          ? `SHIFT+DRAG LOOP · S${String(Math.floor(step / 4) * 4 + 1).padStart(2, '0')}`
          : `SEEK STEP ${String(step + 1).padStart(2, '0')} · SHIFT=LOOP`,
        shortTag: `S${step + 1}`,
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
    const stemMinMax = computeStemMinMax(notes);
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
          ? `PITCH ${tag} · DRAG UP/DN`
          : edgeHover
            ? `${tag} · ${durDisp}STP · DRAG EDGE`
            : `${STEM_LABELS[stem]} ${tag} · CLICK DEL · DRAG MOVE`;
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
      cellH = clamp(Math.floor(rowH) - 2, 6, 14);
      cellY = Math.round(laneTop + lanePad + row * rowH + (rowH - cellH) * 0.5);
      shortTag = voice.short;
      previewLabel = `+${voice.label} · S${String(step + 1).padStart(2, '0')} · CLICK/DRAG`;
    } else if (stem === 'vox') {
      const row = clamp(Math.floor(((by - (laneTop + lanePad)) / usableH) * 4), 0, 3);
      const rowH = usableH / 4;
      padIndex = row;
      midi = VOX_PAD_MIDIS[row];
      cellH = clamp(Math.floor(rowH) - 1, 7, 15);
      cellY = Math.round(laneTop + lanePad + row * rowH + (rowH - cellH) * 0.5);
      shortTag = `P${row + 1}`;
      previewLabel = `+VOX P${row + 1} · S${String(step + 1).padStart(2, '0')} · CLICK/DRAG`;
    } else {
      cellH = stem === 'bass'
        ? clamp(Math.floor(usableH * 0.30), 10, 16)
        : clamp(Math.floor(usableH * 0.24), 8, 13);
      const { min, max } = stemMinMax[stem];
      const normY = clamp((by - (laneTop + lanePad)) / Math.max(1, usableH - cellH), 0, 1);
      const rawMidi = min + (1 - normY) * (max - min);
      midi = snapMidiToPresetScale(rawMidi, activePresetCode, min, max);
      const normSnapped = clamp((midi - min) / Math.max(1, max - min), 0, 1);
      cellY = Math.round(laneTop + lanePad + (1 - normSnapped) * Math.max(0, usableH - cellH));
      shortTag = formatMidiName(midi);
      previewLabel = `+${STEM_LABELS[stem]} ${shortTag} · S${String(step + 1).padStart(2, '0')} · CLICK/DRAG`;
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
        canvasCursor = 'pointer';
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
        rt.activeHint = `LOOP S${start + 1}–S${end}`;
        onSetLoopRange?.(start, end);
      } else {
        rt.drag = { kind: 'seek', lastStep: hit.step };
        rt.activeHint = `SEEK STEP ${String(hit.step + 1).padStart(2, '0')}`;
        onSeekStep?.(hit.step);
      }
    } else if (hit.note) {
      const stemMinMax = computeStemMinMax(notes);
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
          rt.activeHint = `SEEK STEP ${String(curStep + 1).padStart(2, '0')}`;
          onSeekStep?.(curStep);
        }
      } else if (d.kind === 'loop') {
        const curSlot = clamp(Math.floor(curStep / 4), 0, 15);
        const start = Math.min(d.anchorSlot, curSlot) * 4;
        const end = (Math.max(d.anchorSlot, curSlot) + 1) * 4;
        if (start !== d.lastStart || end !== d.lastEnd) {
          d.lastStart = start;
          d.lastEnd = end;
          rt.activeHint = `LOOP S${start + 1}–S${end}`;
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
          rt.activeHint = `MOVE ${getBlockLabel(d.note)} -> S${String(nextStep + 1).padStart(2, '0')}`;
          onUpdateNote?.(d.note.id, { step: nextStep });
        }
      } else if (d.kind === 'resize') {
        const maxDur = Math.max(1, Math.min(8, 64 - Math.round(d.note.step)));
        const nextDur = clamp(Math.round((mc.bx - d.noteX) / layout.stepW), 1, maxDur);
        if (nextDur !== d.lastDur) {
          d.lastDur = nextDur;
          rt.activeHint = `RESIZE ${getBlockLabel(d.note)} -> ${nextDur} STP`;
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
          rt.activeHint = `PITCH ${noteName} (${nextMidi})`;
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
        rt.activeHint = `PAINT ${STEM_LABELS[d.stem]} · S${String(curStep + 1).padStart(2, '0')}`;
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

    const displayCtx = canvas.getContext('2d');
    if (!displayCtx) return;

    const gfxCanvas = document.createElement('canvas');
    const textCanvas = document.createElement('canvas');
    const outCanvas = document.createElement('canvas');

    const gfxCtx = gfxCanvas.getContext('2d', { willReadFrequently: true });
    const textCtx = textCanvas.getContext('2d', { willReadFrequently: true });
    const outCtx = outCanvas.getContext('2d');
    if (!gfxCtx || !textCtx || !outCtx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    const rt: RenderRuntime = {
      bufW: 0,
      bufH: 0,
      gfxCanvas,
      gfxCtx,
      textCanvas,
      textCtx,
      outCanvas,
      outCtx,
      outImageData: outCtx.createImageData(1, 1),
      out32: new Uint32Array(1),
      lastIntStep: 0,
      subStepPhase: 0,
      elapsedPlaySteps: 0,
      wasPlaying: false,
      prevScopeY: new Float32Array(512),
      prevScopeLen: 0,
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
      activeHint: null
    };
    runtimeRef = rt;

    const onMotionChange = (e: MediaQueryListEvent) => {
      rt.reducedMotion = e.matches;
    };
    motionQuery.addEventListener('change', onMotionChange);

    function resizeBuffers(cssW: number, cssH: number): void {
      if (!canvas || !displayCtx) return;
      const w = Math.max(300, Math.round(cssW));
      const h = Math.max(160, Math.round(cssH));
      const dpr = Math.min(window.devicePixelRatio || 1, 3);

      const targetDisplayW = Math.round(w * dpr);
      const targetDisplayH = Math.round(h * dpr);
      if (canvas.width !== targetDisplayW || canvas.height !== targetDisplayH) {
        canvas.width = targetDisplayW;
        canvas.height = targetDisplayH;
      }

      if (rt.bufW === w && rt.bufH === h) return;

      rt.bufW = w;
      rt.bufH = h;
      rt.gfxCanvas.width = w;
      rt.gfxCanvas.height = h;
      rt.textCanvas.width = w;
      rt.textCanvas.height = h;
      rt.outCanvas.width = w;
      rt.outCanvas.height = h;
      rt.outImageData = rt.outCtx.createImageData(w, h);
      rt.out32 = new Uint32Array(rt.outImageData.data.buffer);
      rt.prevScopeLen = 0;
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

    function updatePlayheadAndMeters(dtSec: number, tel: TelemetrySnapshot, currentBpm: number): number {
      const safeBpm = clamp(Number.isFinite(currentBpm) ? currentBpm : 120, 30, 300);
      const stepDurSec = 60 / safeBpm / 4;
      const rawStep = Number.isFinite(tel.activeStep) ? tel.activeStep : 0;

      let smoothStep = wrapStep(rawStep);
      if (tel.isPlaying) {
        if (!rt.wasPlaying) {
          rt.lastIntStep = Math.floor(rawStep);
          rt.subStepPhase = 0;
          rt.elapsedPlaySteps = 0;
        }
        const hasFractional = Math.abs(rawStep - Math.round(rawStep)) > 0.001;
        if (hasFractional) {
          smoothStep = wrapStep(rawStep);
          rt.elapsedPlaySteps += dtSec / stepDurSec;
        } else {
          const intStep = Math.floor(rawStep);
          if (intStep !== rt.lastIntStep) {
            rt.lastIntStep = intStep;
            rt.subStepPhase = 0;
          } else {
            rt.subStepPhase = Math.min(0.95, rt.subStepPhase + dtSec / stepDurSec);
          }
          smoothStep = wrapStep(intStep + rt.subStepPhase);
          rt.elapsedPlaySteps += dtSec / stepDurSec;
        }
      } else {
        rt.lastIntStep = Math.floor(rawStep);
        rt.subStepPhase = 0;
        rt.elapsedPlaySteps = 0;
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

    function drawCrispRectOutline(
      ctx: CanvasRenderingContext2D,
      x: number,
      y: number,
      w: number,
      h: number,
      style: string
    ): void {
      if (w <= 0 || h <= 0) return;
      ctx.fillStyle = style;
      ctx.fillRect(x, y, w, 1);
      if (h > 1) ctx.fillRect(x, y + h - 1, w, 1);
      if (h > 2) {
        ctx.fillRect(x, y + 1, 1, h - 2);
        if (w > 1) ctx.fillRect(x + w - 1, y + 1, 1, h - 2);
      }
    }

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
      activeStem: StemId | null
    ): void {
      const g = rt.gfxCtx;
      const t = rt.textCtx;
      const layout = computeSequencerLayout(W, H);
      const {
        compact,
        padL,
        padR,
        topRowH,
        barRowH,
        headerH,
        gutterW,
        gridX,
        gridW,
        gridY,
        gridH,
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

      // ------------------------------------------------------------------
      // 1) Top Header Row: Transport State + Preset Code + Live Block Inspector
      // ------------------------------------------------------------------
      const iconX = padL;
      const iconY = Math.round(topRowH / 2) + 1;
      if (tel.isPlaying) {
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.moveTo(iconX, iconY - 4);
        g.lineTo(iconX + 7, iconY);
        g.lineTo(iconX, iconY + 4);
        g.closePath();
        g.fill();
      } else {
        drawCrispRectOutline(g, iconX, iconY - 3, 7, 7, 'rgba(255,255,255,0.85)');
      }

      const codeText = (presetCode || 'KT-01').toUpperCase();
      // Header row budget: the preset code (left-anchored) and the step readout /
      // hint (right-anchored) share the row between iconX+12 and splitX-padR.
      // At narrow widths the two Math.max floors (80 / 140) could make their
      // squeeze boxes overlap, so scale both limits down proportionally when
      // they exceed the row. Desktop values are untouched (fit = 1 there means
      // the limits stay at their previous desktop figures and only bind as before).
      const codeX = iconX + 12;
      const rightX = splitX - padR;
      const headerAvail = Math.max(24, rightX - codeX - 12);
      const wantCodeW = Math.max(80, rightX - codeX - 210);
      const wantRightW = Math.max(140, splitX * 0.52);
      const headerFit = Math.min(1, headerAvail / (wantCodeW + wantRightW));
      const codeMaxW = Math.max(12, wantCodeW * headerFit);
      const rightMaxW = Math.max(12, wantRightW * headerFit);
      t.font = `700 ${compact ? 10 : 11}px ${FONT_STACK}`;
      t.textAlign = 'left';
      t.textBaseline = 'middle';
      t.fillStyle = '#ffffff';
      t.fillText(codeText, codeX, iconY + 0.5, codeMaxW);

      const curStepDisp = String(Math.floor(smoothStep) + 1).padStart(2, '0');
      const rightHeaderTxt =
        rt.activeHint ??
        rt.hover?.previewLabel ??
        `STEP ${curStepDisp}/64 · ${allNotes.length} BLOCKS`;
      t.font = `600 ${compact ? 9 : 9.5}px ${FONT_STACK}`;
      t.fillStyle = '#ffffff';
      t.textAlign = 'right';
      t.fillText(rightHeaderTxt, rightX, iconY + 0.5, rightMaxW);

      // ------------------------------------------------------------------
      // 2) Interactive Bar & Beat Ruler (BAR 1..4 + Active Loop Region)
      // ------------------------------------------------------------------
      const activeBarIdx = clamp(
        tel.isPlaying || tel.activeStep > 0 ? Math.floor(smoothStep / 16) : (tel.activeBar || 1) - 1,
        0,
        3
      );
      const barRowY = topRowH + 1;
      const rulerH = barRowH - 1;

      t.font = `700 8.5px ${FONT_STACK}`;
      t.textAlign = 'left';
      t.textBaseline = 'middle';
      t.fillStyle = '#ffffff';
      t.fillText('TIMELINE', padL, barRowY + rulerH / 2 + 0.5, gutterW - 6);

      // Ruler container box
      drawCrispRectOutline(g, Math.round(gridX), barRowY, Math.round(gridW), rulerH, 'rgba(255,255,255,0.34)');

      const hasCustomLoop = effLoopStart > 0 || effLoopEnd < 64;
      const lx0 = Math.round(gridX + effLoopStart * stepW);
      const lx1 = Math.round(gridX + effLoopEnd * stepW);

      if (hasCustomLoop) {
        g.fillStyle = 'rgba(255,255,255,0.18)';
        g.fillRect(lx0, barRowY + 1, Math.max(2, lx1 - lx0), rulerH - 2);
      }

      for (let b = 0; b < 4; b++) {
        const bx = Math.round(gridX + b * barW);
        const bw = Math.round(gridX + (b + 1) * barW) - bx;
        const isCurBar = b === activeBarIdx && (tel.isPlaying || tel.activeStep > 0);
        const pillW = compact ? 22 : 34;
        const pillH = Math.min(13, rulerH - 4);
        const pillX = bx + 3;
        const pillY = Math.round(barRowY + (rulerH - pillH) / 2);

        if (b > 0) {
          g.fillStyle = 'rgba(255,255,255,0.48)';
          g.fillRect(bx, barRowY + 1, 1, rulerH - 2);
        }

        if (isCurBar) {
          g.fillStyle = '#ffffff';
          g.fillRect(pillX, pillY, pillW, pillH);
          t.fillStyle = '#000000';
        } else {
          drawCrispRectOutline(g, pillX, pillY, pillW, pillH, 'rgba(255,255,255,0.58)');
          t.fillStyle = '#ffffff';
        }
        t.font = `700 ${compact ? 8.5 : 9}px ${FONT_STACK}`;
        t.textAlign = 'center';
        t.textBaseline = 'middle';
        t.fillText(compact ? `B${b + 1}` : `BAR ${b + 1}`, pillX + pillW / 2, pillY + pillH / 2 + 0.5);

        // Beat ticks 2, 3, 4 within bar header
        if (bw >= 72) {
          for (let q = 1; q < 4; q++) {
            const qx = Math.round(bx + q * (barW / 4));
            g.fillStyle = 'rgba(255,255,255,0.38)';
            g.fillRect(qx, barRowY + rulerH - 5, 1, 4);
            if (!compact && bw >= 115) {
              t.font = `600 7.5px ${FONT_STACK}`;
              t.textAlign = 'left';
              t.textBaseline = 'middle';
              t.fillStyle = '#a0a0a0';
              t.fillText(`${b + 1}.${q + 1}`, qx + 3, barRowY + rulerH / 2 + 0.5);
            }
          }
        }
      }

      if (hasCustomLoop) {
        g.fillStyle = '#ffffff';
        g.fillRect(lx0, barRowY, Math.max(2, lx1 - lx0), 2);
        g.fillRect(lx0, barRowY + rulerH - 2, Math.max(2, lx1 - lx0), 2);
        g.fillRect(lx0, barRowY, 3, rulerH);
        g.fillRect(Math.max(lx0, lx1 - 3), barRowY, 3, rulerH);
      }

      // ------------------------------------------------------------------
      // 3) 4 Structured Stem Lane Tracks + Beat/Step Slot Matrix
      // ------------------------------------------------------------------
      const gx0 = Math.round(gridX);
      const gw0 = Math.round(gridW);

      for (let i = 0; i < 4; i++) {
        const stem = STEMS[i];
        const lTop = Math.round(getLaneTop(i, layout));
        const lH = Math.round(laneH);
        const isSelected = activeStem === stem;

        // Subtle alternating bar shading inside each lane well (Bars 2 & 4)
        for (let b = 0; b < 4; b++) {
          if (b % 2 === 1) {
            const bx0 = Math.round(gridX + b * barW);
            const bx1 = Math.round(gridX + (b + 1) * barW);
            g.fillStyle = 'rgba(255,255,255,0.032)';
            g.fillRect(bx0, lTop + 1, bx1 - bx0, lH - 2);
          }
        }

        // Subtle lane well frame (brighter top/bottom edge on selected stem)
        drawCrispRectOutline(
          g,
          gx0,
          lTop,
          gw0,
          lH,
          isSelected ? 'rgba(255,255,255,0.52)' : 'rgba(255,255,255,0.22)'
        );

        // 4 horizontal sub-track rails inside VOX (P1..P4) and PERC (H/C/S/K)
        if (stem === 'vox' || stem === 'perc') {
          const innerTop = lTop + 2;
          const innerH = lH - 4;
          for (let r = 1; r < 4; r++) {
            const ry = Math.round(innerTop + (innerH * r) / 4);
            drawDottedHLine(g, gx0 + 2, gx0 + gw0 - 2, ry, 5, 0.14);
          }
        }

        // Subtle 1-step tick notches along bottom rail of each lane for crisp step snapping
        g.fillStyle = 'rgba(255,255,255,0.22)';
        for (let s = 1; s < 64; s++) {
          if (s % 4 === 0) continue;
          const sx = Math.round(gridX + s * stepW);
          g.fillRect(sx, lTop + lH - 3, 1, 2);
        }

        // Beat & bar vertical guides inside lane
        for (let s = 4; s < 64; s += 4) {
          const sx = Math.round(gridX + s * stepW);
          if (s % 16 === 0) {
            drawDottedVLine(g, sx, lTop + 1, lTop + lH - 2, 2, 0.42);
          } else {
            drawDottedVLine(g, sx, lTop + 2, lTop + lH - 3, 4, 0.18);
          }
        }
      }

      // Compute pitch ranges per melodic stem using shared helper
      const stemMinMax = computeStemMinMax(allNotes);

      // Track active flash per stem for gutter LED indicator
      const stemFlash: Record<StemId, number> = { bass: 0, keys: 0, vox: 0, perc: 0 };

      // ------------------------------------------------------------------
      // 4) Clear, Framed, Interactable Note Blocks
      // ------------------------------------------------------------------
      const hoveredNoteId = rt.hover && !rt.drag ? rt.hover.note?.id ?? null : null;

      for (let i = 0; i < allNotes.length; i++) {
        const note = allNotes[i];
        const box = getNoteBox(note, layout, stemMinMax);
        if (box.stemIdx === -1) continue;

        const isMuted = Boolean(muted[note.stem]);
        const { laneTop, nx, nw, ny, nh, dur } = box;
        const vel = note.velocity > 1 ? clamp(note.velocity / 127, 0.12, 1) : clamp(note.velocity, 0.12, 1);
        const isGhostPerc = note.stem === 'perc' && vel < 0.25;
        const isHovered = hoveredNoteId === note.id;
        const isDragged = draggedNoteId === note.id;

        // Compute hit flash & phosphor persistence when playing and unmuted
        let hitFlash = 0;
        let trailGlow = 0;
        let isSustained = false;

        if (tel.isPlaying && !isMuted) {
          const stepsSinceOnset = (smoothStep - wrapStep(note.step) + 64) % 64;
          if (stepsSinceOnset <= rt.elapsedPlaySteps + 0.05) {
            isSustained = stepsSinceOnset < dur;
            if (stepsSinceOnset < 1.25) {
              hitFlash = 1 - stepsSinceOnset / 1.25;
            }
            if (stepsSinceOnset < 3.5) {
              trailGlow = 1 - stepsSinceOnset / 3.5;
            }
          }
        }

        if (hitFlash > stemFlash[note.stem] || isSustained) {
          stemFlash[note.stem] = Math.max(stemFlash[note.stem], isSustained ? 0.9 : hitFlash);
        }

        const rx = Math.round(nx);
        const ry = Math.round(ny);
        const rw = Math.round(nw);
        const rh = Math.round(nh);

        // Muted stem blocks: hollow crisp dimmed frame (still clearly clickable!)
        if (isMuted) {
          g.fillStyle = '#000000';
          g.fillRect(rx, ry, rw, rh);
          drawCrispRectOutline(g, rx, ry, rw, rh, isHovered ? '#ffffff' : 'rgba(255,255,255,0.34)');
          continue;
        }

        // Active hit phosphor bloom + decaying horizontal tail
        const glowAmt = Math.max(hitFlash, isSustained ? 0.65 : 0, trailGlow * 0.45);
        if (glowAmt > 0.05 && !isGhostPerc) {
          const cx = rx + rw * 0.5;
          const cy = ry + rh * 0.5;
          const rad = Math.max(rw * 0.65, 11) * (0.68 + glowAmt * 0.45);
          const grad = g.createRadialGradient(cx, cy, 1, cx, cy, rad);
          grad.addColorStop(0, `rgba(255,255,255,${0.56 * glowAmt})`);
          grad.addColorStop(0.55, `rgba(255,255,255,${0.22 * glowAmt})`);
          grad.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = grad;
          g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);

          if (trailGlow > 0.06) {
            const tailLen = Math.min(20, rw + 10) * trailGlow;
            const tailGrad = g.createLinearGradient(rx + rw, cy, rx + rw + tailLen, cy);
            tailGrad.addColorStop(0, `rgba(255,255,255,${0.48 * trailGlow})`);
            tailGrad.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = tailGrad;
            g.fillRect(rx + rw, ry, Math.min(gridX + gridW - (rx + rw), tailLen), rh);
          }
        }

        // 1px dark outer isolation cutout so stacked chord blocks stay razor-distinct
        g.fillStyle = '#000000';
        g.fillRect(rx - 1, ry - 1, rw + 2, rh + 2);
        t.clearRect(rx - 1, ry - 1, rw + 2, rh + 2);

        const isInverted = isSustained || hitFlash > 0.35 || isDragged;

        if (isGhostPerc && !isInverted && !isHovered) {
          // Soft 16th ghost percussion tile (delicate framed pad)
          const gy = ry + 1;
          const gh = Math.max(4, rh - 2);
          g.fillStyle = 'rgba(255,255,255,0.14)';
          g.fillRect(rx + 1, gy + 1, Math.max(1, rw - 2), Math.max(1, gh - 2));
          drawCrispRectOutline(g, rx, gy, rw, gh, 'rgba(255,255,255,0.55)');
          continue;
        }

        if (isInverted) {
          // Solid bright inverted phosphor block
          g.fillStyle = '#ffffff';
          g.fillRect(rx, ry, rw, rh);
          // Crisp dark inner onset notch on left edge
          if (rw >= 9 && rh >= 7) {
            g.fillStyle = '#000000';
            g.fillRect(rx + 1, ry + 1, 1, rh - 2);
          }
          if (hitFlash > 0.55) {
            g.fillStyle = '#ffffff';
            g.fillRect(rx, Math.max(Math.round(laneTop + 1), ry - 2), 1, rh + 4);
          }
        } else {
          // Framed hardware block: uniform Bayer stippled fill + solid 1px crisp outer border
          const fillAlpha = isHovered ? 0.62 : 0.28 + vel * 0.14;
          g.fillStyle = `rgba(255,255,255,${fillAlpha})`;
          g.fillRect(rx + 1, ry + 1, Math.max(1, rw - 2), Math.max(1, rh - 2));

          // Crisp 1px solid phosphor outer frame
          drawCrispRectOutline(g, rx, ry, rw, rh, '#ffffff');

          if (note.stem === 'perc' && rw >= 6 && rh >= 6) {
            // Chunky inner drum-pad trigger core for crisp non-ghost hits
            g.fillStyle = '#ffffff';
            g.fillRect(rx + 2, ry + 2, Math.max(2, rw - 4), Math.max(2, rh - 4));
          } else if (rw >= 7 && rh >= 6) {
            // Solid 2px left attack edge bar so every melodic/vox block onset reads immediately
            g.fillStyle = '#ffffff';
            g.fillRect(rx + 1, ry + 1, 1, rh - 2);
          }
        }

        // Visible right-edge resize handle grip inside block
        const showGrip = note.stem !== 'perc' && rw >= 11 && rh >= 7;
        if (showGrip) {
          const gripH = Math.max(3, rh - 4);
          const gripY = ry + Math.floor((rh - gripH) / 2);
          if (isInverted) {
            g.fillStyle = '#000000';
            g.fillRect(rx + rw - 3, gripY, 1, gripH);
          } else {
            g.fillStyle = '#000000';
            g.fillRect(rx + rw - 4, ry + 1, 1, rh - 2);
            g.fillStyle = '#ffffff';
            g.fillRect(rx + rw - 3, gripY, 1, gripH);
          }
        }

        // Inline crisp pitch / pad micro-label inside wider BASS/VOX (and roomy KEYS) blocks
        const minLabelW = note.stem === 'keys' ? 24 : 20;
        const minLabelH = note.stem === 'keys' ? 11 : 9;
        if (note.stem !== 'perc' && rw >= minLabelW && rh >= minLabelH) {
          const lbl = getBlockLabel(note);
          const fontSize = rh >= 13 ? 8.5 : 7.5;
          t.font = `700 ${fontSize}px ${FONT_STACK}`;
          const maxTextW = rw - (showGrip ? 9 : 6);
          const measuredW = Math.min(maxTextW, Math.ceil(t.measureText(lbl).width));
          if (measuredW >= 7 && maxTextW >= 10) {
            const tx = rx + 4;
            const ty = ry + rh / 2 + 0.5;
            if (!isInverted) {
              // Pitch-black knockout pill behind crisp white 1-bit text (zero Bayer noise on glyphs)
              g.fillStyle = '#000000';
              g.fillRect(tx - 1, ry + 1, Math.min(maxTextW + 2, measuredW + 2), rh - 2);
              t.fillStyle = '#ffffff';
            } else {
              t.fillStyle = '#000000';
            }
            t.textAlign = 'left';
            t.textBaseline = 'middle';
            t.fillText(lbl, tx, ty, maxTextW);
          }
        }
      }

      // Dim steps outside active custom loop range [effLoopStart, effLoopEnd)
      if (hasCustomLoop) {
        g.fillStyle = 'rgba(0,0,0,0.62)';
        if (lx0 > gridX) {
          g.fillRect(gridX, gridY, lx0 - gridX, gridH);
        }
        if (lx1 < gridX + gridW) {
          g.fillRect(lx1, gridY, gridX + gridW - lx1, gridH);
        }
        drawDottedVLine(g, lx0, gridY, gridY + gridH, 2, 0.85);
        drawDottedVLine(g, lx1, gridY, gridY + gridH, 2, 0.85);
      }

      // ------------------------------------------------------------------
      // 5) Interactive Hover Reticles, Ghost Block Preview & Edge Resize Highlight
      // ------------------------------------------------------------------
      const hv = rt.hover;
      if (hv && !rt.drag) {
        if (hv.area === 'ruler') {
          const sx = Math.round(gridX + hv.step * stepW);
          // Crisp downward seek caret on ruler + full vertical guide
          g.fillStyle = '#ffffff';
          g.fillRect(sx - 2, barRowY + rulerH - 3, 5, 1);
          g.fillRect(sx - 1, barRowY + rulerH - 2, 3, 1);
          g.fillRect(sx, barRowY + rulerH - 1, 1, 1);
          drawDottedVLine(g, sx, barRowY + rulerH, gridY + gridH, 2, 0.72);
        } else if (hv.area === 'grid' && hv.note) {
          const box = getNoteBox(hv.note, layout, stemMinMax);
          const hx0 = Math.round(box.nx) - 2;
          const hy0 = Math.round(box.ny) - 2;
          const hw = Math.round(box.nw) + 4;
          const hh = Math.round(box.nh) + 4;
          // Crisp corner focus brackets around hovered block
          g.fillStyle = '#ffffff';
          const bk = Math.min(4, Math.floor(hw / 3));
          const bky = Math.min(3, Math.floor(hh / 3));
          g.fillRect(hx0, hy0, bk, 1);
          g.fillRect(hx0, hy0, 1, bky);
          g.fillRect(hx0 + hw - bk, hy0, bk, 1);
          g.fillRect(hx0 + hw - 1, hy0, 1, bky);
          g.fillRect(hx0, hy0 + hh - 1, bk, 1);
          g.fillRect(hx0, hy0 + hh - bky, 1, bky);
          g.fillRect(hx0 + hw - bk, hy0 + hh - 1, bk, 1);
          g.fillRect(hx0 + hw - 1, hy0 + hh - bky, 1, bky);

          if (hv.edgeHover) {
            // Bold right-edge resize handle bar
            const ex = Math.round(box.nx + box.nw) - 1;
            g.fillStyle = '#ffffff';
            g.fillRect(ex, hy0 - 1, 3, hh + 2);
          }
        } else if (hv.area === 'grid' && hv.stem) {
          // Full-size ghost block preview matching exact step width of added block!
          const cx = Math.round(gridX + hv.step * stepW) + 1;
          const maxRight = Math.round(gridX + gridW) - 1;
          const cw = Math.max(6, Math.min(maxRight - cx, Math.round(hv.previewSteps * stepW) - 2));
          const cy = Math.round(hv.cellY);
          const ch = Math.round(hv.cellH);
          g.fillStyle = 'rgba(255,255,255,0.22)';
          g.fillRect(cx + 1, cy + 1, Math.max(1, cw - 2), Math.max(1, ch - 2));
          // Corner bracketed ghost block outline
          g.fillStyle = '#ffffff';
          const bk = Math.min(4, Math.ceil(cw / 3));
          const bky = Math.min(4, Math.ceil(ch / 3));
          g.fillRect(cx, cy, bk, 1);
          g.fillRect(cx, cy, 1, bky);
          g.fillRect(cx + cw - bk, cy, bk, 1);
          g.fillRect(cx + cw - 1, cy, 1, bky);
          g.fillRect(cx, cy + ch - 1, bk, 1);
          g.fillRect(cx, cy + ch - bky, 1, bky);
          g.fillRect(cx + cw - bk, cy + ch - 1, bk, 1);
          g.fillRect(cx + cw - 1, cy + ch - bky, 1, bky);

          if (cw >= 16 && ch >= 9 && hv.shortTag) {
            t.font = `700 7.5px ${FONT_STACK}`;
            t.textAlign = 'center';
            t.textBaseline = 'middle';
            t.fillStyle = '#ffffff';
            t.fillText(hv.shortTag, cx + cw / 2, cy + ch / 2 + 0.5, cw - 2);
          }
        }
      }

      // ------------------------------------------------------------------
      // 6) Clickable Left Stem Gutter Badges + Sub-Track Micro-Labels
      // ------------------------------------------------------------------
      for (let i = 0; i < 4; i++) {
        const stem = STEMS[i];
        const isMuted = Boolean(muted[stem]);
        const isSelected = activeStem === stem;
        const isGutterHover = hv?.area === 'gutter' && hv.stem === stem;
        const lTop = Math.round(getLaneTop(i, layout));
        const lH = Math.round(laneH);
        const laneMidY = Math.round(lTop + lH * 0.5);
        const label = STEM_LABELS[stem];

        // Sub-row micro indicators (1..4 for VOX, H/C/S/K for PERC) tucked on right of gutter
        const hasSubRows = (stem === 'perc' || stem === 'vox') && lH >= 36 && !compact;
        const badgeW = hasSubRows ? gutterW - 18 : gutterW - 9;
        const badgeH = Math.min(18, lH - 6);
        const badgeX = padL;
        const badgeY = Math.round(laneMidY - badgeH / 2);

        if (isSelected) {
          g.fillStyle = '#ffffff';
          g.fillRect(badgeX, badgeY, badgeW, badgeH);
          t.fillStyle = '#000000';
        } else {
          drawCrispRectOutline(
            g,
            badgeX,
            badgeY,
            badgeW,
            badgeH,
            isGutterHover ? '#ffffff' : isMuted ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.48)'
          );
          t.fillStyle = isMuted ? '#686868' : '#ffffff';
        }

        t.font = `700 ${compact ? 8.5 : 9.5}px ${FONT_STACK}`;
        t.textAlign = 'center';
        t.textBaseline = 'middle';
        t.fillText(label, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5, badgeW - 4);

        if (isMuted) {
          g.fillStyle = isSelected ? '#000000' : 'rgba(255,255,255,0.6)';
          g.fillRect(badgeX + 4, laneMidY, badgeW - 8, 1);
        }

        // Live hit pip next to badge
        if (!isMuted && stemFlash[stem] > 0.2) {
          const dotX = badgeX + badgeW + 2;
          g.fillStyle = stemFlash[stem] > 0.6 ? '#ffffff' : 'rgba(255,255,255,0.65)';
          g.fillRect(dotX, laneMidY - 2, 3, 4);
        }

        // Tiny sub-track legend aligned to the 4 rows of VOX / PERC
        if (hasSubRows) {
          const innerTop = lTop + 2;
          const innerH = lH - 4;
          const rowH = innerH / 4;
          t.font = `700 7px ${FONT_STACK}`;
          t.textAlign = 'right';
          t.textBaseline = 'middle';
          t.fillStyle = isMuted ? '#555555' : '#b8b8b8';
          for (let r = 0; r < 4; r++) {
            const ry = innerTop + (r + 0.5) * rowH + 0.5;
            const subChar = stem === 'perc' ? PERC_ROW_VOICES[r].short : String(r + 1);
            t.fillText(subChar, gridX - 4, ry);
          }
        }
      }

      // ------------------------------------------------------------------
      // 7) Smooth Sweeping Playhead Line + Dithered Phosphor Wake
      // ------------------------------------------------------------------
      const headX = gridX + (smoothStep / 64) * gridW;
      const hx = Math.round(headX);

      if (tel.isPlaying) {
        const wakeW = Math.min(30, barW * 0.25);
        const wakeStart = Math.max(gridX, headX - wakeW);
        if (headX > wakeStart) {
          const wakeGrad = g.createLinearGradient(wakeStart, 0, headX, 0);
          wakeGrad.addColorStop(0, 'rgba(255,255,255,0)');
          wakeGrad.addColorStop(1, 'rgba(255,255,255,0.42)');
          g.fillStyle = wakeGrad;
          g.fillRect(wakeStart, gridY, headX - wakeStart, gridH);
        }
        g.fillStyle = '#ffffff';
        g.fillRect(hx, gridY - 3, 2, gridH + 6);
        g.fillRect(hx - 2, gridY - 3, 6, 2);
        g.fillRect(hx - 2, gridY + gridH + 1, 6, 2);
      } else {
        drawDottedVLine(g, hx, gridY, gridY + gridH, 2, 0.62);
        g.fillStyle = '#ffffff';
        g.fillRect(hx - 2, gridY - 2, 5, 2);
      }
    }

    function renderRecordingView(
      splitX: number,
      H: number,
      nowMs: number,
      tel: TelemetrySnapshot,
      presetCode: string
    ): void {
      const g = rt.gfxCtx;
      const t = rt.textCtx;
      const compact = splitX < 440 || H < 210;
      const padL = compact ? 8 : 10;
      const padR = 10;
      const contentW = Math.max(80, splitX - padL - padR);
      const headerH = compact ? 22 : 26;

      // Top REC header bar
      const blinkOn = rt.reducedMotion || Math.floor(nowMs / 320) % 2 === 0;
      drawHardwareBadge(
        g,
        t,
        padL,
        Math.round(headerH / 2 - 7),
        44,
        14,
        'REC',
        blinkOn,
        9,
        true
      );

      const codeText = (presetCode || 'KT-01').toUpperCase();
      t.font = `700 ${compact ? 10 : 11}px ${FONT_STACK}`;
      t.textAlign = 'left';
      t.textBaseline = 'middle';
      t.fillStyle = '#ffffff';
      t.fillText(codeText, padL + 52, headerH / 2 + 0.5, contentW - 136);

      // Input level / status on header right
      const rms = Number.isFinite(tel.rms) ? clamp(tel.rms, 0, 1) : 0;
      const statusTxt = tel.countInBeat > 0 ? `COUNT-IN ${tel.countInBeat}/4` : 'CAPTURING';
      t.font = `600 9px ${FONT_STACK}`;
      t.textAlign = 'right';
      t.fillStyle = '#d0d0d0';
      t.fillText(statusTxt, splitX - padR, headerH / 2 + 0.5);

      drawDottedHLine(g, padL, splitX - padR, headerH + 2, 2, 0.38);

      // 4-bar capture progress bar dimensions at bottom
      const progBarH = compact ? 30 : 34;
      const progTop = H - progBarH - 6;

      // Oscilloscope frame
      const scopeX = padL;
      const scopeY = headerH + 7;
      const scopeW = contentW;
      const scopeH = Math.max(60, progTop - scopeY - 8);
      const midY = scopeY + scopeH / 2;

      // Scope reticle & corner markers
      drawDottedHLine(g, scopeX + 2, scopeX + scopeW - 2, midY, 4, 0.25);
      for (let b = 1; b < 4; b++) {
        drawDottedVLine(g, scopeX + (scopeW * b) / 4, scopeY + 4, scopeY + scopeH - 4, 4, 0.16);
      }
      g.fillStyle = 'rgba(255,255,255,0.65)';
      // 4 crisp corner brackets
      const bk = 6;
      g.fillRect(scopeX, scopeY, bk, 1);
      g.fillRect(scopeX, scopeY, 1, bk);
      g.fillRect(scopeX + scopeW - bk, scopeY, bk, 1);
      g.fillRect(scopeX + scopeW - 1, scopeY, 1, bk);
      g.fillRect(scopeX, scopeY + scopeH - 1, bk, 1);
      g.fillRect(scopeX, scopeY + scopeH - bk, 1, bk);
      g.fillRect(scopeX + scopeW - bk, scopeY + scopeH - 1, bk, 1);
      g.fillRect(scopeX + scopeW - 1, scopeY + scopeH - bk, 1, bk);

      // Oscilloscope waveform rendering
      const wf = tel.waveform;
      const cols = Math.min(rt.prevScopeY.length, Math.max(32, Math.floor(scopeW / 2)));
      const ampScale = scopeH * 0.44;

      if (wf && wf.length > 1) {
        // Find rising zero-crossing trigger in first half for steady tonal scope
        let triggerOffset = 0;
        let peak = 0;
        const half = Math.floor(wf.length * 0.5);
        for (let i = 0; i < wf.length; i++) {
          const av = Math.abs(wf[i]);
          if (av > peak) peak = av;
        }
        if (peak > 0.02 && half > 4) {
          for (let i = 1; i < half; i++) {
            if (wf[i - 1] < 0 && wf[i] >= 0) {
              triggerOffset = i;
              break;
            }
          }
        }
        const avail = wf.length - triggerOffset;

        // Draw previous frame phosphor persistence trail
        if (rt.prevScopeLen === cols) {
          g.beginPath();
          for (let c = 0; c < cols; c++) {
            const px = scopeX + (c / (cols - 1)) * scopeW;
            const py = rt.prevScopeY[c];
            if (c === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
          }
          g.strokeStyle = 'rgba(255,255,255,0.26)';
          g.lineWidth = 2;
          g.stroke();
        }

        // Compute current oscilloscope points & amplitude fill
        g.beginPath();
        for (let c = 0; c < cols; c++) {
          const idx = triggerOffset + Math.floor((c / (cols - 1)) * (avail - 1));
          const raw = wf[idx];
          const sample = Number.isFinite(raw) ? clamp(raw, -1, 1) : 0;
          const px = scopeX + (c / (cols - 1)) * scopeW;
          const py = clamp(midY - sample * ampScale, scopeY + 2, scopeY + scopeH - 2);
          rt.prevScopeY[c] = py;
          if (c === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        rt.prevScopeLen = cols;

        // Dithered phosphor aura around trace
        g.save();
        g.lineJoin = 'round';
        g.lineCap = 'round';
        g.strokeStyle = 'rgba(255,255,255,0.34)';
        g.lineWidth = 5;
        g.stroke();

        // High-contrast bright solid core trace
        g.strokeStyle = '#ffffff';
        g.lineWidth = 1.8;
        g.stroke();
        g.restore();

        // Subtle vertical stipple fill under loud waveform peaks
        g.fillStyle = 'rgba(255,255,255,0.16)';
        for (let c = 0; c < cols; c += 2) {
          const px = Math.round(scopeX + (c / (cols - 1)) * scopeW);
          const py = rt.prevScopeY[c];
          const diff = py - midY;
          if (Math.abs(diff) > 3) {
            g.fillRect(px, diff < 0 ? py : midY, 1, Math.abs(diff));
          }
        }
      } else {
        g.fillStyle = '#ffffff';
        g.fillRect(scopeX + 4, Math.round(midY), scopeW - 8, 1);
      }

      // Bold 4-beat count-in indicator when countInBeat > 0
      if (tel.countInBeat > 0) {
        const beat = clamp(Math.round(tel.countInBeat), 1, 4);
        const boxW = clamp(Math.round(scopeW * 0.34), 92, 136);
        const boxH = clamp(Math.round(scopeH * 0.72), 64, 96);
        const bx = Math.round(scopeX + (scopeW - boxW) / 2);
        const by = Math.round(scopeY + (scopeH - boxH) / 2);

        // Dark recessed badge cutout + dithered glow frame
        const glowGrad = g.createRadialGradient(
          bx + boxW / 2,
          by + boxH / 2,
          boxW * 0.3,
          bx + boxW / 2,
          by + boxH / 2,
          boxW * 0.78
        );
        glowGrad.addColorStop(0, 'rgba(255,255,255,0.45)');
        glowGrad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = glowGrad;
        g.fillRect(bx - 16, by - 12, boxW + 32, boxH + 24);

        g.fillStyle = '#000000';
        g.fillRect(bx, by, boxW, boxH);
        g.strokeStyle = '#ffffff';
        g.lineWidth = 1.5;
        g.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);

        // Giant count-in numeral
        const numSize = clamp(Math.round(boxH * 0.54), 28, 44);
        t.font = `700 ${numSize}px ${FONT_STACK}`;
        t.textAlign = 'center';
        t.textBaseline = 'middle';
        t.fillStyle = '#ffffff';
        t.fillText(String(beat), bx + boxW / 2, by + boxH * 0.41);

        // 4 beat pips along bottom of count-in box
        const pipGap = 4;
        const pipW = Math.floor((boxW - 20 - pipGap * 3) / 4);
        const pipY = by + boxH - 13;
        for (let b = 1; b <= 4; b++) {
          const px = bx + 10 + (b - 1) * (pipW + pipGap);
          if (b === beat) {
            g.fillStyle = '#ffffff';
            g.fillRect(px, pipY, pipW, 6);
          } else if (b < beat) {
            g.fillStyle = 'rgba(255,255,255,0.42)';
            g.fillRect(px, pipY + 1, pipW, 4);
          } else {
            g.fillStyle = 'rgba(255,255,255,0.18)';
            g.fillRect(px, pipY + 2, pipW, 2);
          }
        }
      }

      // 4-bar capture progress bar
      const prog = Number.isFinite(tel.recordProgress) ? clamp(tel.recordProgress, 0, 1) : 0;
      const capBar = clamp(Math.floor(prog * 4) + 1, 1, 4);
      const pct = Math.round(prog * 100);

      t.font = `600 9px ${FONT_STACK}`;
      t.textAlign = 'left';
      t.textBaseline = 'top';
      t.fillStyle = '#d0d0d0';
      t.fillText(
        tel.countInBeat > 0 && prog <= 0 ? '4-BAR CAPTURE · ARMED' : '4-BAR CAPTURE',
        padL,
        progTop
      );

      t.textAlign = 'right';
      t.fillStyle = '#ffffff';
      t.fillText(`BAR ${capBar}/4 · ${pct}%`, splitX - padR, progTop);

      const trackY = progTop + 13;
      const trackH = Math.max(10, progBarH - 15);
      g.strokeStyle = 'rgba(255,255,255,0.65)';
      g.lineWidth = 1;
      g.strokeRect(padL + 0.5, trackY + 0.5, contentW - 1, trackH - 1);

      const fillW = Math.round((contentW - 4) * prog);
      if (fillW > 0) {
        const pGrad = g.createLinearGradient(padL + 2, 0, padL + 2 + fillW, 0);
        pGrad.addColorStop(0, 'rgba(255,255,255,0.58)');
        pGrad.addColorStop(0.85, 'rgba(255,255,255,0.92)');
        pGrad.addColorStop(1, '#ffffff');
        g.fillStyle = pGrad;
        g.fillRect(padL + 2, trackY + 2, fillW, trackH - 4);
        // Bright capture head line
        g.fillStyle = '#ffffff';
        g.fillRect(padL + 1 + fillW, trackY + 1, 2, trackH - 2);
      }

      // 4 bar dividers inside the progress rail
      for (let b = 1; b < 4; b++) {
        const divX = Math.round(padL + (contentW * b) / 4);
        g.fillStyle = '#000000';
        g.fillRect(divX, trackY + 1, 1, trackH - 2);
        g.fillStyle = 'rgba(255,255,255,0.5)';
        g.fillRect(divX, trackY + 1, 1, 2);
        g.fillRect(divX, trackY + trackH - 3, 1, 2);
      }

      // Live input RMS bar subtle accent right above scope
      if (rms > 0.01) {
        g.fillStyle = 'rgba(255,255,255,0.3)';
        g.fillRect(padL, headerH + 4, Math.round(contentW * rms), 1);
      }
    }

    function renderTelemetrySidebar(
      sideX: number,
      W: number,
      H: number,
      tel: TelemetrySnapshot,
      currentBpm: number,
      currentQuantize: number,
      currentCrush: number,
      mode: EngineMode
    ): void {
      const g = rt.gfxCtx;
      const t = rt.textCtx;
      const padL = 8;
      const padR = 8;
      const sx = sideX + padL;
      // Width-aware: the sidebar box must stay inside the buffer (sx + sw <= W - padR).
      // The old 100px floor pushed it 16px past the right edge on 320px buffers;
      // at desktop widths (avail >= 100) sw keeps its exact previous value.
      const sw = Math.max(0, W - sx - padR);
      const compact = sw < 195 || H < 215;

      // ------------------------------------------------------------------
      // 1) Top Readout: Engine Mode Badge + BPM + MIDI NOTE + QUANTIZE (%)
      // ------------------------------------------------------------------
      const topY = 6;
      t.font = `700 9px ${FONT_STACK}`;
      t.textAlign = 'left';
      t.textBaseline = 'middle';
      t.fillStyle = '#ffffff';
      t.fillText('NEURAL LINK', sx, topY + 7, sw - 54);

      const isLive = mode === 'live';
      const badgeW = isLive ? 46 : 44;
      drawHardwareBadge(
        g,
        t,
        sx + sw - badgeW,
        topY,
        badgeW,
        14,
        isLive ? 'LIVE' : 'LOCAL',
        isLive,
        8.5,
        isLive
      );

      const metricLabelY = topY + 20;
      const metricValY = topY + (compact ? 33 : 35);
      const col1W = Math.floor(sw * 0.3);
      const col2W = Math.floor(sw * 0.42);
      const col3W = sw - col1W - col2W;

      const c1X = sx;
      const c2X = sx + col1W;

      // Column labels (solid #ffffff so thin 9px glyphs never lose strokes to Bayer)
      t.font = `600 9px ${FONT_STACK}`;
      t.textAlign = 'left';
      t.textBaseline = 'top';
      t.fillStyle = '#ffffff';
      t.fillText('BPM', c1X, metricLabelY);
      t.fillText('MIDI NOTE', c2X, metricLabelY);
      t.textAlign = 'right';
      t.fillText('QUANT', sx + sw, metricLabelY);

      // Metric values
      const valSize = compact ? 11.5 : 13;
      t.font = `700 ${valSize}px ${FONT_STACK}`;
      t.textBaseline = 'top';
      t.fillStyle = '#ffffff';

      // BPM
      t.textAlign = 'left';
      const safeBpm = Math.round(Number.isFinite(currentBpm) ? currentBpm : 120);
      t.fillText(String(safeBpm), c1X, metricValY, col1W - 3);

      // MIDI NOTE (activeNoteLabel + activeMidi)
      const noteLbl = (tel.activeNoteLabel || '').trim();
      const midiVal = tel.activeMidi !== null && Number.isFinite(tel.activeMidi) ? Math.round(tel.activeMidi) : null;
      const midiText = noteLbl && midiVal !== null
        ? `${noteLbl}·${midiVal}`
        : noteLbl
          ? noteLbl
          : midiVal !== null
            ? `#${midiVal}`
            : '--';
      t.fillStyle = midiVal !== null || noteLbl ? '#ffffff' : '#787878';
      t.fillText(midiText, c2X, metricValY, col2W - 3);

      // QUANTIZE GRID (%)
      const safeQ = Math.round(clamp(Number.isFinite(currentQuantize) ? currentQuantize : 0, 0, 100));
      t.textAlign = 'right';
      t.fillStyle = '#ffffff';
      t.fillText(`${safeQ}%`, sx + sw, metricValY, col3W);

      const sec1EndY = metricValY + valSize + 6;
      drawDottedHLine(g, sx, sx + sw, sec1EndY, 2, 0.35);

      // ------------------------------------------------------------------
      // 2) Middle: MIMI RVQ LEVELS (1..8) 8-bar level meter
      // ------------------------------------------------------------------
      const rvqTop = sec1EndY + 5;
      const activeLayers = clamp(Math.round(tel.rvqActiveLayers ?? 8), 0, 8);

      t.font = `700 ${compact ? 8.5 : 9}px ${FONT_STACK}`;
      t.textAlign = 'left';
      t.textBaseline = 'top';
      t.fillStyle = '#ffffff';
      const rvqTitle = 'MIMI RVQ LEVELS (1..8)';
      const layersBadge = `${activeLayers}/8`;
      const titleMaxW = sw - 26;
      t.fillText(rvqTitle, sx, rvqTop, titleMaxW);

      t.textAlign = 'right';
      t.fillStyle = '#ffffff';
      t.fillText(layersBadge, sx + sw, rvqTop);

      // Compute remaining space so RVQ meter and Hex Stream both breathe nicely
      const remainingH = Math.max(88, H - rvqTop - 16);
      const hexSectionH = clamp(Math.round(remainingH * 0.4), 40, 62);
      const meterAreaTop = rvqTop + 13;
      const labelRowH = 11;
      const sec2EndY = H - hexSectionH - 8;
      const meterH = Math.max(24, sec2EndY - meterAreaTop - labelRowH - 4);

      const barGap = sw >= 200 ? 5 : 3;
      const barW = Math.max(6, Math.floor((sw - barGap * 7) / 8));
      const totalBarsW = barW * 8 + barGap * 7;
      const barsStartX = sx + Math.floor((sw - totalBarsW) / 2);

      for (let i = 0; i < 8; i++) {
        const layerNum = i + 1;
        const bx = barsStartX + i * (barW + barGap);
        const isDropped = layerNum > activeLayers;
        const level = rt.smoothedRvq[i];
        const peak = rt.rvqPeaks[i];

        if (isDropped) {
          // Dimmed slot + crossed-out dropped RVQ layer
          g.strokeStyle = 'rgba(255,255,255,0.2)';
          g.lineWidth = 1;
          g.strokeRect(bx + 0.5, meterAreaTop + 0.5, barW - 1, meterH - 1);

          if (level > 0.03) {
            const ghostH = Math.max(1, Math.round(level * (meterH - 2)));
            g.fillStyle = 'rgba(255,255,255,0.16)';
            g.fillRect(bx + 1, meterAreaTop + meterH - 1 - ghostH, barW - 2, ghostH);
          }

          // Bold diagonal X crossing out the dropped layer slot
          g.strokeStyle = 'rgba(255,255,255,0.68)';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(bx + 1.5, meterAreaTop + 1.5);
          g.lineTo(bx + barW - 1.5, meterAreaTop + meterH - 1.5);
          g.moveTo(bx + barW - 1.5, meterAreaTop + 1.5);
          g.lineTo(bx + 1.5, meterAreaTop + meterH - 1.5);
          g.stroke();

          // Dimmed digit with strikethrough
          const lblY = meterAreaTop + meterH + 3;
          t.font = `600 8.5px ${FONT_STACK}`;
          t.textAlign = 'center';
          t.textBaseline = 'top';
          t.fillStyle = '#5c5c5c';
          t.fillText(String(layerNum), bx + barW / 2, lblY);

          g.fillStyle = 'rgba(255,255,255,0.45)';
          g.fillRect(bx, lblY + 4, barW, 1);
        } else {
          // Active codebook bar with dithered vertical gradient + peak hold cap
          g.fillStyle = 'rgba(255,255,255,0.08)';
          g.fillRect(bx, meterAreaTop, barW, meterH);
          g.strokeStyle = 'rgba(255,255,255,0.34)';
          g.lineWidth = 1;
          g.strokeRect(bx + 0.5, meterAreaTop + 0.5, barW - 1, meterH - 1);

          const fillH = Math.round(level * (meterH - 2));
          if (fillH > 0) {
            const fy = meterAreaTop + meterH - 1 - fillH;
            const barGrad = g.createLinearGradient(0, meterAreaTop + meterH - 1, 0, fy);
            barGrad.addColorStop(0, 'rgba(255,255,255,0.45)');
            barGrad.addColorStop(0.7, 'rgba(255,255,255,0.88)');
            barGrad.addColorStop(1, '#ffffff');
            g.fillStyle = barGrad;
            g.fillRect(bx + 1, fy, barW - 2, fillH);
          }

          if (peak > 0.05) {
            const peakY = Math.round(meterAreaTop + meterH - 2 - peak * (meterH - 3));
            g.fillStyle = '#ffffff';
            g.fillRect(bx + 1, peakY, barW - 2, 1);
          }

          t.font = `700 8.5px ${FONT_STACK}`;
          t.textAlign = 'center';
          t.textBaseline = 'top';
          t.fillStyle = '#ffffff';
          t.fillText(String(layerNum), bx + barW / 2, meterAreaTop + meterH + 3);
        }
      }

      drawDottedHLine(g, sx, sx + sw, sec2EndY, 2, 0.35);

      // ------------------------------------------------------------------
      // 3) Bottom: Live Scrolling Hex Token Stream
      // ------------------------------------------------------------------
      const hexTop = sec2EndY + 5;
      const rms = Number.isFinite(tel.rms) ? clamp(tel.rms, 0, 1) : 0;

      t.font = `700 9px ${FONT_STACK}`;
      t.textAlign = 'left';
      t.textBaseline = 'top';
      t.fillStyle = '#ffffff';
      t.fillText('HEX STREAM', sx, hexTop);

      // Audio reactivity mini-meter next to HEX STREAM header
      const crushPct = Math.round(clamp(Number.isFinite(currentCrush) ? currentCrush : 0, 0, 100));
      t.textAlign = 'right';
      t.fillStyle = '#ffffff';
      t.fillText(crushPct > 0 ? `CRUSH ${crushPct}%` : 'MIMI 24KHZ', sx + sw, hexTop);

      const streamBoxY = hexTop + 12;
      const streamBoxH = Math.max(18, H - streamBoxY - 6);
      const twoRows = streamBoxH >= 28;

      // Subtle dark container frame
      g.fillStyle = 'rgba(255,255,255,0.06)';
      g.fillRect(sx, streamBoxY, sw, streamBoxH);

      // Clip both graphics & text layers to the hex stream window
      g.save();
      t.save();
      g.beginPath();
      g.rect(sx + 1, streamBoxY + 1, sw - 2, streamBoxH - 2);
      g.clip();
      t.beginPath();
      t.rect(sx + 1, streamBoxY + 1, sw - 2, streamBoxH - 2);
      t.clip();

      const items = rt.hexStream;
      if (items.length === 0) {
        t.font = `600 9.5px ${FONT_STACK}`;
        t.textAlign = 'left';
        t.textBaseline = 'middle';
        t.fillStyle = '#606060';
        t.fillText('00 00 00 00 -- STANDBY', sx + 4, streamBoxY + streamBoxH / 2);
      } else {
        t.font = `600 ${compact ? 9 : 9.5}px ${FONT_STACK}`;
        t.textAlign = 'left';
        t.textBaseline = 'middle';

        // Measure token tape width for seamless infinite marquee
        let maxTokLen = 2;
        for (let i = 0; i < items.length; i++) {
          if (items[i].text.length > maxTokLen) maxTokLen = items[i].text.length;
        }
        const tokenSlotW = maxTokLen >= 4 ? 32 : maxTokLen === 3 ? 28 : 23;
        const tapeLen = items.length * tokenSlotW;
        const offset1 = rt.hexScrollPx % tapeLen;
        const rows = twoRows ? 2 : 1;

        for (let r = 0; r < rows; r++) {
          const rowY = twoRows
            ? streamBoxY + (r === 0 ? streamBoxH * 0.28 : streamBoxH * 0.72)
            : streamBoxY + streamBoxH * 0.5;
          const rowOffset = (offset1 + r * Math.floor(tapeLen * 0.5)) % tapeLen;
          const visibleCols = Math.ceil(sw / tokenSlotW) + 2;
          const baseIdx = Math.floor(rowOffset / tokenSlotW);
          const subPx = rowOffset % tokenSlotW;

          for (let c = -1; c < visibleCols; c++) {
            const idx = ((baseIdx + c) % items.length + items.length) % items.length;
            const tok = items[idx];
            const tx = sx + 4 + c * tokenSlotW - subPx;
            const relX = clamp((tx - sx) / Math.max(1, sw), 0, 1);

            // Bright phosphor pulse on incoming right-side tokens reacting to audio RMS
            const pulse = clamp(tok.energy * 0.7 + rms * 0.9, 0, 1);
            if (relX > 0.62 && pulse > 0.28) {
              g.fillStyle = `rgba(255,255,255,${0.28 * pulse * (relX - 0.5) * 2})`;
              g.fillRect(Math.round(tx - 1), Math.round(rowY - 5), tokenSlotW - 3, 10);
            }

            // Fade older tokens on the left through Bayer dither tones
            const lum = Math.round(clamp(75 + relX * 135 + pulse * 65, 75, 255));
            const hexTone = lum >= 230 ? '#ffffff' : `rgb(${lum},${lum},${lum})`;
            t.fillStyle = hexTone;
            t.fillText(tok.text, tx, rowY, tokenSlotW - 4);
          }
        }
      }

      t.restore();
      g.restore();
    }

    function applyBayerDither(): void {
      const w = rt.bufW;
      const h = rt.bufH;
      const gfxData = rt.gfxCtx.getImageData(0, 0, w, h).data;
      const textData = rt.textCtx.getImageData(0, 0, w, h).data;
      const out32 = rt.out32;

      for (let y = 0; y < h; y++) {
        const rowShift = (y & 3) << 2;
        const rowOffset = y * w;
        for (let x = 0; x < w; x++) {
          const idx = rowOffset + x;
          const idx4 = idx << 2;
          const ta = textData[idx4 + 3];
          const lum = ta >= 100 ? textData[idx4] : gfxData[idx4];
          const threshold = BAYER_THRESH[rowShift | (x & 3)];
          out32[idx] = lum >= threshold ? COLOR_ON : COLOR_OFF;
        }
      }

      rt.outCtx.putImageData(rt.outImageData, 0, 0);
    }

    let rafId = 0;
    let alive = true;

    const tick = (nowMs: number) => {
      if (!alive || !canvas || !displayCtx) return;

      const dtSec = clamp((nowMs - rt.lastFrameMs) / 1000, 0.001, 0.1);
      rt.lastFrameMs = nowMs;

      if (rt.bufW > 0 && rt.bufH > 0) {
        const w = rt.bufW;
        const h = rt.bufH;
        const splitX = Math.round(w * 0.71);

        // Clear offscreen luminance & text buffers
        rt.gfxCtx.fillStyle = '#000000';
        rt.gfxCtx.fillRect(0, 0, w, h);
        rt.textCtx.clearRect(0, 0, w, h);

        const tel = telemetry;
        const smoothStep = updatePlayheadAndMeters(dtSec, tel, bpm);

        // 1px dotted hardware rule separating Left 71% and Right 29%
        drawDottedVLine(rt.gfxCtx, splitX, 5, h - 5, 2, 0.58);

        if (tel.isRecording) {
          renderRecordingView(splitX, h, nowMs, tel, activePresetCode);
        } else {
          const effStart = clamp(Math.round(loopStartStep ?? tel.loopStartStep ?? 0), 0, 60);
          const effEnd = clamp(Math.round(loopEndStep ?? tel.loopEndStep ?? 64), effStart + 4, 64);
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
            selectedStem
          );
        }

        renderTelemetrySidebar(splitX + 1, w, h, tel, bpm, quantize, rvqCrush, engineMode);

        // Real-time 1-bit Bayer 4x4 dithering pass -> crisp nearest-neighbor blit
        applyBayerDither();
        displayCtx.imageSmoothingEnabled = false;
        displayCtx.drawImage(rt.outCanvas, 0, 0, canvas.width, canvas.height);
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

<!-- Zone B: Dark recessed glass bezel housing 1-bit dithered OLED display -->
<div class={`kt-oled-bezel ${className}`}>
  <div class="kt-oled-well kt-bevel-inset">
    <div bind:this={viewportEl} class="kt-oled kt-oled-screen" role="img" aria-label={ariaSummary}>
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
      <div class="kt-oled-scanlines" aria-hidden="true"></div>
      <div class="kt-oled-glass" aria-hidden="true"></div>
    </div>
  </div>
</div>

<style>
  .kt-oled-bezel {
    position: relative;
    display: flex;
    flex: 1 1 0%;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: 5px;
    border-radius: calc(var(--radius-kt) + 3px);
    background: linear-gradient(180deg, #1b1c1b 0%, #121312 100%);
    border: 1px solid rgb(28 28 30 / 0.55);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      inset 0 -1px 0 rgb(0 0 0 / 0.6),
      0 1px 0 var(--kt-edge-light);
  }

  .kt-oled-well {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    width: 100%;
    min-height: 0;
    padding: 2px;
    border-radius: calc(var(--radius-kt) + 1px);
    background-color: #070807;
    border-color: rgb(0 0 0 / 0.85);
    box-shadow:
      inset 0 2px 6px rgb(0 0 0 / 0.9),
      inset 0 -1px 0 rgb(255 255 255 / 0.06);
  }

  .kt-oled-screen {
    position: relative;
    flex: 1 1 auto;
    width: 100%;
    min-height: 0;
    overflow: hidden;
    background-color: var(--kt-oled);
    border: 1px solid rgb(228 241 232 / 0.06);
    border-radius: calc(var(--radius-kt) - 1px);
    box-shadow:
      inset 0 0 18px rgb(0 0 0 / 0.72),
      0 0 0 1px rgb(0 0 0 / 0.75);
  }

  .kt-oled-canvas {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    image-rendering: pixelated;
    image-rendering: crisp-edges;
  }

  /* 3px pitch avoids phase-locking/moiré against the 4x4 Bayer matrix */
  .kt-oled-scanlines {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background-image: repeating-linear-gradient(
      to bottom,
      transparent 0px,
      transparent 2px,
      rgb(0 0 0 / 0.2) 2px,
      rgb(0 0 0 / 0.2) 3px
    );
  }

  /* Subtle recessed glass specular reflection and edge vignette */
  .kt-oled-glass {
    position: absolute;
    inset: 0;
    pointer-events: none;
    border-radius: inherit;
    background:
      linear-gradient(
        118deg,
        rgb(228 241 232 / 0.06) 0%,
        rgb(228 241 232 / 0.022) 24%,
        rgb(228 241 232 / 0) 42%,
        transparent 100%
      ),
      radial-gradient(ellipse at 50% 45%, transparent 62%, rgb(0 0 0 / 0.34) 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.075),
      inset 0 -1px 0 rgb(0 0 0 / 0.45);
  }
</style>
