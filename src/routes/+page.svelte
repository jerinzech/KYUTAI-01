<script lang="ts">
  import { untrack } from 'svelte';
  import { createAudioEngine, RVQ_LAYER_COUNT, type KyutaiAudioEngine } from '../lib/audioEngine';
  import EncoderStrip from '../lib/components/EncoderStrip.svelte';
  import HexScrew from '../lib/components/HexScrew.svelte';
  import KeyboardDeck from '../lib/components/KeyboardDeck.svelte';
  import OledViewport from '../lib/components/OledViewport.svelte';
  import TopBar from '../lib/components/TopBar.svelte';
  import { generateVocalChop, getLastKyutaiFallback, transcribeHum } from '../lib/kyutaiClient';
  import { createMicRecorder, type MicRecorder } from '../lib/micRecorder';
  import { midiToNoteName, PRESETS } from '../lib/presets';
  import type {
    EngineMode,
    NoteEvent,
    PresetId,
    StemId,
    SynthParams,
    TelemetrySnapshot,
    TrackPattern,
    VocalSlice
  } from '../lib/types';

  type KnobParam = 'bpm' | 'quantize' | 'rvqCrush' | 'space';

  const INITIAL_PRESET_ID: PresetId = 'hum-bass';
  const STEMS: readonly StemId[] = ['bass', 'keys', 'vox', 'perc'];
  const MAX_UNDO_STEPS = 20;

  const PRESET_VOICES: Record<PresetId, string> = {
    'hum-bass': 'tenor',
    'vox-chop': 'alto',
    'dub-keys': 'deep'
  };

  const LOOP_QUICK_RANGES: ReadonlyArray<{ label: string; start: number; end: number }> = [
    { label: 'ALL', start: 0, end: 64 },
    { label: 'B1', start: 0, end: 16 },
    { label: 'B2', start: 16, end: 32 },
    { label: 'B3', start: 32, end: 48 },
    { label: 'B4', start: 48, end: 64 }
  ];

  const VOX_PAD_MIDIS = [60, 63, 65, 67] as const;

  function cloneNotes(list: NoteEvent[]): NoteEvent[] {
    return list.map((n) => ({ ...n }));
  }

  function clonePattern(pattern: TrackPattern): TrackPattern {
    return {
      ...pattern,
      notes: cloneNotes(pattern.notes)
    };
  }

  function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
  }

  function sortNotes(list: NoteEvent[]): NoteEvent[] {
    return [...list].sort((a, b) => a.step - b.step || a.stem.localeCompare(b.stem) || a.midi - b.midi);
  }

  function toEngineParams(ui: SynthParams): Partial<SynthParams> {
    const quantizeNorm = clamp((100 - ui.quantize) / 100, 0, 1) * 0.4;
    return {
      bpm: ui.bpm,
      quantize: quantizeNorm,
      rvqCrush: clamp(ui.rvqCrush / 100, 0, 1),
      space: clamp(ui.space / 100, 0, 1),
      metronome: ui.metronome,
      stemsMuted: { ...ui.stemsMuted },
      stemsSolo: { ...ui.stemsSolo },
      keyMode: ui.keyMode
    };
  }

  let activePresetId = $state<PresetId>(INITIAL_PRESET_ID);
  let patterns = $state<Record<PresetId, TrackPattern>>({
    'hum-bass': clonePattern(PRESETS['hum-bass']),
    'vox-chop': clonePattern(PRESETS['vox-chop']),
    'dub-keys': clonePattern(PRESETS['dub-keys'])
  });
  let undoStacks = $state<Record<PresetId, NoteEvent[][]>>({
    'hum-bass': [],
    'vox-chop': [],
    'dub-keys': []
  });

  let engineMode = $state<EngineMode>('local');
  let params = $state<SynthParams>({
    bpm: PRESETS[INITIAL_PRESET_ID].bpm,
    quantize: 75,
    rvqCrush: 0,
    space: 30,
    metronome: false,
    stemsMuted: { bass: false, keys: false, vox: false, perc: false },
    stemsSolo: { bass: false, keys: false, vox: false, perc: false },
    keyMode: 'synth'
  });

  let isPlaying = $state(false);
  let isRecording = $state(false);
  let isOverdub = $state(false);
  let loopStartStep = $state(0);
  let loopEndStep = $state(64);
  let selectedStem = $state<StemId>('bass');
  let countInBeat = $state(0);
  let recordProgress = $state(0);
  let statusText = $state('SYSTEM READY');

  let activeNotes = $state<Set<string>>(new Set());
  let activePads = $state<Set<number>>(new Set());
  let vocalSlices = $state<VocalSlice[]>([]);
  let voxPhrase = $state(PRESETS[INITIAL_PRESET_ID].voxPhrase);
  let isGeneratingVox = $state(false);

  let telemetry = $state.raw<TelemetrySnapshot>({
    rms: 0,
    waveform: new Float32Array(0),
    activeStep: 0,
    activeBar: 0,
    activeMidi: null,
    activeNoteLabel: '',
    rvqLevels: new Array(RVQ_LAYER_COUNT).fill(0),
    hexTokens: [],
    rvqActiveLayers: RVQ_LAYER_COUNT,
    isRecording: false,
    countInBeat: 0,
    recordProgress: 0,
    isPlaying: false,
    loopStartStep: 0,
    loopEndStep: 64
  });

  const activePattern = $derived(patterns[activePresetId]);
  const activePresetCode = $derived(`${activePattern.code} // ${activePattern.name}`);
  const activeUndoStack = $derived(undoStacks[activePresetId]);

  const effectiveStemsMuted = $derived.by<Record<StemId, boolean>>(() => {
    const anySolo = STEMS.some((stem) => params.stemsSolo[stem]);
    if (!anySolo) return params.stemsMuted;
    return {
      bass: !params.stemsSolo.bass,
      keys: !params.stemsSolo.keys,
      vox: !params.stemsSolo.vox,
      perc: !params.stemsSolo.perc
    };
  });

  let engine: KyutaiAudioEngine | null = null;
  let mic: MicRecorder | null = null;
  let audioReady = false;
  let startPromise: Promise<boolean> | null = null;
  let wantPlaying = false;
  let recRunId = 0;
  let voxGenSeq = 0;
  let noteIdSeq = 0;
  let lastCoalesceKey = '';
  let lastCoalesceAt = 0;
  const padTimers = new Map<number, ReturnType<typeof setTimeout>>();

  function syncEnginePatternAndParams(): void {
    if (!engine) return;
    engine.loadPreset({ ...activePattern, bpm: params.bpm });
    engine.setParams(toEngineParams(params));
    engine.setLoopRange(loopStartStep, loopEndStep);
  }

  async function ensureAudioStarted(): Promise<boolean> {
    if (!engine) return false;
    if (audioReady) return true;
    if (!startPromise) {
      startPromise = (async () => {
        try {
          syncEnginePatternAndParams();
          await engine!.start();
          if (vocalSlices.length > 0) {
            engine!.setVocalSlices(vocalSlices);
          }
          audioReady = true;
          return true;
        } catch {
          startPromise = null;
          return false;
        }
      })();
    }
    return startPromise;
  }

  function playSwitchClick(): void {
    if (audioReady && engine) {
      engine.playClick();
      return;
    }
    void ensureAudioStarted().then((ok) => {
      if (ok) engine?.playClick();
    });
  }

  function flashPad(index: number): void {
    const prev = padTimers.get(index);
    if (prev) clearTimeout(prev);
    const next = new Set(activePads);
    next.add(index);
    activePads = next;

    const timer = setTimeout(() => {
      padTimers.delete(index);
      const updated = new Set(activePads);
      updated.delete(index);
      activePads = updated;
    }, 170);
    padTimers.set(index, timer);
  }

  function pushUndo(notesToSave: NoteEvent[], coalesceKey = ''): void {
    const now = performance.now();
    if (coalesceKey && coalesceKey === lastCoalesceKey && now - lastCoalesceAt < 450) {
      lastCoalesceAt = now;
      return;
    }
    lastCoalesceKey = coalesceKey;
    lastCoalesceAt = now;

    const stack = undoStacks[activePresetId];
    const nextStack = [...stack, cloneNotes(notesToSave)].slice(-MAX_UNDO_STEPS);
    undoStacks = { ...undoStacks, [activePresetId]: nextStack };
  }

  function applyActiveNotes(nextNotes: NoteEvent[], recordUndo = true, coalesceKey = ''): void {
    const current = patterns[activePresetId];
    if (recordUndo) {
      pushUndo(current.notes, coalesceKey);
    }
    const sorted = sortNotes(nextNotes);
    patterns = {
      ...patterns,
      [activePresetId]: {
        ...current,
        notes: sorted
      }
    };
    engine?.setNotes(sorted);
  }

  function handleSeekStep(step: number): void {
    const clamped = clamp(Math.round(step), 0, 63);
    engine?.seekToStep(clamped);
    telemetry = {
      ...telemetry,
      activeStep: clamped,
      activeBar: Math.floor(clamped / 16)
    };
    statusText = `SEEK STEP ${String(clamped + 1).padStart(2, '0')}`;
  }

  function handleSetLoopRange(startStep: number, endStep: number): void {
    const start = clamp(Math.round(startStep), 0, 60);
    const end = clamp(Math.round(endStep), start + 4, 64);
    loopStartStep = start;
    loopEndStep = end;
    engine?.setLoopRange(start, end);
    const nextStep =
      telemetry.activeStep < start || telemetry.activeStep >= end ? start : telemetry.activeStep;
    telemetry = {
      ...telemetry,
      activeStep: nextStep,
      activeBar: Math.floor(nextStep / 16),
      loopStartStep: start,
      loopEndStep: end
    };
    statusText =
      start === 0 && end === 64 ? 'LOOP: ALL (4 BARS)' : `LOOP: S${start + 1}–S${end}`;
  }

  function handleToggleOrAddNote(
    step: number,
    stem: StemId,
    midi?: number,
    padIndex?: number
  ): void {
    selectedStem = stem;
    const safeStep = clamp(Math.round(step), 0, 63);
    const resolvedMidi =
      midi ?? (stem === 'bass' ? 33 : stem === 'perc' ? 36 : stem === 'vox' ? VOX_PAD_MIDIS[safeStep % 4] : 60);
    const noteName = midiToNoteName(resolvedMidi);
    const resolvedPad = stem === 'vox' ? (padIndex ?? safeStep % 4) : padIndex;
    const newNote: NoteEvent = {
      id: `ed-${Date.now()}-${++noteIdSeq}`,
      step: safeStep,
      note: noteName,
      midi: resolvedMidi,
      velocity: 0.85,
      durationSteps: stem === 'perc' ? 1 : 2,
      stem,
      ...(resolvedPad !== undefined ? { padIndex: resolvedPad } : {})
    };

    applyActiveNotes([...activePattern.notes, newNote], true);
    void ensureAudioStarted().then((ok) => {
      if (ok) engine?.auditionNote(newNote);
    });
    statusText = `ADD ${stem.toUpperCase()} ${stem === 'vox' ? `P${(resolvedPad ?? 0) + 1}` : noteName} @ S${safeStep + 1}`;
  }

  function handleDeleteNote(noteId: string): void {
    const target = activePattern.notes.find((n) => n.id === noteId);
    if (!target) return;
    selectedStem = target.stem;
    applyActiveNotes(
      activePattern.notes.filter((n) => n.id !== noteId),
      true
    );
    statusText = `DEL ${target.stem.toUpperCase()} ${target.note} @ S${Math.round(target.step) + 1}`;
  }

  function handleUpdateNote(noteId: string, patch: Partial<NoteEvent>): void {
    const target = activePattern.notes.find((n) => n.id === noteId);
    if (!target) return;
    selectedStem = target.stem;
    const nextMidi = patch.midi !== undefined ? clamp(Math.round(patch.midi), 12, 108) : target.midi;
    const nextNoteName = patch.midi !== undefined ? (patch.note ?? midiToNoteName(nextMidi)) : target.note;
    const nextStep = patch.step !== undefined ? clamp(Math.round(patch.step), 0, 63) : target.step;
    const nextDur =
      patch.durationSteps !== undefined
        ? clamp(Math.round(patch.durationSteps), 1, Math.min(8, 64 - nextStep))
        : target.durationSteps;

    if (nextMidi === target.midi && nextStep === target.step && nextDur === target.durationSteps) {
      return;
    }

    const updated: NoteEvent = {
      ...target,
      ...patch,
      step: nextStep,
      midi: nextMidi,
      note: nextNoteName,
      durationSteps: nextDur
    };

    applyActiveNotes(
      activePattern.notes.map((n) => (n.id === noteId ? updated : n)),
      true,
      `upd:${noteId}`
    );

    if (patch.midi !== undefined && patch.midi !== target.midi) {
      void ensureAudioStarted().then((ok) => {
        if (ok) engine?.auditionNote(updated);
      });
      statusText = `PITCH ${target.stem.toUpperCase()} ${updated.note}`;
    } else if (patch.step !== undefined && patch.step !== target.step) {
      statusText = `MOVE ${target.stem.toUpperCase()} -> S${updated.step + 1}`;
    } else if (patch.durationSteps !== undefined) {
      statusText = `DUR ${target.stem.toUpperCase()} ${updated.durationSteps} STP`;
    }
  }

  function handleSelectStem(stem: StemId): void {
    selectedStem = stem;
    statusText = `TRACK: ${stem.toUpperCase()}`;
  }

  function handleUndo(): void {
    const stack = undoStacks[activePresetId];
    if (stack.length === 0) return;
    const prevNotes = stack[stack.length - 1];
    undoStacks = {
      ...undoStacks,
      [activePresetId]: stack.slice(0, -1)
    };
    lastCoalesceKey = '';
    applyActiveNotes(prevNotes, false);
    statusText = 'UNDO APPLIED';
  }

  function handleClearStem(): void {
    const stemNotes = activePattern.notes.filter((n) => n.stem === selectedStem);
    if (stemNotes.length === 0) {
      statusText = `${selectedStem.toUpperCase()} ALREADY EMPTY`;
      return;
    }
    applyActiveNotes(
      activePattern.notes.filter((n) => n.stem !== selectedStem),
      true
    );
    statusText = `CLEARED ${selectedStem.toUpperCase()} STEM`;
  }

  function handleResetPreset(): void {
    const factory = PRESETS[activePresetId];
    applyActiveNotes(cloneNotes(factory.notes), true);
    handleSetLoopRange(0, 64);
    statusText = `RESET ${factory.code}: ${factory.name}`;
  }

  function handleToggleOverdub(): void {
    isOverdub = !isOverdub;
    statusText = isOverdub ? 'OVERDUB ARMED' : 'OVERDUB OFF';
  }

  async function refreshVocalChops(
    phrase: string,
    voicePreset: string,
    mode: EngineMode,
    previewFirst: boolean
  ): Promise<void> {
    const seq = ++voxGenSeq;
    isGeneratingVox = true;
    try {
      const slices = await generateVocalChop(phrase, voicePreset, mode);
      if (seq !== voxGenSeq) return;
      const fallback = mode === 'live' ? getLastKyutaiFallback() : null;
      vocalSlices = slices;
      if (audioReady && engine) {
        engine.setVocalSlices(slices);
        if (previewFirst) {
          flashPad(0);
          engine.triggerPad(0, 0.9);
        }
      } else if (previewFirst) {
        const ok = await ensureAudioStarted();
        if (ok && seq === voxGenSeq && engine) {
          engine.setVocalSlices(slices);
          flashPad(0);
          engine.triggerPad(0, 0.9);
        }
      }
      if (previewFirst) {
        statusText = fallback
          ? 'POCKET VOX OFFLINE — LOCAL SYNTH USED'
          : `VOX: ${slices.map((s) => s.label).join(' ').toUpperCase()}`;
      } else if (fallback) {
        statusText = 'POCKET VOX OFFLINE — LOCAL SYNTH USED';
      }
    } catch (err) {
      if (seq !== voxGenSeq) return;
      if (previewFirst) {
        statusText = err instanceof Error ? err.message.toUpperCase().slice(0, 32) : 'VOX GEN ERROR';
      }
    } finally {
      if (seq === voxGenSeq) {
        isGeneratingVox = false;
      }
    }
  }

  async function handlePlayStop(): Promise<void> {
    if (isPlaying) {
      wantPlaying = false;
      isPlaying = false;
      engine?.pause();
      statusText = 'TRANSPORT PAUSED';
      return;
    }

    wantPlaying = true;
    const ok = await ensureAudioStarted();
    if (!ok || !engine) {
      wantPlaying = false;
      statusText = 'AUDIO UNLOCK FAILED';
      return;
    }

    if (wantPlaying) {
      if (vocalSlices.length > 0 && engine.getVocalSlices().length === 0) {
        engine.setVocalSlices(vocalSlices);
      }
      engine.play();
      isPlaying = true;
      statusText = `PLAYING ${activePattern.code}: ${activePattern.name}`;
    }
  }

  function cancelRecording(reason = 'REC CANCELLED'): void {
    recRunId++;
    mic?.cancel();
    isRecording = false;
    countInBeat = 0;
    recordProgress = 0;
    engine?.setRecordingState({ isRecording: false, countInBeat: 0, recordProgress: 0 });
    statusText = reason;
  }

  function mergeTranscribedNotes(existing: NoteEvent[], incoming: NoteEvent[]): NoteEvent[] {
    const incomingStems = new Set(incoming.map((n) => n.stem));
    const kept = existing.filter((n) => !incomingStems.has(n.stem));
    const normalized = incoming.map((n, idx) => ({
      ...n,
      id: n.id || `rec-${Date.now()}-${idx}`,
      step: clamp(Math.round(n.step), 0, 63),
      durationSteps: Math.max(1, Math.min(64 - clamp(Math.round(n.step), 0, 63), Math.round(n.durationSteps || 1)))
    }));
    return sortNotes([...kept, ...normalized]);
  }

  async function handleRec(): Promise<void> {
    if (isRecording) {
      cancelRecording('REC CANCELLED');
      return;
    }
    if (!mic) return;

    if (isPlaying) {
      wantPlaying = false;
      isPlaying = false;
      engine?.pause();
    }

    const runId = ++recRunId;
    isRecording = true;
    countInBeat = 0;
    recordProgress = 0;
    statusText = 'ARMING MIC…';
    engine?.setRecordingState({ isRecording: true, countInBeat: 0, recordProgress: 0 });

    try {
      await mic.requestMic();
      if (runId !== recRunId) return;

      statusText = 'COUNT-IN 1..4';
      const blob = await mic.beginSession(params.bpm);
      if (runId !== recRunId) return;

      isRecording = false;
      countInBeat = 0;
      recordProgress = 0;
      engine?.setRecordingState({ isRecording: false, countInBeat: 0, recordProgress: 0 });
      statusText = engineMode === 'live' ? 'MUSCRIPTOR TRANSCRIBING…' : 'TRANSCRIBING HUM…';

      const result = await transcribeHum(blob, engineMode, params.bpm);
      if (runId !== recRunId) return;

      if (result.notes.length > 0) {
        const current = patterns[activePresetId];
        const mergedNotes = mergeTranscribedNotes(current.notes, result.notes);
        applyActiveNotes(mergedNotes, true);
        const tag =
          result.source === 'live-api' ? 'LIVE' : result.source === 'local-fallback' ? 'API OFFLINE — LOCAL' : 'LOCAL';
        statusText = `REC +${result.notes.length} NOTES (${tag})`;
      } else {
        statusText = result.source === 'local-fallback' ? 'API OFFLINE — NO NOTES' : 'NO PITCH DETECTED';
      }
    } catch (err) {
      if (runId !== recRunId) return;
      isRecording = false;
      countInBeat = 0;
      recordProgress = 0;
      engine?.setRecordingState({ isRecording: false, countInBeat: 0, recordProgress: 0 });
      const msg = err instanceof Error ? err.message : 'MIC ERROR';
      statusText = msg.toUpperCase().slice(0, 32);
    }
  }

  function handleToggleMetronome(): void {
    params = { ...params, metronome: !params.metronome };
    engine?.setParams(toEngineParams(params));
    statusText = `METRONOME ${params.metronome ? 'ON' : 'OFF'}`;
  }

  function handleSelectPreset(presetId: PresetId): void {
    if (isRecording) {
      cancelRecording('REC CANCELLED');
    }
    activePresetId = presetId;
    const selected = patterns[presetId];
    params = { ...params, bpm: selected.bpm };
    voxPhrase = selected.voxPhrase;
    loopStartStep = 0;
    loopEndStep = 64;
    lastCoalesceKey = '';

    if (engine) {
      engine.loadPreset(selected);
      engine.setParams(toEngineParams(params));
      engine.setLoopRange(0, 64);
    }

    statusText = `PRESET ${selected.code}: ${selected.name}`;
    void refreshVocalChops(selected.voxPhrase, PRESET_VOICES[presetId], engineMode, false);
  }

  function handleToggleEngineMode(): void {
    engineMode = engineMode === 'local' ? 'live' : 'local';
    statusText =
      engineMode === 'live'
        ? 'MODE: LIVE KYUTAI API (NEEDS SELF-HOSTED BACKEND)'
        : 'MODE: LOCAL DSP (NO BACKEND NEEDED)';
  }

  function handleChangeParam(param: KnobParam, value: number): void {
    params = { ...params, [param]: value };
    engine?.setParams(toEngineParams(params));
  }

  function handleToggleMute(stem: StemId): void {
    selectedStem = stem;
    const nextMuted = !params.stemsMuted[stem];
    params = {
      ...params,
      stemsMuted: { ...params.stemsMuted, [stem]: nextMuted }
    };
    engine?.setParams(toEngineParams(params));
    statusText = `${stem.toUpperCase()} ${nextMuted ? 'MUTED' : 'ACTIVE'}`;
  }

  function handleToggleSolo(stem: StemId): void {
    selectedStem = stem;
    const nextSolo = !params.stemsSolo[stem];
    params = {
      ...params,
      stemsSolo: { ...params.stemsSolo, [stem]: nextSolo }
    };
    engine?.setParams(toEngineParams(params));
    statusText = `${stem.toUpperCase()} SOLO ${nextSolo ? 'ON' : 'OFF'}`;
  }

  function overdubNoteAtCurrentStep(stem: StemId, midi: number, label: string, padIndex?: number): void {
    if (!isOverdub || !isPlaying || !engine) return;
    const snap = engine.getTelemetrySnapshot();
    const step = clamp(Math.round(snap.activeStep), loopStartStep, loopEndStep - 1);
    const exists = activePattern.notes.some(
      (n) =>
        n.stem === stem &&
        Math.round(n.step) === step &&
        (stem === 'vox' ? n.padIndex === padIndex : n.midi === midi)
    );
    if (exists) return;

    const noteEvent: NoteEvent = {
      id: `odub-${Date.now()}-${++noteIdSeq}`,
      step,
      note: label,
      midi,
      velocity: 0.85,
      durationSteps: 2,
      stem,
      ...(padIndex !== undefined ? { padIndex } : {})
    };
    selectedStem = stem;
    applyActiveNotes([...activePattern.notes, noteEvent], true);
    statusText = `ODUB ${stem.toUpperCase()} ${stem === 'vox' ? `P${(padIndex ?? 0) + 1}` : label} @ S${step + 1}`;
  }

  async function handleKeyDown(note: string, midi: number): Promise<void> {
    const next = new Set(activeNotes);
    next.add(note);
    activeNotes = next;

    const ok = await ensureAudioStarted();
    if (!ok || !engine) return;
    if (activeNotes.has(note)) {
      engine.playNote(midi, 0.85, '4n');
      if (isOverdub && isPlaying) {
        if (params.keyMode === 'chop') {
          const sliceIdx = Math.min(3, Math.max(0, Math.floor((midi - 36) / 12)));
          overdubNoteAtCurrentStep('vox', VOX_PAD_MIDIS[sliceIdx], note, sliceIdx);
        } else {
          overdubNoteAtCurrentStep('keys', midi, note);
        }
      }
    }
  }

  function handleKeyUp(note: string): void {
    if (!activeNotes.has(note)) return;
    const next = new Set(activeNotes);
    next.delete(note);
    activeNotes = next;
  }

  async function handlePadTrigger(index: number): Promise<void> {
    flashPad(index);
    const ok = await ensureAudioStarted();
    if (!ok || !engine) return;
    engine.triggerPad(index, 0.9);
    if (isOverdub && isPlaying) {
      const padIdx = ((Math.round(index) % 4) + 4) % 4;
      const midi = VOX_PAD_MIDIS[padIdx];
      overdubNoteAtCurrentStep('vox', midi, midiToNoteName(midi), padIdx);
    }
  }

  function handleToggleKeyMode(): void {
    const nextMode = params.keyMode === 'synth' ? 'chop' : 'synth';
    params = { ...params, keyMode: nextMode };
    engine?.setKeyMode(nextMode);
    statusText = `KEYBED: ${nextMode.toUpperCase()}`;
  }

  function handleSubmitVoxPhrase(phrase: string): void {
    voxPhrase = phrase;
    patterns = {
      ...patterns,
      [activePresetId]: {
        ...patterns[activePresetId],
        voxPhrase: phrase
      }
    };
    statusText = 'GEN POCKET VOX…';
    void refreshVocalChops(phrase, PRESET_VOICES[activePresetId], engineMode, true);
  }

  $effect(() => {
    const audio = createAudioEngine({ mode: 'local' });
    const recorder = createMicRecorder();
    engine = audio;
    mic = recorder;

    const initial = untrack(() => ({
      pattern: patterns[activePresetId],
      synthParams: params,
      voice: PRESET_VOICES[activePresetId]
    }));

    audio.loadPreset(initial.pattern);
    audio.setParams(toEngineParams(initial.synthParams));

    recorder.onCountIn((beat) => {
      if (!isRecording) return;
      countInBeat = beat;
      audio.setRecordingState({ isRecording: true, countInBeat: beat, recordProgress });
      statusText = `COUNT-IN ${beat}/4`;
    });

    recorder.onProgress((progress) => {
      if (!isRecording) return;
      countInBeat = 0;
      recordProgress = progress;
      audio.setRecordingState({ isRecording: true, countInBeat: 0, recordProgress: progress });
      const bar = Math.min(4, Math.floor(progress * 4) + 1);
      statusText = `CAPTURING BAR ${bar}/4`;
    });

    // Generate initial vocal chops immediately via OfflineAudioContext
    void refreshVocalChops(initial.pattern.voxPhrase, initial.voice, 'local', false);

    // Unlock Tone/WebAudio on first user gesture
    function unlockOnGesture(): void {
      void ensureAudioStarted().then((ok) => {
        if (ok) {
          window.removeEventListener('pointerdown', unlockOnGesture, true);
          window.removeEventListener('keydown', unlockOnGesture, true);
          window.removeEventListener('click', unlockOnGesture, true);
        }
      });
    }

    function isTypingTarget(target: EventTarget | null): boolean {
      return (
        target instanceof HTMLElement &&
        !!target.closest('input, textarea, select, [contenteditable="true"]')
      );
    }

    function handleGlobalKeyDown(event: KeyboardEvent): void {
      if (
        event.code !== 'Space' ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isTypingTarget(event.target)
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      playSwitchClick();
      void handlePlayStop();
    }

    window.addEventListener('pointerdown', unlockOnGesture, true);
    window.addEventListener('keydown', unlockOnGesture, true);
    window.addEventListener('click', unlockOnGesture, true);
    window.addEventListener('keydown', handleGlobalKeyDown, true);

    let rafId = 0;
    let mounted = true;
    const bandWeights = [1.0, 0.92, 0.84, 0.76, 0.68, 0.6, 0.52, 0.45];

    const syncTelemetry = (nowMs: number) => {
      if (!mounted) return;
      const snap = audio.getTelemetrySnapshot();
      const rvqActiveLayers = Math.max(
        1,
        Math.min(RVQ_LAYER_COUNT, Math.round(8 - (params.rvqCrush / 100) * 7))
      );

      let rms = snap.rms;
      let waveform = snap.waveform;
      if (isRecording) {
        const micWave = recorder.getWaveform();
        if (micWave.length > 0) waveform = micWave;
        rms = recorder.getLevel();
      }

      const normRms = clamp(rms * 2.4, 0, 1);
      const rvqLevels = new Array<number>(RVQ_LAYER_COUNT);
      for (let i = 0; i < RVQ_LAYER_COUNT; i++) {
        const engineLevel = clamp((snap.rvqLevels[i] ?? 0) * 3.2, 0, 1);
        if (i < rvqActiveLayers) {
          const harmonicShimmer = 0.78 + 0.22 * Math.sin(nowMs * 0.008 + i * 1.15);
          const projected = normRms * bandWeights[i] * harmonicShimmer;
          rvqLevels[i] = Math.max(engineLevel, projected);
        } else {
          rvqLevels[i] = engineLevel * 0.2;
        }
      }

      const energyByte = Math.round(clamp(rms * 255, 0, 255));
      const baseHex = snap.hexTokens.length > 0
        ? snap.hexTokens
        : [
            snap.activeStep.toString(16).padStart(2, '0'),
            snap.activeBar.toString(16).padStart(2, '0'),
            (snap.activeMidi ?? 0).toString(16).padStart(2, '0'),
            rvqActiveLayers.toString(16).padStart(2, '0')
          ];
      const hexTokens = [
        ...baseHex,
        energyByte.toString(16).padStart(2, '0'),
        Math.round(params.space * 2.55).toString(16).padStart(2, '0')
      ].map((tok) => tok.toUpperCase());

      telemetry = {
        ...snap,
        rms,
        waveform,
        rvqLevels,
        hexTokens,
        rvqActiveLayers,
        isRecording,
        countInBeat,
        recordProgress,
        isPlaying: snap.isPlaying || isPlaying,
        loopStartStep,
        loopEndStep
      };

      rafId = requestAnimationFrame(syncTelemetry);
    };

    rafId = requestAnimationFrame(syncTelemetry);

    return () => {
      mounted = false;
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointerdown', unlockOnGesture, true);
      window.removeEventListener('keydown', unlockOnGesture, true);
      window.removeEventListener('click', unlockOnGesture, true);
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
      for (const timer of padTimers.values()) clearTimeout(timer);
      padTimers.clear();
      recorder.dispose();
      audio.dispose();
      engine = null;
      mic = null;
    };
  });
</script>

<svelte:head>
  <title>KT-01 // Kyutai Neural Sampler</title>
</svelte:head>

<main
  class="flex min-h-dvh w-full items-center justify-center p-2 sm:p-4 md:h-dvh md:overflow-hidden"
>
  <section
    class="kt-chassis kt-noise kt-bevel-raised relative flex flex-col gap-2 rounded-[8px] bg-aluminum px-4 py-3.5 sm:px-5 sm:py-4"
    aria-label="KT-01 Kyutai Neural Sampler Workstation"
  >
    <!-- 4 Corner Hex Screws -->
    <span class="pointer-events-none absolute top-2 left-2 z-10" aria-hidden="true">
      <HexScrew size={12} />
    </span>
    <span class="pointer-events-none absolute top-2 right-2 z-10" aria-hidden="true">
      <HexScrew size={12} />
    </span>
    <span class="pointer-events-none absolute bottom-2 left-2 z-10" aria-hidden="true">
      <HexScrew size={12} />
    </span>
    <span class="pointer-events-none absolute bottom-2 right-2 z-10" aria-hidden="true">
      <HexScrew size={12} />
    </span>

    <!-- Zone A: Top Transport, Presets & Engine Mode -->
    <div class="relative z-[1] flex-none">
      <TopBar
        {isPlaying}
        {isRecording}
        {countInBeat}
        metronome={params.metronome}
        activePreset={activePresetId}
        {engineMode}
        {statusText}
        onRec={() => void handleRec()}
        onPlayStop={() => void handlePlayStop()}
        onToggleMetronome={handleToggleMetronome}
        onSelectPreset={handleSelectPreset}
        onToggleEngineMode={handleToggleEngineMode}
        onClickSound={playSwitchClick}
      />
    </div>

    <!-- Zone B: Interactive 1-Bit Dithered OLED Block Timeline -->
    <div class="oled-stage relative z-[1] flex-1">
      <OledViewport
        {telemetry}
        notes={activePattern.notes}
        bpm={params.bpm}
        quantize={params.quantize}
        rvqCrush={params.rvqCrush}
        stemsMuted={effectiveStemsMuted}
        {engineMode}
        {activePresetCode}
        {loopStartStep}
        {loopEndStep}
        {selectedStem}
        onSelectStem={(stem) => {
          playSwitchClick();
          handleSelectStem(stem);
        }}
        onSeekStep={handleSeekStep}
        onSetLoopRange={handleSetLoopRange}
        onToggleOrAddNote={handleToggleOrAddNote}
        onDeleteNote={handleDeleteNote}
        onUpdateNote={handleUpdateNote}
      />
    </div>

    <!-- Hardware Timeline Control Strip -->
    <div class="timeline-strip relative z-[1] flex-none" role="toolbar" aria-label="Timeline loop and edit controls">
      <div class="strip-group">
        <span class="strip-label">LOOP</span>
        <div class="loop-pills" role="group" aria-label="Loop range presets">
          {#each LOOP_QUICK_RANGES as rng}
            {@const isActive = loopStartStep === rng.start && loopEndStep === rng.end}
            <button
              type="button"
              class="micro-pill"
              class:active={isActive}
              aria-pressed={isActive}
              onclick={() => {
                playSwitchClick();
                handleSetLoopRange(rng.start, rng.end);
              }}
            >
              {rng.label}
            </button>
          {/each}
        </div>
      </div>

      <div class="strip-group strip-mid">
        <span class="strip-label">TRACK</span>
        <div class="loop-pills" role="group" aria-label="Active timeline track">
          {#each STEMS as stem}
            {@const isSelected = selectedStem === stem}
            <button
              type="button"
              class="micro-pill"
              class:active={isSelected}
              aria-pressed={isSelected}
              onclick={() => {
                playSwitchClick();
                handleSelectStem(stem);
              }}
            >
              {stem.toUpperCase()}
            </button>
          {/each}
        </div>

        <button
          type="button"
          class="micro-toggle"
          class:armed={isOverdub}
          aria-pressed={isOverdub}
          title="Overdub live keyboard & chop pad hits onto timeline"
          onclick={() => {
            playSwitchClick();
            handleToggleOverdub();
          }}
        >
          <span class="odub-led" class:lit={isOverdub} aria-hidden="true"></span>
          <span>OVERDUB</span>
        </button>

        <span class="strip-hint" aria-hidden="true">
          CLICK ADD/DEL · DRAG MOVE/EDGE · SHIFT PITCH/LOOP
        </span>
      </div>

      <div class="strip-group">
        <button
          type="button"
          class="micro-btn"
          disabled={activeUndoStack.length === 0}
          title="Undo last timeline edit"
          onclick={() => {
            playSwitchClick();
            handleUndo();
          }}
        >
          UNDO{#if activeUndoStack.length > 0}&nbsp;({activeUndoStack.length}){/if}
        </button>
        <button
          type="button"
          class="micro-btn"
          title={`Clear ${selectedStem.toUpperCase()} stem notes`}
          onclick={() => {
            playSwitchClick();
            handleClearStem();
          }}
        >
          CLR<span class="clr-stem">&nbsp;{selectedStem.toUpperCase()}</span>
        </button>
        <button
          type="button"
          class="micro-btn"
          title="Restore preset pattern notes and full loop"
          onclick={() => {
            playSwitchClick();
            handleResetPreset();
          }}
        >
          RESET
        </button>
      </div>
    </div>

    <!-- Zone C: Rotary Encoders & Stem Mixer -->
    <div class="relative z-[1] flex-none">
      <EncoderStrip
        {params}
        {selectedStem}
        onChangeParam={handleChangeParam}
        onToggleMute={handleToggleMute}
        onToggleSolo={handleToggleSolo}
        onClickSound={playSwitchClick}
      />
    </div>

    <!-- Zone D: 13-Key Keyboard, Chop Pads & Pocket Vox -->
    <div class="relative z-[1] flex-none">
      <KeyboardDeck
        keyMode={params.keyMode}
        {activeNotes}
        {activePads}
        {vocalSlices}
        {voxPhrase}
        {isGeneratingVox}
        onKeyDown={(note, midi) => void handleKeyDown(note, midi)}
        onKeyUp={handleKeyUp}
        onPadTrigger={(index) => void handlePadTrigger(index)}
        onToggleKeyMode={handleToggleKeyMode}
        onSubmitVoxPhrase={handleSubmitVoxPhrase}
        onClickSound={playSwitchClick}
      />
    </div>
  </section>
</main>

<style>
  .kt-chassis {
    width: 100%;
    max-width: 100%;
    border: 1px solid rgb(28 28 30 / 0.22);
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.34) 0%, transparent 18%, rgb(28 28 30 / 0.03) 100%),
      var(--kt-aluminum);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.85),
      inset 0 -2px 0 rgb(28 28 30 / 0.18),
      0 1px 2px rgb(28 28 30 / 0.16),
      0 14px 28px -10px rgb(28 28 30 / 0.28),
      0 34px 68px -18px rgb(28 28 30 / 0.42);
  }

  @media (min-width: 1024px) {
    .kt-chassis {
      width: clamp(940px, 80vw, 1560px);
      height: clamp(580px, 80dvh, 880px);
      max-height: calc(100dvh - 1.5rem);
    }
  }

  .oled-stage {
    flex: 1 1 0%;
    min-height: 196px;
    display: flex;
    flex-direction: column;
  }

  .timeline-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    height: 32px;
    padding: 0 12px;
    border: 1px solid var(--kt-hairline);
    border-radius: 4px;
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.36), rgb(28 28 30 / 0.025)),
      var(--kt-aluminum);
    box-shadow:
      inset 0 1px 0 var(--kt-edge-light),
      inset 0 -1px 0 var(--kt-edge-dark);
    font-family: var(--kt-font-mono);
    user-select: none;
  }

  .strip-group {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }

  .strip-mid {
    flex: 1 1 auto;
    min-width: 0;
    justify-content: center;
    gap: 8px;
  }

  .strip-label {
    color: rgb(28 28 30 / 0.5);
    font-size: 8.5px;
    font-weight: 700;
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }

  .strip-hint {
    overflow: hidden;
    color: rgb(28 28 30 / 0.38);
    font-size: 8px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .loop-pills {
    display: inline-flex;
    overflow: hidden;
    border: 1px solid rgb(28 28 30 / 0.22);
    border-radius: 3px;
    box-shadow:
      inset 0 1px 0 var(--kt-edge-light),
      inset 0 -1px 0 var(--kt-edge-dark);
  }

  .micro-pill,
  .micro-toggle,
  .micro-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 21px;
    padding: 0 7px;
    border: 0;
    background: linear-gradient(180deg, rgb(255 255 255 / 0.44), transparent 62%), var(--kt-aluminum);
    color: rgb(28 28 30 / 0.76);
    font-family: var(--kt-font-mono);
    font-size: 8.5px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    cursor: pointer;
    white-space: nowrap;
    transition:
      background-color 130ms var(--kt-ease-out),
      color 130ms var(--kt-ease-out),
      transform var(--kt-press-duration) var(--kt-ease-out);
  }

  .micro-pill {
    border-right: 1px solid var(--kt-hairline);
  }

  .micro-pill:last-child {
    border-right: 0;
  }

  .micro-pill.active {
    background: var(--kt-charcoal);
    color: var(--kt-cream);
  }

  .micro-toggle,
  .micro-btn {
    border: 1px solid var(--kt-hairline);
    border-radius: 3px;
    box-shadow:
      inset 0 1px 0 var(--kt-edge-light),
      inset 0 -1px 0 var(--kt-edge-dark),
      0 1px 1px rgb(28 28 30 / 0.08);
  }

  .micro-toggle.armed {
    border-color: rgb(28 28 30 / 0.65);
    background: var(--kt-charcoal);
    color: var(--kt-cream);
    box-shadow: inset 0 1px 3px rgb(0 0 0 / 0.5);
  }

  @media (hover: hover) and (pointer: fine) {
    .micro-btn:hover:not(:disabled),
    .micro-toggle:not(.armed):hover,
    .micro-pill:not(.active):hover {
      background: var(--kt-cream);
      color: var(--kt-charcoal);
    }
  }

  .micro-btn:active:not(:disabled),
  .micro-toggle:active,
  .micro-pill:active {
    transform: translateY(1px) scale(0.98);
  }

  .micro-btn:disabled {
    cursor: not-allowed;
    opacity: 0.36;
  }

  .odub-led {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: rgb(28 28 30 / 0.25);
  }

  .odub-led.lit {
    background: var(--kt-signal);
    box-shadow: 0 0 5px rgb(255 77 0 / 0.9);
  }

  @media (max-width: 1220px) {
    .strip-hint {
      display: none;
    }
  }

  /* Narrow layouts: reflow the strip into two rows instead of letting
     .strip-mid collapse and overlap its neighbours. Desktop (>=1220px)
     stays pixel-identical — these rules only apply below 900px. */
  @media (max-width: 900px) {
    .timeline-strip {
      flex-wrap: wrap;
      align-content: center;
      height: auto;
      min-height: 32px;
      gap: 5px 10px;
      padding: 3px 10px;
    }

    /* Row 2: TRACK selector + OVERDUB on their own full-width row. */
    .strip-mid {
      order: 1;
      flex: 1 1 100%;
      justify-content: space-between;
    }

    .strip-group {
      gap: 5px;
    }

    .micro-pill,
    .micro-toggle,
    .micro-btn {
      padding: 0 6px;
    }
  }

  /* Phone widths down to ~360px: tighten pill padding and drop the CLR
     stem suffix so LOOP and UNDO/CLR/RESET share the first row.
     Anything that still does not fit wraps — never overlaps. */
  @media (max-width: 480px) {
    .timeline-strip {
      gap: 5px 8px;
      padding: 3px 8px;
    }

    .micro-pill,
    .micro-toggle,
    .micro-btn {
      padding: 0 4px;
    }

    .clr-stem {
      display: none;
    }
  }
</style>
