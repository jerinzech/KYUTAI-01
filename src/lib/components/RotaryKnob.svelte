<script lang="ts">
  interface Props {
    label: string;
    value: number;
    min?: number;
    max?: number;
    step?: number;
    defaultValue?: number;
    accentColor?: string;
    formatValue?: (value: number) => string;
    onChange: (value: number) => void;
  }

  let {
    label,
    value,
    min = 0,
    max = 100,
    step = 1,
    defaultValue,
    accentColor = '#FF4D00',
    formatValue,
    onChange
  }: Props = $props();

  const ticks = Array.from({ length: 13 }, (_, index) => {
    const angle = ((-135 + (index / 12) * 270) * Math.PI) / 180;
    const major = index % 3 === 0;
    return {
      x1: 28 + Math.sin(angle) * (major ? 20.5 : 21.5),
      y1: 28 - Math.cos(angle) * (major ? 20.5 : 21.5),
      x2: 28 + Math.sin(angle) * 26,
      y2: 28 - Math.cos(angle) * 26,
      major
    };
  });

  let dragging = $state(false);
  let lastY = 0;
  let lastValue = 0;

  const normalized = $derived(
    max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0
  );
  const angle = $derived(-135 + normalized * 270);
  const readout = $derived(formatValue ? formatValue(value) : String(value));
  const safeStep = $derived(step > 0 ? step : 1);

  function clamp(raw: number): number {
    return Math.min(max, Math.max(min, raw));
  }

  function snap(raw: number): number {
    const snapped = min + Math.round((raw - min) / safeStep) * safeStep;
    return clamp(Number(snapped.toFixed(6)));
  }

  function commit(raw: number) {
    const next = snap(raw);
    if (next !== value) onChange(next);
  }

  function handlePointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    const dial = event.currentTarget as HTMLElement;
    dial.focus({ preventScroll: true });
    dragging = true;
    lastY = event.clientY;
    lastValue = value;
    event.preventDefault();
  }

  function handleWindowPointerMove(event: PointerEvent) {
    if (!dragging) return;
    const range = max - min;
    const precision = event.shiftKey ? 0.15 : 1;
    const delta = ((lastY - event.clientY) / 140) * range * precision;
    lastY = event.clientY;
    lastValue = clamp(lastValue + delta);
    commit(lastValue);
  }

  function handleWindowPointerEnd() {
    if (!dragging) return;
    dragging = false;
  }

  $effect(() => {
    if (!dragging) return;
    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerEnd);
    window.addEventListener('pointercancel', handleWindowPointerEnd);
    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerEnd);
      window.removeEventListener('pointercancel', handleWindowPointerEnd);
    };
  });

  function handleWheel(event: WheelEvent) {
    event.preventDefault();
    const direction = event.deltaY < 0 ? 1 : -1;
    commit(value + direction * safeStep);
  }

  function handleKeyDown(event: KeyboardEvent) {
    let next: number | null = null;
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        next = value + safeStep;
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        next = value - safeStep;
        break;
      case 'Home':
        next = min;
        break;
      case 'End':
        next = max;
        break;
      case 'PageUp':
        next = value + (max - min) / 10;
        break;
      case 'PageDown':
        next = value - (max - min) / 10;
        break;
      default:
        return;
    }
    event.preventDefault();
    commit(next);
  }

  function reset() {
    commit(defaultValue ?? min);
  }
</script>

<div class="knob" class:dragging style={`--knob-accent: ${accentColor}`}>
  <span class="label">{label}</span>

  <div
    class="dial"
    role="slider"
    tabindex="0"
    aria-label={label}
    aria-valuemin={min}
    aria-valuemax={max}
    aria-valuenow={value}
    aria-valuetext={readout}
    aria-orientation="vertical"
    title="Drag vertically · Shift for fine · Double-click to reset"
    onpointerdown={handlePointerDown}
    onkeydown={handleKeyDown}
    ondblclick={reset}
    onwheel={handleWheel}
  >
    <svg class="ticks" viewBox="0 0 56 56" aria-hidden="true" focusable="false">
      {#each ticks as tick, index}
        <line
          x1={tick.x1}
          y1={tick.y1}
          x2={tick.x2}
          y2={tick.y2}
          class:major={tick.major}
          class:active={index / 12 <= normalized + 0.001}
        />
      {/each}
    </svg>

    <div class="cap" aria-hidden="true">
      <span class="notch" style:transform={`rotate(${angle}deg)`}></span>
      <span class="hub"></span>
    </div>
  </div>

  <span class="readout">{readout}</span>
</div>

<style>
  .knob {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    width: 82px;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
  }

  .label {
    max-width: 100%;
    overflow: hidden;
    color: rgb(28 28 30 / 0.64);
    font-family: var(--kt-font-mono);
    font-size: 9px;
    font-weight: 700;
    line-height: 1.1;
    letter-spacing: 0.12em;
    text-align: center;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .dial {
    position: relative;
    width: 56px;
    height: 56px;
    border-radius: 50%;
    cursor: ns-resize;
    touch-action: none;
  }

  .dial:focus-visible {
    outline: 2px solid var(--kt-signal);
    outline-offset: 2px;
  }

  .ticks {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  .ticks line {
    stroke: rgb(28 28 30 / 0.24);
    stroke-width: 1;
    stroke-linecap: round;
  }

  .ticks line.major {
    stroke: rgb(28 28 30 / 0.36);
    stroke-width: 1.2;
  }

  .ticks line.active {
    stroke: var(--knob-accent);
    stroke-width: 1.5;
  }

  .cap {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 36px;
    height: 36px;
    margin: -18px 0 0 -18px;
    border: 1px solid rgb(28 28 30 / 0.78);
    border-radius: 50%;
    background: radial-gradient(circle at 34% 26%, #5c5c61 0%, #303034 40%, #151517 100%);
    box-shadow:
      inset 0 1px 1.5px rgb(255 255 255 / 0.3),
      inset 0 -2px 4px rgb(0 0 0 / 0.7),
      0 3px 5px rgb(28 28 30 / 0.28);
    transition: box-shadow 140ms var(--kt-ease-out);
  }

  .cap::before {
    content: '';
    position: absolute;
    inset: -3.5px;
    border: 1.25px solid var(--knob-accent);
    border-radius: 50%;
    box-shadow: 0 0 0 1px rgb(255 255 255 / 0.35);
    opacity: 0.92;
  }

  @media (hover: hover) and (pointer: fine) {
    .dial:hover .cap {
      box-shadow:
        inset 0 1px 2px rgb(255 255 255 / 0.36),
        inset 0 -2px 4px rgb(0 0 0 / 0.7),
        0 3px 7px rgb(28 28 30 / 0.35);
    }
  }

  .dragging .cap {
    box-shadow:
      inset 0 1px 2px rgb(255 255 255 / 0.34),
      inset 0 -2px 4px rgb(0 0 0 / 0.75),
      0 1px 3px rgb(28 28 30 / 0.4);
  }

  .notch {
    position: absolute;
    inset: 0;
    transition: transform 70ms linear;
  }

  .notch::before {
    content: '';
    position: absolute;
    top: 3.5px;
    left: 50%;
    width: 2px;
    height: 9px;
    margin-left: -1px;
    border-radius: 1px;
    background: var(--kt-cream);
    box-shadow: 0 0 2px rgb(0 0 0 / 0.75);
  }

  .dragging .notch {
    transition: none;
  }

  .hub {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 4.5px;
    height: 4.5px;
    margin: -2.25px 0 0 -2.25px;
    border-radius: 50%;
    background: var(--knob-accent);
    box-shadow: inset 0 1px 1px rgb(0 0 0 / 0.45);
    opacity: 0.9;
  }

  .readout {
    min-width: 42px;
    padding: 2px 6px;
    border: 1px solid rgb(28 28 30 / 0.1);
    border-radius: 2px;
    background: rgb(28 28 30 / 0.06);
    box-shadow:
      inset 0 1px 1.5px rgb(28 28 30 / 0.12),
      0 1px 0 rgb(255 255 255 / 0.55);
    color: var(--kt-charcoal);
    font-family: var(--kt-font-mono);
    font-size: 10px;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: 0.06em;
    text-align: center;
  }
</style>
