import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import process from 'node:process';

/**
 * Configurable deploy base path, e.g. `BASE_PATH=/KYUTAI-01 vite build` for GitHub Pages.
 * Must be `''` (served from the domain root) or start with `/` and not end with `/`.
 */
const rawBase = process.env.BASE_PATH || '';
const base = (rawBase === '' ? '' : `/${rawBase.replace(/^\/+/, '').replace(/\/+$/, '')}`) as
  | ''
  | `/${string}`;

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      // SvelteKit 3 reads all kit config from this plugin call; `svelte.config.js`
      // is no longer supported, so this file is the single source of truth.
      paths: { base },
      adapter: adapter({
        pages: 'build',
        assets: 'build',
        fallback: 'index.html',
        precompress: false,
        strict: true
      })
    })
  ]
});
