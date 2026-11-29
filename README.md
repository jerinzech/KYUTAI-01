# KT-01 // Kyutai Neural Sampler

KT-01 is a browser-native neural sampler workstation inspired by Teenage Engineering pocket hardware, built with Svelte 5, SvelteKit, Tailwind CSS v4, and Tone.js. It pairs a flush HiDPI vector AMOLED display and interactive 4-bar sequencer inside an anodized aluminum unibody layout with a 4-stem Web Audio synthesizer, Mimi RVQ codebook crush metering, hum-to-MIDI microphone capture, and Pocket Vox phrase-to-chop synthesis—running 100% locally in the browser with zero external audio files required.

**Demo video:** [`static/kt-01-demo.mp4`](static/kt-01-demo.mp4)

## Features

- **HiDPI Vector AMOLED Display**: 60fps `devicePixelRatio`-scaled HTML5 2D Canvas with sample-accurate `Tone.now()` playhead tracking, color-coded 4-lane note blocks, live recording oscilloscope, 8-layer Mimi RVQ meters, and scrolling hex token telemetry.
- **Interactive 4-Bar (64-Step) Timeline**: Click or drag on the bar ruler to seek, `Shift+drag` to set custom loop regions, click to add or delete notes, drag horizontally to move steps, drag right edges to resize duration, and `Shift+drag` vertically to transpose pitch—with 20-step `undo`, loop range presets (`all`, `1`, `2`, `3`, `4`), and live `overdub`.
- **4-Stem Synth & Color-Coded Encoders**: Synthesized `bass` (acid + sub), `keys` (poly synth), `vox` (4-slice vocal chops), and `perc` (kick, snare, clap, closed/open hats, rim, shaker) with per-stem Mute/Solo chiclets and synchronized `bpm`, `quant`, `crush`, and `space` (reverb + delay) rotary encoders.
- **3 Distinct Built-In Preset Modes**:
  - `01 hum` (`hum-bass`, 116 BPM) — A-minor acid electro-funk with rolling octave bass, arpeggiated sparks, minor-9th stabs, and broken electro drums.
  - `02 vox` (`vox-chop`, 128 BPM) — F-minor UK Garage / 2-step vocal chopper with bouncy sub-bass, jazzy offbeat stabs, stuttered vocal chops, and skipped-beat 2-step drums.
  - `03 dub` (`dub-keys`, 92 BPM) — C-minor half-time dub with subterranean bass, velocity-decayed chord skank echoes, ethereal vocal pads, and one-drop drums.
- **Playable Chiclet Keybed & Pocket Vox**: 13-key C4–C5 keyboard (`A W S E D F T G Y H U J K`) with `synth` / `chop` modes, 4 vocal chop pads (`Z X C V`), `Space` transport toggle, and a Pocket Vox phrase bar that synthesizes 4 playable syllable chops on the fly.
- **Hum Capture (`REC`)**: 4-beat count-in + 4-bar mic capture with local autocorrelation pitch-to-MIDI transcription (or optional live Kyutai backend).

## Quickstart

```bash
bun install
bun run dev
```

Open the local URL printed by Vite and click **PLAY** (or press **Space**) to unlock Web Audio and start the groove immediately.

## Typecheck & Production Build

```bash
bun run check
bun run build
```

`bun run build` outputs a fully static site in `build/` via `@sveltejs/adapter-static`.

## Deploy & Share

> **Local vs. Live Mode:** `local` mode (the default) runs 100% client-side in Web Audio and works on any static host with no server required. Switching the Engine toggle to `live` mode expects a self-hosted backend exposing `POST /api/muscriptor` and `POST /api/pocket-tts`.

### Cloudflare Workers & Pages (Recommended)

[`wrangler.jsonc`](wrangler.jsonc) is preconfigured for **Cloudflare Workers Static Assets** (`assets.directory = "./build"` with SPA fallback):

- **Cloudflare Workers Builds (Git integration):**
  - **Build command:** `bun run build`
  - **Deploy command:** `npx wrangler deploy`
- **Cloudflare Pages:**
  - **Build command:** `bun run build`
  - **Build output directory:** `build`

### Netlify

[`netlify.toml`](netlify.toml) is preconfigured (`command = "bun run build"`, `publish = "build"`):

- Connect the GitHub repository in Netlify and deploy with default settings, **or**
- Run `bun run build` locally and drag-and-drop `build/` onto Netlify Drop.

### Vercel

[`vercel.json`](vercel.json) is preconfigured for static output (`"buildCommand": "bun run build"`, `"outputDirectory": "build"`):

- Import the repository in Vercel and deploy, or run `vercel --prod` from the repo root.
