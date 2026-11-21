<script lang="ts">
  import type { StemId, SynthParams } from '../types';
  import RotaryKnob from './RotaryKnob.svelte';

  type KnobParam = 'bpm' | 'quantize' | 'rvqCrush' | 'space';

  interface Props {
    params: SynthParams;
    selectedStem?: StemId | null;
    onChangeParam: (param: KnobParam, value: number) => void;
    onToggleMute: (stem: StemId) => void;
    onToggleSolo: (stem: StemId) => void;
    onClickSound: () => void;
  }

  let {
    params,
    selectedStem = null,
    onChangeParam,
    onToggleMute,
    onToggleSolo,
    onClickSound
  }: Props = $props();

  const stems: { id: StemId; label: string }[] = [
    { id: 'bass', label: 'BASS' },
    { id: 'keys', label: 'KEYS' },
    { id: 'vox', label: 'VOX' },
    { id: 'perc', label: 'PERC' }
  ];

  let lastPing = 0;

  function ping() {
    const now = Date.now();
    if (now - lastPing > 120) {
      lastPing = now;
      onClickSound();
    }
  }

  function changeParam(param: KnobParam, value: number) {
    ping();
    onChangeParam(param, value);
  }

  function handleStemClick(stem: StemId, event: MouseEvent) {
    onClickSound();
    if (event.shiftKey) onToggleSolo(stem);
    else onToggleMute(stem);
  }

  function handleSolo(stem: StemId) {
    onClickSound();
    onToggleSolo(stem);
  }

  function formatBpm(value: number) {
    return `${Math.round(value)}`;
  }

  function formatPercent(value: number) {
    return `${Math.round(value)}%`;
  }

  function formatRvq(value: number) {
    return `${Math.max(1, Math.round(8 - (value / 100) * 7))}L`;
  }
</script>

<section class="strip kt-bevel-raised" aria-label="Zone C, synth parameters and stem mixer">
  <div class="section">
    <div class="section-head">
      <span class="micro-label">SYNTH PARAMS</span>
      <span class="hint">DRAG · SHIFT FINE</span>
    </div>

    <div class="knobs">
      <RotaryKnob
        label="BPM"
        value={params.bpm}
        min={70}
        max={160}
        step={1}
        defaultValue={112}
        accentColor="#FF4D00"
        formatValue={formatBpm}
        onChange={(value) => changeParam('bpm', value)}
      />
      <RotaryKnob
        label="QUANTIZE"
        value={params.quantize}
        min={0}
        max={100}
        step={1}
        defaultValue={75}
        accentColor="#4FC8C2"
        formatValue={formatPercent}
        onChange={(value) => changeParam('quantize', value)}
      />
      <RotaryKnob
        label="RVQ / CRUSH"
        value={params.rvqCrush}
        min={0}
        max={100}
        step={1}
        defaultValue={0}
        accentColor="#E2481C"
        formatValue={formatRvq}
        onChange={(value) => changeParam('rvqCrush', value)}
      />
      <RotaryKnob
        label="SPACE"
        value={params.space}
        min={0}
        max={100}
        step={1}
        defaultValue={30}
        accentColor="#B9E7CF"
        formatValue={formatPercent}
        onChange={(value) => changeParam('space', value)}
      />
    </div>
  </div>

  <div class="section stems-section">
    <div class="section-head">
      <span class="micro-label">STEM BUS</span>
      <span class="hint">CLICK MUTE · S SOLO</span>
    </div>

    <div class="stems">
      {#each stems as stem}
        {@const muted = params.stemsMuted[stem.id]}
        {@const solo = params.stemsSolo[stem.id]}
        {@const isSelected = selectedStem === stem.id}
        <div class="stem" class:selected={isSelected}>
          <button
            type="button"
            class="stem-switch"
            class:muted
            aria-pressed={!muted}
            aria-label={`${stem.label} ${muted ? 'muted' : 'active'}`}
            title={`${stem.label}: ${muted ? 'muted' : 'active'} · Shift+click to solo`}
            onclick={(event) => handleStemClick(stem.id, event)}
          >
            <span class="pin" class:lit={!muted || solo} aria-hidden="true"></span>
            <span class="stem-name">{stem.label}</span>
            <span class="stem-state">{solo ? 'SOLO' : muted ? 'MUTE' : 'ON'}</span>
          </button>

          <button
            type="button"
            class="solo"
            class:on={solo}
            aria-pressed={solo}
            aria-label={`Solo ${stem.label}`}
            title={`Solo ${stem.label}`}
            onclick={() => handleSolo(stem.id)}
          >
            SOLO
          </button>
        </div>
      {/each}
    </div>
  </div>
</section>

<style>
  .strip {
    display: grid;
    grid-template-columns: minmax(0, 1.48fr) minmax(0, 1fr);
    gap: 12px;
    padding: 8px 14px 9px;
    border-radius: 4px;
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.4), transparent 48%),
      var(--kt-aluminum);
    color: var(--kt-charcoal);
    font-family: var(--kt-font-mono);
  }

  .section {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .stems-section {
    padding-left: 12px;
    border-left: 1px solid var(--kt-hairline);
    box-shadow: inset 1px 0 0 var(--kt-edge-light);
  }

  .section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
  }

  .micro-label,
  .hint {
    font-size: 8.5px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .micro-label {
    color: rgb(28 28 30 / 0.54);
  }

  .hint {
    overflow: hidden;
    color: rgb(28 28 30 / 0.38);
    font-size: 8px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-overflow: ellipsis;
  }

  .knobs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
    justify-items: center;
    align-items: center;
    flex: 1;
  }

  .stems {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
    flex: 1;
  }

  .stem {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    min-width: 0;
    padding: 3px;
    border: 1px solid rgb(28 28 30 / 0.1);
    border-radius: 3px;
    background: rgb(28 28 30 / 0.03);
    box-shadow: inset 0 1px 2px rgb(28 28 30 / 0.08);
    transition: border-color 140ms var(--kt-ease-out);
  }

  .stem.selected {
    border-color: rgb(28 28 30 / 0.34);
    background: rgb(28 28 30 / 0.055);
  }

  .stem-switch {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-width: 0;
    padding: 6px 4px;
    border: 1px solid var(--kt-hairline);
    border-radius: 2px;
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.44), transparent 58%),
      var(--kt-aluminum);
    color: var(--kt-charcoal);
    cursor: pointer;
    box-shadow:
      inset 0 1px 0 var(--kt-edge-light),
      inset 0 -1px 0 var(--kt-edge-dark),
      0 1px 1.5px rgb(28 28 30 / 0.12);
    transition:
      transform var(--kt-press-duration) var(--kt-ease-out),
      background-color 140ms var(--kt-ease-out),
      box-shadow var(--kt-press-duration) var(--kt-ease-out);
  }

  .stem-switch:active {
    transform: translateY(1px) scale(0.98);
    box-shadow: inset 0 2px 3px var(--kt-edge-dark);
  }

  .stem-switch.muted {
    background: rgb(28 28 30 / 0.045);
    box-shadow: inset 0 1px 2px rgb(28 28 30 / 0.16);
  }

  .pin {
    width: 16px;
    height: 3.5px;
    border-radius: 2px;
    background: rgb(28 28 30 / 0.2);
    box-shadow: inset 0 1px 1px rgb(0 0 0 / 0.32);
    transition:
      background-color 140ms var(--kt-ease-out),
      box-shadow 140ms var(--kt-ease-out);
  }

  .pin.lit {
    background: var(--kt-signal);
    box-shadow:
      0 0 6px rgb(255 77 0 / 0.72),
      0 0 0 1px rgb(28 28 30 / 0.22);
  }

  .stem-name {
    overflow: hidden;
    font-size: 9.5px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.1em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .stem-state {
    color: rgb(28 28 30 / 0.45);
    font-size: 7.5px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.12em;
  }

  .stem-switch.muted .stem-name {
    color: rgb(28 28 30 / 0.36);
  }

  .stem-switch.muted .stem-state {
    color: rgb(28 28 30 / 0.32);
  }

  .solo {
    height: 18px;
    flex: none;
    padding: 0;
    border: 1px solid var(--kt-hairline);
    border-radius: 2px;
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.36), transparent 60%),
      var(--kt-aluminum);
    color: rgb(28 28 30 / 0.52);
    font-family: var(--kt-font-mono);
    font-size: 8px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.12em;
    cursor: pointer;
    box-shadow:
      inset 0 1px 0 var(--kt-edge-light),
      inset 0 -1px 0 var(--kt-edge-dark);
    transition:
      transform var(--kt-press-duration) var(--kt-ease-out),
      background-color 140ms var(--kt-ease-out),
      color 140ms var(--kt-ease-out);
  }

  .solo.on {
    border-color: rgb(28 28 30 / 0.5);
    background: var(--kt-signal);
    color: var(--kt-cream);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.28),
      0 0 5px rgb(255 77 0 / 0.42);
  }

  .solo:active {
    transform: translateY(1px);
  }

  @media (hover: hover) and (pointer: fine) {
    .stem-switch:not(.muted):hover {
      background: var(--kt-cream);
    }

    .solo:not(.on):hover {
      background: var(--kt-cream);
      color: var(--kt-charcoal);
    }
  }

  @media (max-width: 720px) {
    .strip {
      grid-template-columns: 1fr;
    }

    .stems-section {
      padding-top: 8px;
      padding-left: 0;
      border-top: 1px solid var(--kt-hairline);
      border-left: 0;
      box-shadow: inset 0 1px 0 var(--kt-edge-light);
    }
  }

  @media (max-width: 460px) {
    .knobs,
    .stems {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      row-gap: 8px;
    }
  }
</style>
