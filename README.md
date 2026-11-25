# KT-01 // Kyutai Neural Sampler

KT-01 is a browser-native neural sampler workstation inspired by pocket tactile hardware, built with Svelte 5, SvelteKit, Tailwind CSS v4, and Tone.js. It pairs a real-time 1-bit Bayer-dithered OLED display and interactive 4-bar sequencer with a 4-stem Web Audio synthesizer, Mimi RVQ codebook crush metering, hum-to-MIDI microphone capture, and Pocket Vox phrase-to-chop synthesis—running 100% locally in the browser with zero external audio files required.

**Demo video:** [`static/kt-01-demo.mp4`](static/kt-01-demo.mp4) (on GitHub Pages: [`/KYUTAI-01/kt-01-demo.mp4`](https://jerinzech.github.io/KYUTAI-01/kt-01-demo.mp4))

## Features

- **1-Bit Dithered OLED Viewport**: 60fps HTML5 2D Canvas with real-time Bayer 4×4 ordered dithering, live oscilloscope during recording, Mimi RVQ 8-layer meters, and scrolling hex token telemetry.
- **Interactive 4-Bar (64-Step) Timeline**: Click or drag on the bar ruler to seek, `Shift+drag` to set custom loop regions, click/paint to add notes, right-click or click notes to delete, drag right edges to resize duration, and `Shift+drag` vertically to transpose pitch—with 20-step Undo, loop quick-bars (`ALL`, `B1–B4`), and live `OVERDUB`.
- **4-Stem Synth & Drum Engine**: Synthesized `BASS` (acid + sub), `KEYS` (poly synth), `VOX` (4-slice vocal chops), and `PERC` (kick, snare, clap, hats, rim, shaker) with per-stem Mute/Solo, `BPM`, `QUANTIZE`, `RVQ / CRUSH`, and `SPACE` (reverb + delay) rotary encoders.
- **Playable Keybed & Pocket Vox**: 13-key C4–C5 keyboard (`A W S E D F T G Y H U J K`), 4 vocal chop pads (`Z X C V`), `Space` transport toggle, and a Pocket Vox phrase input that synthesizes 4 playable syllable chops on the fly.
- **Hum Capture (`REC`)**: 4-beat count-in + 4-bar mic capture with local autocorrelation pitch-to-MIDI transcription (or optional live Kyutai backend).

## Quickstart

```bash
bun install
bun run dev
```

Open the local URL printed by Vite and click **PLAY** (or press **Space**) to unlock Web Audio and start the groove immediately.

## Production Build

```bash
bun run build
```

This generates a fully static site in `build/`. To test a GitHub Pages subpath build locally (`BASE_PATH=/KYUTAI-01`):

```bash
bun run build:pages
```

## Deploy & Share

> **Local vs. Live Mode:** `local` mode (the default) runs 100% client-side in Web Audio and works on any static host with no server required. Switching the Engine toggle to `live` mode expects a self-hosted backend exposing `POST /api/muscriptor` and `POST /api/pocket-tts`.

### GitHub Pages (Recommended)

This repository includes [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) for automatic static deployment:

1. Push `main` to GitHub (`github.com/jerinzech/KYUTAI-01`).
2. In your repository on GitHub, open **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. Push to `main` (or trigger the workflow manually from the **Actions** tab). The workflow installs dependencies with Bun, builds with `BASE_PATH=/KYUTAI-01`, and publishes `build/` to GitHub Pages.
5. Share the live app at **`https://jerinzech.github.io/KYUTAI-01/`** (demo video served at `https://jerinzech.github.io/KYUTAI-01/kt-01-demo.mp4`).

### Netlify

[`netlify.toml`](netlify.toml) is preconfigured (`command = "bun run build"`, `publish = "build"`):

- Connect the GitHub repository in Netlify and deploy with default settings, **or**
- Run `bun run build` locally and drag-and-drop the generated `build/` folder onto Netlify Drop.

### Cloudflare Pages

1. Connect the repository in **Cloudflare Dashboard → Workers & Pages → Create → Pages**.
2. Set **Build command** to `bun run build` and **Build output directory** to `build`.
3. Deploy.

### Vercel

[`vercel.json`](vercel.json) is preconfigured for static output (`"buildCommand": "bun run build"`, `"outputDirectory": "build"`):

- Import the repository in Vercel and deploy, or run `vercel --prod` from the repo root.
