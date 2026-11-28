<script lang="ts">
  import type { KeyMode, VocalSlice } from '../types';

  interface Props {
    keyMode: KeyMode;
    activeNotes: Set<string>;
    activePads: Set<number>;
    vocalSlices: VocalSlice[];
    voxPhrase: string;
    isGeneratingVox: boolean;
    onKeyDown: (note: string, midi: number) => void;
    onKeyUp: (note: string) => void;
    onPadTrigger: (index: number) => void;
    onToggleKeyMode: () => void;
    onSubmitVoxPhrase: (phrase: string) => void;
    onClickSound: () => void;
  }

  let {
    keyMode,
    activeNotes,
    activePads,
    vocalSlices,
    voxPhrase,
    isGeneratingVox,
    onKeyDown,
    onKeyUp,
    onPadTrigger,
    onToggleKeyMode,
    onSubmitVoxPhrase,
    onClickSound
  }: Props = $props();

  const whiteKeys = [
    { note: 'C4', midi: 60, legend: 'A' },
    { note: 'D4', midi: 62, legend: 'S' },
    { note: 'E4', midi: 64, legend: 'D' },
    { note: 'F4', midi: 65, legend: 'F' },
    { note: 'G4', midi: 67, legend: 'G' },
    { note: 'A4', midi: 69, legend: 'H' },
    { note: 'B4', midi: 71, legend: 'J' },
    { note: 'C5', midi: 72, legend: 'K' }
  ];

  const blackKeys = [
    { note: 'C#4', midi: 61, legend: 'W', boundary: 1 },
    { note: 'D#4', midi: 63, legend: 'E', boundary: 2 },
    { note: 'F#4', midi: 66, legend: 'T', boundary: 4 },
    { note: 'G#4', midi: 68, legend: 'Y', boundary: 5 },
    { note: 'A#4', midi: 70, legend: 'U', boundary: 6 }
  ];

  const padKeys = ['Z', 'X', 'C', 'V'];

  const noteByCode = new Map<string, { note: string; midi: number }>();
  for (const key of [...whiteKeys, ...blackKeys]) {
    noteByCode.set(`Key${key.legend}`, { note: key.note, midi: key.midi });
  }

  const padByCode = new Map<string, number>([
    ['KeyZ', 0],
    ['KeyX', 1],
    ['KeyC', 2],
    ['KeyV', 3]
  ]);

  const heldNotes = new Set<string>();
  const pointerNotes = new Set<string>();

  let draft = $state('');
  let error = $state('');
  let lastPhrase = '';

  $effect(() => {
    if (voxPhrase !== lastPhrase) {
      draft = voxPhrase;
      lastPhrase = voxPhrase;
    }
  });

  $effect(() => {
    function isTypingTarget(target: EventTarget | null): boolean {
      return (
        target instanceof HTMLElement &&
        !!target.closest('input, textarea, select, [contenteditable="true"]')
      );
    }

    function handleWindowKeyDown(event: KeyboardEvent) {
      if (
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isTypingTarget(event.target)
      ) {
        return;
      }

      const note = noteByCode.get(event.code);
      if (note) {
        event.preventDefault();
        if (heldNotes.has(note.note)) return;
        heldNotes.add(note.note);
        onClickSound();
        onKeyDown(note.note, note.midi);
        return;
      }

      const padIndex = padByCode.get(event.code);
      if (padIndex !== undefined) {
        event.preventDefault();
        onClickSound();
        onPadTrigger(padIndex);
      }
    }

    function handleWindowKeyUp(event: KeyboardEvent) {
      const note = noteByCode.get(event.code);
      if (!note || !heldNotes.has(note.note)) return;
      heldNotes.delete(note.note);
      onKeyUp(note.note);
    }

    function releaseHeldNotes() {
      for (const note of heldNotes) onKeyUp(note);
      heldNotes.clear();
    }

    window.addEventListener('keydown', handleWindowKeyDown);
    window.addEventListener('keyup', handleWindowKeyUp);
    window.addEventListener('blur', releaseHeldNotes);

    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown);
      window.removeEventListener('keyup', handleWindowKeyUp);
      window.removeEventListener('blur', releaseHeldNotes);
    };
  });

  const wordCount = $derived(draft.trim() ? draft.trim().split(/\s+/).length : 0);

  const lcdStatus = $derived(
    isGeneratingVox
      ? 'GENERATING…'
      : error
        ? error
        : wordCount === 0
          ? '2–4 WORDS'
          : `${wordCount} WORD${wordCount === 1 ? '' : 'S'}`
  );

  function pressNote(note: string, midi: number) {
    if (pointerNotes.has(note)) return;
    pointerNotes.add(note);
    onClickSound();
    onKeyDown(note, midi);
  }

  function releaseNote(note: string) {
    if (!pointerNotes.has(note)) return;
    pointerNotes.delete(note);
    onKeyUp(note);
  }

  function handlePointerDown(event: PointerEvent, note: string, midi: number) {
    if (event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    pressNote(note, midi);
  }

  function handlePointerUp(event: PointerEvent, note: string) {
    releaseNote(note);
    const key = event.currentTarget as HTMLElement;
    if (key.hasPointerCapture(event.pointerId)) {
      key.releasePointerCapture(event.pointerId);
    }
  }

  function handleKeyButtonDown(event: KeyboardEvent, note: string, midi: number) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (!event.repeat) pressNote(note, midi);
  }

  function handleKeyButtonUp(event: KeyboardEvent, note: string) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    releaseNote(note);
  }

  function triggerPad(index: number) {
    onClickSound();
    onPadTrigger(index);
  }

  function setKeyMode(mode: KeyMode) {
    if (keyMode === mode) return;
    onClickSound();
    onToggleKeyMode();
  }

  function submitPhrase(event: SubmitEvent) {
    event.preventDefault();
    if (isGeneratingVox) return;

    const phrase = draft.trim().replace(/\s+/g, ' ');
    const count = phrase ? phrase.split(' ').length : 0;
    if (count < 2 || count > 4) {
      error = '2–4 WORDS';
      return;
    }

    error = '';
    onClickSound();
    onSubmitVoxPhrase(phrase);
  }
</script>

<section class="deck" aria-label="Keybed and vocal chops">
  <div class="keyboard-area">
    <div class="deck-head">
      <div class="mode-switch" role="group" aria-label="Keyboard mode">
        <button
          type="button"
          class="mode-btn"
          class:active={keyMode === 'synth'}
          aria-pressed={keyMode === 'synth'}
          onclick={() => setKeyMode('synth')}
        >
          synth
        </button>
        <button
          type="button"
          class="mode-btn"
          class:active={keyMode === 'chop'}
          aria-pressed={keyMode === 'chop'}
          onclick={() => setKeyMode('chop')}
        >
          chop
        </button>
      </div>
      <span class="range-label">c4 – c5</span>
    </div>

    <div class="keybed" role="group" aria-label="13-key mini keyboard">
      <div class="keybed-inner">
        <div class="white-keys">
          {#each whiteKeys as key}
            <button
              type="button"
              class="white-key"
              class:active={activeNotes.has(key.note)}
              aria-label={`${key.note}, keyboard ${key.legend}`}
              aria-pressed={activeNotes.has(key.note)}
              onpointerdown={(event) => handlePointerDown(event, key.note, key.midi)}
              onpointerup={(event) => handlePointerUp(event, key.note)}
              onpointercancel={() => releaseNote(key.note)}
              onpointerleave={() => releaseNote(key.note)}
              onkeydown={(event) => handleKeyButtonDown(event, key.note, key.midi)}
              onkeyup={(event) => handleKeyButtonUp(event, key.note)}
              onblur={() => releaseNote(key.note)}
            >
              <span class="note-name">{key.note}</span>
              <span class="key-legend">{key.legend}</span>
            </button>
          {/each}
        </div>

        {#each blackKeys as key}
          <button
            type="button"
            class="black-key"
            class:active={activeNotes.has(key.note)}
            style:left={`calc(${key.boundary * 12.5}% - 3.75%)`}
            aria-label={`${key.note}, keyboard ${key.legend}`}
            aria-pressed={activeNotes.has(key.note)}
            onpointerdown={(event) => handlePointerDown(event, key.note, key.midi)}
            onpointerup={(event) => handlePointerUp(event, key.note)}
            onpointercancel={() => releaseNote(key.note)}
            onpointerleave={() => releaseNote(key.note)}
            onkeydown={(event) => handleKeyButtonDown(event, key.note, key.midi)}
            onkeyup={(event) => handleKeyButtonUp(event, key.note)}
            onblur={() => releaseNote(key.note)}
          >
            <span class="note-name">{key.note}</span>
            <span class="key-legend">{key.legend}</span>
          </button>
        {/each}
      </div>
    </div>
  </div>

  <div class="vox-area">
    <div class="pads">
      {#each padKeys as padKey, index}
        <button
          type="button"
          class="chop-pad"
          class:active={activePads.has(index)}
          aria-pressed={activePads.has(index)}
          aria-label={`Trigger vocal chop ${index + 1}${vocalSlices[index]?.label ? `, ${vocalSlices[index].label}` : ''}`}
          onclick={() => triggerPad(index)}
        >
          <span class="pad-key">{padKey}</span>
          <span class="pad-label">{vocalSlices[index]?.label ?? '—'}</span>
        </button>
      {/each}
    </div>

    <form class="vox-form" aria-busy={isGeneratingVox} onsubmit={submitPhrase}>
      <div class="vox-bar" class:generating={isGeneratingVox}>
        <span class="prompt" aria-hidden="true">&gt;</span>
        <input
          id="pocket-vox-input"
          bind:value={draft}
          type="text"
          maxlength="48"
          autocomplete="off"
          spellcheck="false"
          placeholder="vox phrase (2-4 words)"
          aria-label="Pocket Vox phrase"
          oninput={() => (error = '')}
        />
        <span class="vox-status" class:error={!!error}>{lcdStatus}</span>
        <button type="submit" class="gen-btn" disabled={isGeneratingVox} title="Generate vocal chops (Enter)">
          gen
        </button>
      </div>
    </form>
  </div>
</section>

<style>
  .deck {
    display: grid;
    grid-template-columns: minmax(0, 1.56fr) minmax(240px, 1fr);
    gap: 18px;
    padding-top: 2px;
    color: var(--kt-ink);
    font-family: var(--kt-font-sans);
  }

  .keyboard-area,
  .vox-area {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 8px;
  }

  .vox-area {
    padding-left: 18px;
    border-left: 1px solid var(--kt-hairline);
    justify-content: space-between;
  }

  .deck-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .range-label {
    color: var(--kt-muted);
    font-size: 11.5px;
    font-weight: 400;
    line-height: 1;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }

  .mode-switch {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    border-radius: 7px;
    background: var(--kt-well);
  }

  .mode-btn {
    height: 30px;
    padding: 0 14px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--kt-muted);
    font-family: var(--kt-font-sans);
    font-size: 12px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.02em;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      background-color 150ms var(--kt-ease-out),
      color 150ms var(--kt-ease-out);
  }

  .mode-btn.active {
    background: var(--kt-ink);
    color: var(--kt-cream);
  }

  /* Machined recessed keybed tray */
  .keybed {
    position: relative;
    height: clamp(116px, 15.5dvh, 144px);
    padding: 6px;
    border-radius: 10px;
    background: #dcdad2;
  }

  /* Alignment layer: black keys position against the full unpadded width,
     dead-center over the gaps between white keys. */
  .keybed-inner {
    position: relative;
    width: 100%;
    height: 100%;
  }

  .white-keys {
    display: flex;
    gap: 4px;
    height: 100%;
  }

  .white-key {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    min-width: 0;
    padding: 0 1px 8px;
    border: 0;
    border-radius: 5px;
    background: #f9f8f4;
    color: var(--kt-ink);
    cursor: pointer;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-tap-highlight-color: transparent;
    box-shadow: 0 3px 0 #c9c6bd;
    /* No transition: keybed hits must land with zero delay (keyboard + pointer). */
  }

  .white-key.active {
    transform: translateY(2px);
    box-shadow: 0 1px 0 #c9c6bd, inset 0 -4px 0 var(--kt-signal);
  }

  .black-key {
    position: absolute;
    top: 0;
    z-index: 2;
    display: flex;
    width: 7.5%;
    height: 58%;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
    padding: 0 1px 6px;
    border: 0;
    border-radius: 4px;
    background: #232326;
    color: var(--kt-cream);
    cursor: pointer;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-tap-highlight-color: transparent;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.12),
      0 3px 4px rgb(0 0 0 / 0.24);
    /* No transition: keybed hits must land with zero delay (keyboard + pointer). */
  }

  .black-key.active {
    transform: translateY(2px);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.12),
      inset 0 -3.5px 0 var(--kt-signal),
      0 1px 2px rgb(0 0 0 / 0.20);
  }

  .key-legend {
    font-size: 13px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.02em;
    text-transform: lowercase;
  }

  .note-name {
    font-size: 10px;
    font-weight: 400;
    line-height: 1;
    letter-spacing: 0.02em;
    text-transform: lowercase;
    color: var(--kt-muted);
  }

  .black-key .key-legend {
    font-size: 11.5px;
  }

  .black-key .note-name {
    font-size: 9px;
    color: rgb(244 244 242 / 0.45);
  }

  /* Chop pads */
  .pads {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    flex: 1;
  }

  .chop-pad {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-height: 46px;
    min-width: 0;
    padding: 0 12px;
    border: 1px solid #d4d1c9;
    border-radius: 7px;
    background: var(--kt-key);
    color: var(--kt-ink);
    cursor: pointer;
    touch-action: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    box-shadow: 0 2px 0 #d0cdc5;
    /* No transition: pad hits must land with zero delay. */
  }

  .chop-pad.active {
    transform: translateY(1.5px);
    border-color: var(--kt-signal);
    background: var(--kt-signal);
    color: #ffffff;
    box-shadow: 0 0.5px 0 #c24000;
  }

  .pad-key {
    flex: none;
    padding: 1px 5px;
    border: 1px solid currentColor;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 600;
    line-height: 1;
    opacity: 0.55;
    text-transform: lowercase;
  }

  .pad-label {
    min-width: 0;
    overflow: hidden;
    font-size: 13px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.02em;
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Pocket Vox bar — clean dark matte pill */
  .vox-form {
    display: flex;
    flex-direction: column;
  }

  .vox-bar {
    position: relative;
    display: flex;
    align-items: center;
    gap: 7px;
    height: 40px;
    overflow: hidden;
    padding: 0 6px 0 12px;
    border-radius: 8px;
    background: #141416;
    color: var(--kt-phosphor);
  }

  .vox-bar.generating::after {
    content: '';
    position: absolute;
    bottom: 0;
    left: 0;
    width: 40%;
    height: 1.5px;
    background: var(--kt-signal);
    animation: ticker 1s linear infinite;
  }

  .prompt {
    flex: none;
    font-family: var(--kt-font-mono);
    font-size: 13px;
    line-height: 1;
    opacity: 0.55;
  }

  .vox-bar input {
    flex: 1 1 auto;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--kt-phosphor);
    font-family: var(--kt-font-mono);
    font-size: 13px;
    font-weight: 400;
    line-height: 1;
    caret-color: var(--kt-signal);
  }

  /* iOS Safari zooms the page when a focused input renders below 16px. */
  @media (pointer: coarse) {
    .vox-bar input {
      font-size: 16px;
    }
  }

  .vox-bar input::placeholder {
    color: rgb(244 244 242 / 0.35);
  }

  /* Fixed footprint: word counts and status text never jitter the vox bar. */
  .vox-status {
    flex: none;
    min-width: 78px;
    max-width: 96px;
    overflow: hidden;
    color: rgb(244 244 242 / 0.45);
    font-family: var(--kt-font-mono);
    font-size: 10px;
    font-variant-numeric: tabular-nums;
    line-height: 1;
    text-align: right;
    text-overflow: ellipsis;
    text-transform: lowercase;
    white-space: nowrap;
  }

  .vox-status.error {
    color: var(--kt-signal);
  }

  .gen-btn {
    flex: none;
    height: 28px;
    padding: 0 12px;
    border: 0;
    border-radius: 4px;
    background: #28282c;
    color: var(--kt-phosphor);
    font-family: var(--kt-font-mono);
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.04em;
    cursor: pointer;
    transition: background-color 130ms var(--kt-ease-out);
  }

  .gen-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  @media (hover: hover) and (pointer: fine) {
    .mode-btn:not(.active):hover {
      background: var(--kt-cream);
      color: var(--kt-ink);
    }

    .white-key:not(.active):hover {
      background: #fdfcf9;
    }

    .chop-pad:not(.active):hover {
      background: var(--kt-cream);
    }

    .gen-btn:not(:disabled):hover {
      background: var(--kt-signal);
    }
  }

  @keyframes ticker {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(350%);
    }
  }

  @media (max-width: 780px) {
    .deck {
      grid-template-columns: 1fr;
    }

    .vox-area {
      padding-top: 12px;
      padding-left: 0;
      border-top: 1px solid var(--kt-hairline);
      border-left: 0;
    }
  }
</style>
