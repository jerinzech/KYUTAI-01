// Fully static SPA build (adapter-static in vite.config.ts):
// prerender the shell, then every unknown path falls back to it via
// `fallback: 'index.html'` on hosts that support it (Netlify, CF Pages, Vercel).
// Safe because window/AudioContext are only touched inside lifecycle handlers.
export const prerender = true;
export const ssr = false;
