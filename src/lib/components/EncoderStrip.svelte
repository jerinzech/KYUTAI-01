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
    { id: 'bass', label: 'bass' },
    { id: 'keys', label: 'keys' },
    { id: 'vox', label: 'vox' },
    { id: 'perc', label: 'perc' }
  ];

  /* While any solo is engaged, every non-soloed stem is silent — dim their
     keys + LEDs to match the audio engine and the OLED stem display. */
  const anySolo = $derived(stems.some((s) => params.stemsSolo[s.id]));

  const stemColors: Record<StemId, string> = {
    bass: '#2f7cf6',
    keys: '#23a57d',
    vox: '#d99326',
    perc: '#ff4d00'
  };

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

<section class="strip" aria-label="Synth parameters and stem mixer">
  <div class="knobs">
    <RotaryKnob
      label="bpm"
      value={params.bpm}
      min={70}
      max={160}
      step={1}
      defaultValue={112}
      accentColor="#2f7cf6"
      formatValue={formatBpm}
      onChange={(value) => changeParam('bpm', value)}
    />
    <RotaryKnob
      label="quant"
      value={params.quantize}
      min={0}
      max={100}
      step={1}
      defaultValue={75}
      accentColor="#23a57d"
      formatValue={formatPercent}
      onChange={(value) => changeParam('quantize', value)}
    />
    <RotaryKnob
      label="crush"
      value={params.rvqCrush}
      min={0}
      max={100}
      step={1}
      defaultValue={0}
      accentColor="#d99326"
      formatValue={formatRvq}
      onChange={(value) => changeParam('rvqCrush', value)}
    />
    <RotaryKnob
      label="space"
      value={params.space}
      min={0}
      max={100}
      step={1}
      defaultValue={30}
      accentColor="#ff4d00"
      formatValue={formatPercent}
      onChange={(value) => changeParam('space', value)}
    />
  </div>

  <div class="stems">
    {#each stems as stem}
      {@const muted = params.stemsMuted[stem.id]}
      {@const solo = params.stemsSolo[stem.id]}
      {@const isSelected = selectedStem === stem.id}
      {@const effectivelyMuted = anySolo ? !solo : muted}
      <div class="stem">
        <button
          type="button"
          class="stem-key"
          class:muted={effectivelyMuted}
          class:selected={isSelected}
          aria-pressed={!muted}
          aria-label={`${stem.label} ${muted ? 'muted' : 'active'}`}
          title={`${stem.label}: ${muted ? 'muted' : 'active'} · shift+click to solo`}
          onclick={(event) => handleStemClick(stem.id, event)}
        >
          <span
            class="stem-led"
            class:muted={effectivelyMuted}
            style={`--stem-accent: ${stemColors[stem.id]}`}
            aria-hidden="true"
          ></span>
          <span class="stem-name">{stem.label}</span>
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
          solo
        </button>
      </div>
    {/each}
  </div>
</section>

<style>
  .strip {
    display: grid;
    grid-template-columns: minmax(0, 1.32fr) minmax(0, 1fr);
    gap: 20px;
    padding: 12px 0;
    border-top: 1px solid var(--kt-hairline);
    border-bottom: 1px solid var(--kt-hairline);
    color: var(--kt-ink);
    font-family: var(--kt-font-sans);
  }

  .knobs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
    justify-items: center;
    align-items: center;
  }

  .stems {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
    padding-left: 18px;
    border-left: 1px solid var(--kt-hairline);
  }

  .stem {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .stem-key {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 0;
    min-height: 68px;
    padding: 8px 2px;
    border: 1px solid #d4d1c9;
    border-radius: 8px;
    background: var(--kt-key);
    color: var(--kt-ink);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    box-shadow: 0 3px 0 #d0cdc5;
    transition:
      transform var(--kt-press-duration) var(--kt-press-ease),
      box-shadow var(--kt-press-duration) var(--kt-press-ease),
      border-color 150ms var(--kt-ease-out),
      background-color 150ms var(--kt-ease-out);
  }

  .stem-key:active {
    transform: translateY(2px);
    box-shadow: 0 1px 0 #d0cdc5;
  }

  .stem-key.selected {
    border: 1.5px solid var(--kt-ink);
  }

  .stem-key.muted {
    background: #e6e4dd;
    box-shadow: inset 0 1px 2px rgb(24 24 26 / 0.08);
  }

  .stem-led {
    width: 8px;
    height: 8px;
    flex: none;
    border-radius: 50%;
    background: var(--stem-accent);
    transition: background-color 150ms var(--kt-ease-out);
  }

  .stem-led.muted {
    background: #cbc8bf;
  }

  .stem-name {
    overflow: hidden;
    font-size: 13px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.02em;
    text-overflow: ellipsis;
    text-transform: lowercase;
    white-space: nowrap;
  }

  .stem-key.muted .stem-name {
    color: var(--kt-muted);
  }

  .solo {
    height: 24px;
    flex: none;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: var(--kt-well);
    color: var(--kt-muted);
    font-family: var(--kt-font-sans);
    font-size: 11px;
    font-weight: 600;
    line-height: 1;
    letter-spacing: 0.04em;
    text-transform: lowercase;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      background-color 150ms var(--kt-ease-out),
      color 150ms var(--kt-ease-out);
  }

  .solo.on {
    background: var(--kt-signal);
    color: #ffffff;
  }

  .solo:active {
    transform: translateY(1px) scale(0.97);
  }

  @media (hover: hover) and (pointer: fine) {
    .stem-key:not(.muted):hover {
      background: var(--kt-cream);
    }

    .solo:not(.on):hover {
      color: var(--kt-ink);
    }
  }

  @media (max-width: 720px) {
    .strip {
      grid-template-columns: 1fr;
    }

    .stems {
      padding-top: 12px;
      padding-left: 0;
      border-top: 1px solid var(--kt-hairline);
      border-left: 0;
    }
  }

  @media (max-width: 420px) {
    .knobs,
    .stems {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      row-gap: 10px;
    }
  }
</style>
