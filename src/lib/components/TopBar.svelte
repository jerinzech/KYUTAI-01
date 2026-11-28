<script lang="ts">
  import type { EngineMode, PresetId } from '../types';

  interface Props {
    isPlaying: boolean;
    isRecording: boolean;
    countInBeat: number;
    metronome: boolean;
    activePreset: PresetId;
    engineMode: EngineMode;
    statusText: string;
    onRec: () => void;
    onPlayStop: () => void;
    onToggleMetronome: () => void;
    onSelectPreset: (preset: PresetId) => void;
    onToggleEngineMode: () => void;
    onClickSound: () => void;
  }

  let {
    isPlaying,
    isRecording,
    countInBeat,
    metronome,
    activePreset,
    engineMode,
    statusText,
    onRec,
    onPlayStop,
    onToggleMetronome,
    onSelectPreset,
    onToggleEngineMode,
    onClickSound
  }: Props = $props();

  const presets: { id: PresetId; label: string }[] = [
    { id: 'hum-bass', label: '01 hum' },
    { id: 'vox-chop', label: '02 vox' },
    { id: 'dub-keys', label: '03 dub' }
  ];

  const grilleDots = Array.from({ length: 15 }, (_, index) => index);

  function withSound(action: () => void) {
    onClickSound();
    action();
  }

  function selectPreset(preset: PresetId) {
    onClickSound();
    onSelectPreset(preset);
  }
</script>

<header class="topbar" aria-label="Transport, preset and engine controls">
  <!-- Brand + acoustic dot grille -->
  <div class="brand">
    <span class="brand-dot" aria-hidden="true"></span>
    <span class="model">kt-01</span>
    <span class="brand-sub">kyutai</span>
    <span class="grille" aria-hidden="true">
      {#each grilleDots as _}
        <i></i>
      {/each}
    </span>
  </div>

  <!-- Preset segmented pill track -->
  <div class="preset-track" role="group" aria-label="Preset selector">
    {#each presets as preset}
      <button
        type="button"
        class="preset"
        aria-pressed={activePreset === preset.id}
        onclick={() => selectPreset(preset.id)}
      >
        {preset.label}
      </button>
    {/each}
  </div>

  <!-- Engine pill + quiet status whisper -->
  <div class="engine-group">
    <button
      type="button"
      class="engine-pill"
      aria-pressed={engineMode === 'live'}
      title={engineMode === 'live' ? 'Live Kyutai API — needs a self-hosted backend' : 'Local DSP engine'}
      onclick={() => withSound(onToggleEngineMode)}
    >
      <span class="engine-dot" class:live={engineMode === 'live'} aria-hidden="true"></span>
      <span>{engineMode === 'live' ? 'live' : 'local'}</span>
    </button>
    <div class="status-slot" role="status" aria-live="polite" title={statusText}>
      <span class="status-whisper">{statusText || 'system ready'}</span>
    </div>
  </div>

  <!-- Labeled tactile transport keys -->
  <div class="transport" role="group" aria-label="Transport">
    <button
      type="button"
      class="rec"
      class:pulsing={isRecording || countInBeat > 0}
      aria-pressed={isRecording}
      aria-label={countInBeat > 0
        ? `Recording count-in, beat ${countInBeat}`
        : isRecording
          ? 'Stop recording'
          : 'Start recording'}
      onclick={() => withSound(onRec)}
    >
      {#if countInBeat > 0}
        <span class="rec-count">{countInBeat}</span>
      {:else}
        <span class="rec-dot" aria-hidden="true"></span>
        <span>REC</span>
      {/if}
    </button>

    <button
      type="button"
      class="transport-btn"
      class:playing={isPlaying}
      aria-pressed={isPlaying}
      onclick={() => withSound(onPlayStop)}
    >
      <span class="glyph" class:stop={isPlaying} aria-hidden="true"></span>
      <span>{isPlaying ? 'STOP' : 'PLAY'}</span>
    </button>

    <button
      type="button"
      class="metro"
      aria-pressed={metronome}
      aria-label="Metronome"
      onclick={() => withSound(onToggleMetronome)}
    >
      <span class="led" class:on={metronome} aria-hidden="true"></span>
      <span>CLICK</span>
    </button>
  </div>
</header>

<style>
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--kt-hairline);
    color: var(--kt-ink);
    font-family: var(--kt-font-sans);
  }

  /* Desktop: strict 4-column grid — statusText changes absorb into the 1fr
     column and can never nudge the presets, engine pill or transport. */
  @media (min-width: 821px) {
    .topbar {
      display: grid;
      grid-template-columns: auto auto minmax(0, 1fr) auto;
      align-items: center;
      gap: 16px;
    }
  }

  /* --- Brand + grille --- */

  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    order: 1;
  }

  .brand-dot {
    width: 8px;
    height: 8px;
    flex: none;
    border-radius: 50%;
    background: var(--kt-signal);
  }

  .model {
    color: var(--kt-ink);
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1;
    white-space: nowrap;
  }

  .brand-sub {
    color: var(--kt-muted);
    font-size: 12px;
    font-weight: 400;
    letter-spacing: 0.02em;
    line-height: 1;
    white-space: nowrap;
  }

  .grille {
    display: grid;
    grid-template-columns: repeat(5, 3.5px);
    gap: 4px;
    margin-left: 8px;
    flex: none;
  }

  .grille i {
    width: 3.5px;
    height: 3.5px;
    border-radius: 50%;
    background: #c7c4bc;
  }

  /* --- Preset pill track --- */

  .preset-track {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    border-radius: 7px;
    background: var(--kt-well);
    order: 2;
  }

  .preset {
    position: relative;
    height: 36px;
    padding: 0 14px 0 22px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--kt-muted);
    font-family: var(--kt-font-sans);
    font-size: 12.5px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.02em;
    white-space: nowrap;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      background-color 150ms var(--kt-ease-out),
      color 150ms var(--kt-ease-out);
  }

  .preset::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 9px;
    width: 5px;
    height: 5px;
    margin-top: -2.5px;
    border-radius: 50%;
    background: var(--kt-signal);
    opacity: 0;
    transition: opacity 150ms var(--kt-ease-out);
  }

  .preset[aria-pressed='true'] {
    background: var(--kt-ink);
    color: var(--kt-cream);
  }

  .preset[aria-pressed='true']::before {
    opacity: 1;
  }

  .preset:active {
    transform: translateY(1px) scale(0.97);
  }

  /* --- Engine pill + status whisper --- */

  .engine-group {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-width: 0;
    justify-self: start;
    order: 3;
  }

  .engine-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 78px;
    flex: none;
    height: 34px;
    padding: 0 12px;
    border: 0;
    border-radius: 6px;
    background: var(--kt-well);
    color: var(--kt-ink);
    font-family: var(--kt-font-sans);
    font-size: 12px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.02em;
    white-space: nowrap;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      background-color 150ms var(--kt-ease-out),
      transform 110ms var(--kt-ease-out);
  }

  .engine-dot {
    width: 7px;
    height: 7px;
    flex: none;
    border-radius: 50%;
    background: #8a8985;
    transition: background-color 150ms var(--kt-ease-out);
  }

  .engine-dot.live {
    background: var(--kt-mint);
  }

  .engine-pill:active {
    transform: translateY(1px) scale(0.97);
  }

  /* Machined readout slot — fixed footprint, the whisper ellipsizes inside. */
  .status-slot {
    display: flex;
    align-items: center;
    flex: 1 1 0%;
    min-width: 0;
    max-width: 260px;
    height: 34px;
    padding: 0 11px;
    border-radius: 6px;
    background: var(--kt-well);
  }

  .status-whisper {
    min-width: 0;
    width: 100%;
    overflow: hidden;
    color: var(--kt-muted);
    font-family: var(--kt-font-mono);
    font-size: 11.5px;
    font-weight: 500;
    line-height: 1;
    text-overflow: ellipsis;
    text-transform: lowercase;
    white-space: nowrap;
  }

  /* --- Labeled tactile transport keys --- */

  .transport {
    display: flex;
    align-items: center;
    gap: 8px;
    order: 4;
  }

  .rec,
  .transport-btn,
  .metro {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 38px;
    border-radius: 6px;
    font-family: var(--kt-font-sans);
    line-height: 1;
    cursor: pointer;
    white-space: nowrap;
    -webkit-tap-highlight-color: transparent;
    transition:
      transform 110ms var(--kt-ease-out),
      background-color 150ms var(--kt-ease-out),
      color 150ms var(--kt-ease-out);
  }

  .rec:active,
  .transport-btn:active,
  .metro:active {
    transform: translateY(1px) scale(0.97);
  }

  .rec {
    gap: 7px;
    width: 78px;
    flex: none;
    padding: 0 12px;
    border: 0;
    background: linear-gradient(180deg, #ff5d14 0%, var(--kt-signal) 100%);
    color: var(--kt-cream);
    font-size: 11.5px;
    font-weight: 700;
    letter-spacing: 0.1em;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.28),
      0 2px 0 #c93d00;
  }

  .rec:active {
    box-shadow: 0 1px 0 #c93d00;
  }

  .rec-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--kt-cream);
  }

  .rec-count {
    font-family: var(--kt-font-mono);
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 0;
  }

  .rec.pulsing {
    animation: rec-pulse 1.1s ease-in-out infinite;
  }

  .transport-btn {
    gap: 8px;
    width: 88px;
    flex: none;
    padding: 0 14px;
    border: 0;
    background: linear-gradient(180deg, #2b2b2e 0%, var(--kt-charcoal) 100%);
    color: var(--kt-cream);
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.12em;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.16),
      0 2px 0 #09090b;
  }

  .transport-btn:active {
    box-shadow: 0 1px 0 #09090b;
  }

  .transport-btn.playing {
    color: var(--kt-phosphor);
  }

  /* Fixed 8×10 slot — PLAY triangle and STOP square share one footprint,
     so the label never shifts a single pixel on toggle. */
  .glyph {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 8px;
    height: 10px;
    flex: none;
  }

  .glyph::before {
    content: '';
    width: 0;
    height: 0;
    border-top: 5px solid transparent;
    border-bottom: 5px solid transparent;
    border-left: 7px solid currentColor;
  }

  .glyph.stop::before {
    width: 8px;
    height: 8px;
    border: 0;
    border-radius: 1px;
    background: currentColor;
  }

  .metro {
    gap: 7px;
    width: 86px;
    flex: none;
    padding: 0 12px;
    border: 1px solid #d4d1c9;
    background: var(--kt-key);
    color: rgb(24 24 26 / 0.78);
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.08em;
    box-shadow: 0 2px 0 #d0cdc5;
  }

  /* Latched: sunk into the panel while the click track runs. */
  .metro[aria-pressed='true'] {
    background: var(--kt-well);
    color: var(--kt-ink);
    box-shadow: inset 0 1px 2px rgb(24 24 26 / 0.14);
  }

  .metro:active {
    box-shadow: 0 1px 0 #d0cdc5;
  }

  .led {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: 50%;
    background: rgb(24 24 26 / 0.22);
    transition: background-color 150ms var(--kt-ease-out);
  }

  .led.on {
    background: var(--kt-signal);
  }

  @media (hover: hover) and (pointer: fine) {
    .preset:not([aria-pressed='true']):hover,
    .engine-pill:hover,
    .metro:not([aria-pressed='true']):hover {
      background: var(--kt-cream);
    }

    .preset:not([aria-pressed='true']):hover {
      color: var(--kt-ink);
    }

    .rec:hover {
      filter: brightness(1.05);
    }

    .transport-btn:hover {
      background: linear-gradient(180deg, #35353a 0%, #232326 100%);
    }

    .metro[aria-pressed='true']:hover {
      background: var(--kt-key);
    }
  }

  @keyframes rec-pulse {
    0%,
    100% {
      box-shadow:
        0 2px 0 #c93d00,
        0 0 0 0 rgb(255 77 0 / 0.30);
    }
    50% {
      box-shadow:
        0 2px 0 #c93d00,
        0 0 0 3px rgb(255 77 0 / 0.20);
    }
  }

  /* <=820px: wrap into two clean rows (brand + transport, presets + engine). */
  @media (max-width: 820px) {
    .topbar {
      flex-wrap: wrap;
      row-gap: 10px;
    }

    .transport {
      order: 2;
      margin-left: auto;
    }

    .preset-track {
      order: 3;
    }

    .engine-group {
      order: 4;
      flex: 1 1 auto;
    }
  }

  /* <=520px: preset and transport rows span edge-to-edge — no trailing gaps. */
  @media (max-width: 520px) {
    .preset-track {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    .preset {
      text-align: center;
      padding: 0 8px 0 18px;
    }

    .transport {
      width: 100%;
    }

    .rec,
    .transport-btn,
    .metro {
      flex: 1 1 0%;
      width: auto;
      min-width: 0;
    }
  }
</style>
