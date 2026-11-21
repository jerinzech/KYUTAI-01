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
    { id: 'hum-bass', label: '01: HUM BASS' },
    { id: 'vox-chop', label: '02: VOX CHOP' },
    { id: 'dub-keys', label: '03: DUB KEYS' }
  ];

  const ticks = Array.from({ length: 29 }, (_, index) => index);

  function withSound(action: () => void) {
    onClickSound();
    action();
  }

  function selectPreset(preset: PresetId) {
    onClickSound();
    onSelectPreset(preset);
  }
</script>

<header class="topbar kt-bevel-raised" aria-label="Zone A, transport and preset controls">
  <div class="brand">
    <div class="brand-top">
      <span class="model-tag">KT-01</span>
      <span class="zone">KYUTAI NEURAL SAMPLER</span>
    </div>
    <div class="brand-sub">
      <div class="ticks" aria-hidden="true">
        {#each ticks as tick}
          <span class:major={tick % 4 === 0}></span>
        {/each}
      </div>
      <span class="rev">REV 0.4</span>
    </div>
  </div>

  <div class="section-cell transport-cell">
    <span class="micro-label">TRANSPORT</span>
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
        <span class="rec-dot" aria-hidden="true"></span>
        {#if countInBeat > 0}
          <span class="rec-count">{countInBeat}</span>
        {:else}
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
  </div>

  <div class="section-cell preset-block">
    <span class="micro-label">PRESET BANK</span>
    <div class="preset-group" role="group" aria-label="Preset selector">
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
  </div>

  <div class="section-cell engine-block">
    <span class="micro-label">ENGINE // STATUS</span>
    <div class="engine-row">
      <button
        type="button"
        class="engine-btn"
        aria-pressed={engineMode === 'live'}
        onclick={() => withSound(onToggleEngineMode)}
      >
        <span class="led" class:live={engineMode === 'live'} aria-hidden="true"></span>
        <span>{engineMode === 'live' ? 'LIVE API' : 'LOCAL ENGINE'}</span>
      </button>

      <div class="status" role="status" aria-live="polite" title={statusText}>
        <span class="status-text">{statusText || 'SYSTEM READY'}</span>
        <span class="cursor" aria-hidden="true"></span>
      </div>
    </div>
  </div>
</header>

<style>
  .topbar {
    position: relative;
    display: grid;
    grid-template-columns: minmax(148px, 0.9fr) auto minmax(282px, 1.48fr) minmax(194px, 1.05fr);
    gap: 10px;
    align-items: center;
    min-height: 60px;
    padding: 8px 13px;
    border-radius: 4px;
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.45), transparent 52%),
      var(--kt-aluminum);
    color: var(--kt-charcoal);
    font-family: var(--kt-font-mono);
  }

  .brand {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 6px;
  }

  .brand-top {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .model-tag {
    display: inline-flex;
    align-items: center;
    height: 19px;
    padding: 0 6px;
    border-radius: 2px;
    background: var(--kt-charcoal);
    color: var(--kt-cream);
    font-size: 11px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.14em;
    flex: none;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.14);
  }

  .zone {
    overflow: hidden;
    color: rgb(28 28 30 / 0.72);
    font-size: 8.5px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.09em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .brand-sub {
    display: flex;
    align-items: flex-end;
    gap: 8px;
  }

  .rev {
    color: rgb(28 28 30 / 0.42);
    font-size: 8px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.14em;
    white-space: nowrap;
  }

  .section-cell {
    min-width: 0;
    padding-left: 10px;
    border-left: 1px solid var(--kt-hairline);
    box-shadow: inset 1px 0 0 var(--kt-edge-light);
  }

  .micro-label {
    display: block;
    margin-bottom: 4px;
    color: rgb(28 28 30 / 0.48);
    font-size: 8.5px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .ticks {
    display: flex;
    align-items: flex-end;
    gap: 2.5px;
    height: 6px;
  }

  .ticks span {
    width: 1px;
    height: 2.5px;
    background: rgb(28 28 30 / 0.25);
  }

  .ticks span.major {
    height: 6px;
    background: rgb(28 28 30 / 0.52);
  }

  .transport {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .rec {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 30px;
    min-width: 58px;
    padding: 0 9px;
    border: 1px solid rgb(28 28 30 / 0.52);
    border-radius: 3px;
    background: linear-gradient(180deg, #ff5d14 0%, var(--kt-signal) 100%);
    color: var(--kt-cream);
    font-family: var(--kt-font-mono);
    font-size: 9.5px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    cursor: pointer;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.34),
      inset 0 -2px 0 rgb(28 28 30 / 0.28),
      0 1px 2px rgb(28 28 30 / 0.2);
    transition:
      transform var(--kt-press-duration) var(--kt-ease-out),
      box-shadow var(--kt-press-duration) var(--kt-ease-out),
      filter 140ms var(--kt-ease-out);
  }

  .rec:active {
    transform: translateY(1px) scale(0.98);
    box-shadow: inset 0 2px 3px rgb(28 28 30 / 0.35);
  }

  .rec.pulsing {
    animation: rec-pulse 1.1s ease-in-out infinite;
  }

  .rec.pulsing .rec-dot {
    animation: rec-blink 0.55s steps(2, end) infinite;
  }

  .rec-dot {
    width: 5.5px;
    height: 5.5px;
    border-radius: 50%;
    background: var(--kt-cream);
    box-shadow: 0 0 4px rgb(245 243 238 / 0.8);
  }

  .rec-count {
    font-size: 13px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0;
  }

  .transport-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 30px;
    min-width: 66px;
    padding: 0 10px;
    border: 1px solid rgb(28 28 30 / 0.85);
    border-radius: 3px;
    background: linear-gradient(180deg, #2b2b2e 0%, var(--kt-charcoal) 100%);
    color: var(--kt-cream);
    font-family: var(--kt-font-mono);
    font-size: 9.5px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    cursor: pointer;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.16),
      inset 0 -2px 0 rgb(0 0 0 / 0.45),
      0 1px 2px rgb(28 28 30 / 0.22);
    transition:
      transform var(--kt-press-duration) var(--kt-ease-out),
      box-shadow var(--kt-press-duration) var(--kt-ease-out),
      background-color 140ms var(--kt-ease-out);
  }

  .transport-btn:active {
    transform: translateY(1px) scale(0.98);
    box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.55);
  }

  .transport-btn.playing {
    color: var(--kt-phosphor);
    border-color: rgb(28 28 30 / 0.95);
    box-shadow:
      inset 0 1px 0 rgb(228 241 232 / 0.18),
      inset 0 -2px 0 rgb(0 0 0 / 0.55),
      0 0 0 1px rgb(28 28 30 / 0.18);
  }

  .glyph {
    width: 0;
    height: 0;
    border-top: 4px solid transparent;
    border-bottom: 4px solid transparent;
    border-left: 6.5px solid currentColor;
  }

  .glyph.stop {
    width: 6.5px;
    height: 6.5px;
    border: 0;
    background: currentColor;
  }

  .metro {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 9px;
    border: 1px solid var(--kt-hairline);
    border-radius: 3px;
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.44), transparent 58%),
      var(--kt-aluminum);
    color: rgb(28 28 30 / 0.75);
    font-family: var(--kt-font-mono);
    font-size: 9px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    cursor: pointer;
    box-shadow:
      inset 0 1px 0 var(--kt-edge-light),
      inset 0 -1px 0 var(--kt-edge-dark),
      0 1px 1px rgb(28 28 30 / 0.1);
    transition:
      transform var(--kt-press-duration) var(--kt-ease-out),
      background-color 140ms var(--kt-ease-out),
      box-shadow var(--kt-press-duration) var(--kt-ease-out);
  }

  .metro:active {
    transform: translateY(1px) scale(0.98);
  }

  .metro[aria-pressed='true'] {
    background: var(--kt-cream);
    color: var(--kt-charcoal);
    box-shadow: inset 0 2px 3px var(--kt-edge-dark);
  }

  .led {
    width: 5.5px;
    height: 5.5px;
    flex: none;
    border-radius: 50%;
    background: rgb(28 28 30 / 0.22);
    box-shadow: inset 0 1px 1px rgb(0 0 0 / 0.35);
  }

  .led.on {
    background: var(--kt-signal);
    box-shadow:
      0 0 5px rgb(255 77 0 / 0.8),
      0 0 0 1px rgb(28 28 30 / 0.25);
  }

  .led.live {
    background: var(--kt-phosphor);
    box-shadow:
      0 0 5px rgb(228 241 232 / 0.85),
      0 0 0 1px rgb(28 28 30 / 0.3);
  }

  .preset-group {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    overflow: hidden;
    border: 1px solid rgb(28 28 30 / 0.22);
    border-radius: 3px;
    box-shadow:
      inset 0 1px 0 var(--kt-edge-light),
      inset 0 -1px 0 var(--kt-edge-dark),
      0 1px 1px rgb(28 28 30 / 0.08);
  }

  .preset {
    position: relative;
    height: 30px;
    min-width: 0;
    overflow: hidden;
    padding: 0 5px 0 11px;
    border: 0;
    border-right: 1px solid var(--kt-hairline);
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.42), transparent 58%),
      var(--kt-aluminum);
    color: rgb(28 28 30 / 0.74);
    font-family: var(--kt-font-mono);
    font-size: 9px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.03em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 140ms var(--kt-ease-out),
      color 140ms var(--kt-ease-out),
      transform var(--kt-press-duration) var(--kt-ease-out);
  }

  .preset:last-child {
    border-right: 0;
  }

  .preset::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 5px;
    width: 4px;
    height: 4px;
    margin-top: -2px;
    border-radius: 50%;
    background: var(--kt-signal);
    box-shadow: 0 0 5px rgb(255 77 0 / 0.85);
    opacity: 0;
    transition: opacity 140ms var(--kt-ease-out);
  }

  .preset[aria-pressed='true'] {
    background: linear-gradient(180deg, #27272a 0%, var(--kt-charcoal) 100%);
    color: var(--kt-cream);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.12),
      inset 0 -1px 0 rgb(0 0 0 / 0.5);
  }

  .preset[aria-pressed='true']::before {
    opacity: 1;
  }

  .preset:active {
    transform: translateY(0.5px);
  }

  .engine-row {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }

  .engine-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex: none;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--kt-hairline);
    border-radius: 3px;
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.42), transparent 58%),
      var(--kt-aluminum);
    color: rgb(28 28 30 / 0.76);
    font-family: var(--kt-font-mono);
    font-size: 9px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    white-space: nowrap;
    cursor: pointer;
    box-shadow:
      inset 0 1px 0 var(--kt-edge-light),
      inset 0 -1px 0 var(--kt-edge-dark),
      0 1px 1px rgb(28 28 30 / 0.08);
    transition:
      background-color 140ms var(--kt-ease-out),
      transform var(--kt-press-duration) var(--kt-ease-out);
  }

  .engine-btn:active {
    transform: translateY(1px) scale(0.98);
  }

  .engine-btn[aria-pressed='true'] {
    background: var(--kt-charcoal);
    color: var(--kt-cream);
    border-color: rgb(28 28 30 / 0.8);
    box-shadow: inset 0 2px 3px rgb(0 0 0 / 0.5);
  }

  .status {
    position: relative;
    display: flex;
    flex: 1;
    align-items: center;
    gap: 4px;
    min-width: 0;
    height: 30px;
    overflow: hidden;
    padding: 0 8px;
    border: 1px solid rgb(28 28 30 / 0.62);
    border-radius: 3px;
    background: var(--kt-oled);
    color: var(--kt-phosphor);
    box-shadow:
      inset 0 1px 4px rgb(0 0 0 / 0.82),
      0 1px 0 rgb(255 255 255 / 0.32);
  }

  .status::after {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: repeating-linear-gradient(
      0deg,
      rgb(228 241 232 / 0.04) 0 1px,
      transparent 1px 3px
    );
  }

  .status-text {
    position: relative;
    z-index: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 9.5px;
    font-weight: 500;
    line-height: 1;
    letter-spacing: 0.04em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cursor {
    position: relative;
    z-index: 1;
    width: 3.5px;
    height: 9px;
    flex: none;
    background: var(--kt-phosphor);
    opacity: 0.85;
    animation: cursor-blink 1.1s steps(2, end) infinite;
  }

  @media (hover: hover) and (pointer: fine) {
    .rec:hover {
      filter: brightness(1.06);
    }

    .transport-btn:hover {
      background: linear-gradient(180deg, #35353a 0%, #242428 100%);
    }

    .metro:hover,
    .engine-btn:not([aria-pressed='true']):hover,
    .preset:not([aria-pressed='true']):hover {
      background: var(--kt-cream);
      color: var(--kt-charcoal);
    }
  }

  @keyframes rec-pulse {
    0%,
    100% {
      box-shadow:
        inset 0 1px 0 rgb(255 255 255 / 0.34),
        inset 0 -2px 0 rgb(28 28 30 / 0.28),
        0 0 0 1px rgb(255 77 0 / 0.22),
        0 0 5px rgb(255 77 0 / 0.38);
    }
    50% {
      box-shadow:
        inset 0 1px 0 rgb(255 255 255 / 0.44),
        inset 0 -2px 0 rgb(28 28 30 / 0.28),
        0 0 0 2px rgb(255 77 0 / 0.26),
        0 0 12px rgb(255 77 0 / 0.72);
    }
  }

  @keyframes rec-blink {
    0%,
    49% {
      opacity: 1;
    }
    50%,
    100% {
      opacity: 0.35;
    }
  }

  @keyframes cursor-blink {
    0%,
    49% {
      opacity: 0.85;
    }
    50%,
    100% {
      opacity: 0.15;
    }
  }

  @media (max-width: 980px) {
    .topbar {
      grid-template-columns: minmax(0, 1fr) auto;
    }

    .section-cell {
      padding-left: 0;
      border-left: 0;
      box-shadow: none;
    }

    .brand {
      grid-column: 1;
    }

    .transport-cell {
      grid-column: 2;
    }

    .preset-block,
    .engine-block {
      grid-column: 1 / -1;
    }
  }

  @media (max-width: 560px) {
    .topbar {
      grid-template-columns: 1fr;
    }

    .brand,
    .transport-cell,
    .preset-block,
    .engine-block {
      grid-column: 1;
    }

    .transport,
    .engine-row {
      flex-wrap: wrap;
    }
  }
</style>
