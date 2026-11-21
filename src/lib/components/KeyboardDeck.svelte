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

<section class="deck kt-bevel-raised" aria-label="Zone D, keybed and vocal chops">
  <div class="keyboard-area">
    <div class="deck-head">
      <span class="micro-label">ZONE D // KEYBED</span>
      <span class="range-label">C4 — C5</span>
      <div class="mode-switch" role="group" aria-label="Keyboard mode">
        <button
          type="button"
          class="mode-btn"
          class:active={keyMode === 'synth'}
          aria-pressed={keyMode === 'synth'}
          onclick={() => setKeyMode('synth')}
        >
          SYNTH
        </button>
        <button
          type="button"
          class="mode-btn"
          class:active={keyMode === 'chop'}
          aria-pressed={keyMode === 'chop'}
          onclick={() => setKeyMode('chop')}
        >
          CHOP
        </button>
      </div>
    </div>

    <div class="keybed" role="group" aria-label="13-key mini keyboard">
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
          style:left={`calc(${key.boundary * 12.5}% - 3.875%)`}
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

  <div class="vox-area">
    <div class="pads-head">
      <span class="micro-label">VOCAL CHOPS</span>
      <span class="hint">Z X C V</span>
    </div>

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
      <div class="vox-form-head">
        <label class="vox-label" for="pocket-vox-input">POCKET VOX</label>
        <span class="vox-meta" class:error={!!error}>{lcdStatus}</span>
      </div>
      <div class="lcd" class:generating={isGeneratingVox}>
        <span class="prompt" aria-hidden="true">&gt;</span>
        <input
          id="pocket-vox-input"
          bind:value={draft}
          type="text"
          maxlength="48"
          autocomplete="off"
          spellcheck="false"
          placeholder="TWO TO FOUR WORDS"
          aria-label="Pocket Vox phrase"
          oninput={() => (error = '')}
        />
        <button type="submit" class="lcd-submit" disabled={isGeneratingVox} title="Generate vocal chops (Enter)">
          GEN ↵
        </button>
      </div>
    </form>
  </div>
</section>

<style>
  .deck {
    display: grid;
    grid-template-columns: minmax(0, 1.56fr) minmax(260px, 1fr);
    gap: 12px;
    padding: 8px 14px 10px;
    border-radius: 4px;
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.4), transparent 48%),
      var(--kt-aluminum);
    color: var(--kt-charcoal);
    font-family: var(--kt-font-mono);
  }

  .keyboard-area,
  .vox-area {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 6px;
  }

  .vox-area {
    padding-left: 12px;
    border-left: 1px solid var(--kt-hairline);
    box-shadow: inset 1px 0 0 var(--kt-edge-light);
    justify-content: space-between;
  }

  .deck-head,
  .pads-head,
  .vox-form-head {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .micro-label,
  .range-label,
  .hint,
  .vox-label,
  .vox-meta {
    font-size: 8.5px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .micro-label,
  .vox-label {
    color: rgb(28 28 30 / 0.54);
  }

  .range-label,
  .hint,
  .vox-meta {
    margin-left: auto;
    overflow: hidden;
    color: rgb(28 28 30 / 0.38);
    font-size: 8px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-overflow: ellipsis;
  }

  .vox-meta.error {
    color: var(--kt-signal);
  }

  .mode-switch {
    display: flex;
    overflow: hidden;
    border: 1px solid rgb(28 28 30 / 0.22);
    border-radius: 3px;
    box-shadow:
      inset 0 1px 0 var(--kt-edge-light),
      inset 0 -1px 0 var(--kt-edge-dark);
  }

  .mode-btn {
    height: 22px;
    padding: 0 9px;
    border: 0;
    border-right: 1px solid var(--kt-hairline);
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.4), transparent 58%),
      var(--kt-aluminum);
    color: rgb(28 28 30 / 0.6);
    font-family: var(--kt-font-mono);
    font-size: 9px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.1em;
    cursor: pointer;
    transition:
      background-color 140ms var(--kt-ease-out),
      color 140ms var(--kt-ease-out);
  }

  .mode-btn:last-child {
    border-right: 0;
  }

  .mode-btn.active {
    background: var(--kt-charcoal);
    color: var(--kt-cream);
    box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.5);
  }

  .keybed {
    position: relative;
    height: clamp(94px, 12.2dvh, 118px);
    overflow: hidden;
    border: 1px solid rgb(28 28 30 / 0.45);
    border-radius: 3px;
    background: var(--kt-charcoal);
    box-shadow:
      inset 0 3px 5px rgb(0 0 0 / 0.58),
      0 1px 0 rgb(255 255 255 / 0.5);
  }

  .white-keys {
    display: flex;
    height: 100%;
  }

  .white-key {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 2.5px;
    min-width: 0;
    padding: 0 1px 7px;
    border: 0;
    border-right: 1px solid rgb(28 28 30 / 0.24);
    border-radius: 0 0 2px 2px;
    background: linear-gradient(180deg, #eceae4 0%, #fcfbf8 8%, var(--kt-cream) 74%, #e2dfd7 100%);
    color: var(--kt-charcoal);
    cursor: pointer;
    touch-action: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    box-shadow:
      inset 0 1px 0 #fff,
      inset 0 -3px 0 rgb(28 28 30 / 0.16);
  }

  .white-key:last-child {
    border-right: 0;
  }

  .white-key.active {
    transform: translateY(2px);
    background: linear-gradient(180deg, #e7e4dc, #dbd8cf);
    box-shadow:
      inset 0 2px 4px rgb(28 28 30 / 0.28),
      inset 0 -3px 0 var(--kt-signal);
  }

  .black-key {
    position: absolute;
    top: 0;
    z-index: 2;
    display: flex;
    width: 7.75%;
    height: 57%;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
    padding: 0 1px 5px;
    border: 1px solid rgb(0 0 0 / 0.78);
    border-top: 0;
    border-radius: 0 0 3px 3px;
    background: linear-gradient(180deg, #2d2d30, var(--kt-charcoal) 58%, #0d0d0e);
    color: var(--kt-cream);
    cursor: pointer;
    touch-action: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.14),
      inset 0 -2px 0 rgb(255 255 255 / 0.06),
      0 3px 4px rgb(0 0 0 / 0.48);
  }

  .black-key.active {
    transform: translateY(2px);
    box-shadow:
      inset 0 2px 4px rgb(0 0 0 / 0.75),
      inset 0 -2px 0 var(--kt-signal),
      0 1px 1px rgb(0 0 0 / 0.45);
  }

  .key-legend {
    font-size: 10.5px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.02em;
  }

  .note-name {
    font-size: 7.5px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.04em;
    opacity: 0.48;
  }

  .black-key .key-legend {
    font-size: 9.5px;
  }

  .black-key .note-name {
    font-size: 6.5px;
    opacity: 0.56;
  }

  .pads {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px;
    flex: 1;
  }

  .chop-pad {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-height: 30px;
    min-width: 0;
    padding: 0 8px;
    border: 1px solid var(--kt-hairline);
    border-radius: 3px;
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.44), transparent 58%),
      var(--kt-aluminum);
    color: var(--kt-charcoal);
    cursor: pointer;
    touch-action: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    box-shadow:
      inset 0 1px 0 var(--kt-edge-light),
      inset 0 -1px 0 var(--kt-edge-dark),
      0 1px 1.5px rgb(28 28 30 / 0.14);
    transition:
      background-color 110ms var(--kt-ease-out),
      box-shadow 90ms var(--kt-ease-out);
  }

  .chop-pad.active {
    transform: translateY(1px);
    border-color: rgb(28 28 30 / 0.52);
    background: var(--kt-signal);
    color: var(--kt-cream);
    box-shadow:
      inset 0 2px 3px rgb(28 28 30 / 0.32),
      0 0 8px rgb(255 77 0 / 0.35);
  }

  .pad-key {
    flex: none;
    padding: 2px 4px;
    border: 1px solid currentColor;
    border-radius: 2px;
    font-size: 8px;
    font-weight: 700;
    line-height: 1;
    opacity: 0.62;
  }

  .pad-label {
    min-width: 0;
    overflow: hidden;
    font-size: 9.5px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.05em;
    text-align: right;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .vox-form {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .lcd {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    overflow: hidden;
    padding: 0 4px 0 8px;
    border: 1px solid rgb(28 28 30 / 0.65);
    border-radius: 3px;
    background: var(--kt-oled);
    color: var(--kt-phosphor);
    box-shadow:
      inset 0 1px 4px rgb(0 0 0 / 0.85),
      0 1px 0 rgb(255 255 255 / 0.36);
  }

  .lcd::after {
    content: '';
    position: absolute;
    inset: 0;
    background: repeating-linear-gradient(
      0deg,
      rgb(228 241 232 / 0.045) 0 1px,
      transparent 1px 3px
    );
    pointer-events: none;
  }

  .lcd.generating::before {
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
    position: relative;
    z-index: 1;
    flex: none;
    font-size: 10.5px;
    line-height: 1;
    opacity: 0.72;
  }

  .lcd input {
    position: relative;
    z-index: 1;
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: inherit;
    font-family: var(--kt-font-mono);
    font-size: 10.5px;
    font-weight: 500;
    line-height: 1;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    caret-color: var(--kt-signal);
  }

  .lcd input::placeholder {
    color: rgb(228 241 232 / 0.3);
  }

  .lcd-submit {
    position: relative;
    z-index: 1;
    flex: none;
    height: 20px;
    padding: 0 7px;
    border: 1px solid rgb(228 241 232 / 0.32);
    border-radius: 2px;
    background: rgb(228 241 232 / 0.1);
    color: var(--kt-phosphor);
    font-family: var(--kt-font-mono);
    font-size: 8.5px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.08em;
    cursor: pointer;
    transition:
      background-color 120ms var(--kt-ease-out),
      color 120ms var(--kt-ease-out);
  }

  .lcd-submit:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  @media (hover: hover) and (pointer: fine) {
    .mode-btn:not(.active):hover,
    .chop-pad:not(.active):hover {
      background: var(--kt-cream);
      color: var(--kt-charcoal);
    }

    .white-key:not(.active):hover {
      background: linear-gradient(180deg, #f2f0ea 0%, #fff 10%, #f9f7f2 75%, #e8e5dd 100%);
    }

    .lcd-submit:not(:disabled):hover {
      background: var(--kt-phosphor);
      color: var(--kt-oled);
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
      padding-top: 8px;
      padding-left: 0;
      border-top: 1px solid var(--kt-hairline);
      border-left: 0;
      box-shadow: inset 0 1px 0 var(--kt-edge-light);
    }
  }
</style>
