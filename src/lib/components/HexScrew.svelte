<script lang="ts">
  interface Props {
    size?: number;
  }

  let { size = 12 }: Props = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 12 12"
  fill="none"
  xmlns="http://www.w3.org/2000/svg"
  aria-hidden="true"
  focusable="false"
  class="hex-screw"
  shape-rendering="geometricPrecision"
>
  <!-- machined hex head -->
  <path
    d="M6 0.9 10.4 3.45v5.1L6 11.1 1.6 8.55v-5.1L6 0.9Z"
    fill="#D8D5CE"
    stroke="#1C1C1E"
    stroke-opacity="0.42"
    stroke-width="0.7"
  />
  <!-- lit top bevel -->
  <path
    d="M6 1.55 9.8 3.75v0.9L6 2.5 2.2 4.65v-0.9L6 1.55Z"
    fill="#F7F5F0"
    fill-opacity="0.85"
  />
  <!-- shadowed bottom bevel -->
  <path
    d="M2.2 7.55 6 9.75l3.8-2.2v0.85L6 10.55l-3.8-2.15V7.55Z"
    fill="#1C1C1E"
    fill-opacity="0.26"
  />
  <!-- recessed hex socket -->
  <path
    d="M6 3.35 8.25 4.65v2.7L6 8.65 3.75 7.35v-2.7L6 3.35Z"
    fill="#B9B6AF"
    stroke="#1C1C1E"
    stroke-opacity="0.5"
    stroke-width="0.6"
  />
  <!-- socket top shadow -->
  <path
    d="M6 3.9 7.75 4.9v0.45L6 4.4 4.25 5.35V4.9L6 3.9Z"
    fill="#1C1C1E"
    fill-opacity="0.24"
  />
  <!-- drive slot -->
  <path
    d="M4.9 5.2 7.1 6.8"
    stroke="#1C1C1E"
    stroke-opacity="0.58"
    stroke-width="0.75"
    stroke-linecap="round"
  />
</svg>

<style>
  .hex-screw {
    display: block;
    flex: none;
    overflow: visible;
  }
</style>
