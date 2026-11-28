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
      x1: 38 + Math.sin(angle) * (major ? 29 : 30.5),
      y1: 38 - Math.cos(angle) * (major ? 29 : 30.5),
      x2: 38 + Math.sin(angle) * 35,
      y2: 38 - Math.cos(angle) * 35,
      major
    };
  });

  let dragging = $state(false);
  let lastY = 0;
  let lastValue = 0;
  let activePointerId: number | null = null;
  let dialEl: HTMLElement | null = null;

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
    activePointerId = event.pointerId;
    dialEl = dial;
    /* Capture keeps the drag alive when the pointer drifts over the OLED
       canvas or off the dial — pointermove still bubbles to window. */
    try {
      dial.setPointerCapture(event.pointerId);
    } catch {
      /* best-effort: window listeners carry the drag either way */
    }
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
    if (dialEl && activePointerId !== null && dialEl.hasPointerCapture(activePointerId)) {
      try {
        dialEl.releasePointerCapture(activePointerId);
      } catch {
        /* pointer already released */
      }
    }
    activePointerId = null;
    dialEl = null;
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
    <svg class="ticks" viewBox="0 0 76 76" aria-hidden="true" focusable="false">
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

    <div class="socket" aria-hidden="true"></div>
    <div class="cap" aria-hidden="true">
      <span class="notch" style:transform={`rotate(${angle}deg)`}></span>
    </div>
  </div>

  <span class="readout">{readout}</span>
</div>

<style>
  .knob {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    width: 104px;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
  }

  .label {
    max-width: 100%;
    overflow: hidden;
    color: var(--kt-muted);
    font-family: var(--kt-font-sans);
    font-size: 12px;
    font-weight: 500;
    line-height: 1.1;
    letter-spacing: 0.04em;
    text-align: center;
    text-overflow: ellipsis;
    text-transform: lowercase;
    white-space: nowrap;
  }

  /* Custom drag surface — owns every axis (overrides the global
     touch-action: manipulation on controls). */
  .knob .dial {
    position: relative;
    width: 76px;
    height: 76px;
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
    stroke: rgb(24 24 26 / 0.16);
    stroke-width: 1;
    stroke-linecap: round;
  }

  .ticks line.major {
    stroke: rgb(24 24 26 / 0.28);
    stroke-width: 1.4;
  }

  .ticks line.active {
    stroke: var(--knob-accent);
    stroke-width: 2;
  }

  .ticks line.major.active {
    stroke-width: 2.4;
  }

  /* Circular machined socket */
  .socket {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 58px;
    height: 58px;
    margin: -29px 0 0 -29px;
    border-radius: 50%;
    background: #e3e1da;
    box-shadow:
      inset 0 1px 2px rgb(24 24 26 / 0.10),
      inset 0 -1px 0 rgb(255 255 255 / 0.7);
  }

  /* Solid matte colored cylindrical cap */
  .cap {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 52px;
    height: 52px;
    margin: -26px 0 0 -26px;
    border-radius: 50%;
    background:
      linear-gradient(155deg, rgb(255 255 255 / 0.18) 0%, transparent 55%, rgb(0 0 0 / 0.12) 100%),
      var(--knob-accent);
    box-shadow:
      0 2px 5px rgb(24 24 26 / 0.20),
      inset 0 1px 0 rgb(255 255 255 / 0.28);
    transition: box-shadow 150ms var(--kt-ease-out);
  }

  @media (hover: hover) and (pointer: fine) {
    .dial:hover .cap {
      box-shadow:
        0 3px 7px rgb(24 24 26 / 0.26),
        inset 0 1px 0 rgb(255 255 255 / 0.28);
    }
  }

  .dragging .cap {
    box-shadow:
      0 1px 3px rgb(24 24 26 / 0.30),
      inset 0 1px 0 rgb(255 255 255 / 0.28);
  }

  /* Crisp pure-white recessed position notch */
  .notch {
    position: absolute;
    inset: 0;
    transition: transform 70ms linear;
  }

  .notch::before {
    content: '';
    position: absolute;
    top: 6px;
    left: 50%;
    width: 3.5px;
    height: 14px;
    margin-left: -1.75px;
    border-radius: 2px;
    background: #ffffff;
    box-shadow: 0 1px 1px rgb(24 24 26 / 0.18);
  }

  .dragging .notch {
    transition: none;
  }

  /* Borderless tabular numeric readout */
  .readout {
    color: var(--kt-ink);
    font-family: var(--kt-font-mono);
    font-size: 14px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
    text-align: center;
  }
</style>
