import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

// BASE_PATH is set by the deployment, e.g. /renovate-repair for GitHub Pages
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  server: { host: '127.0.0.1', port: 4321 },
  vite: { plugins: [tailwindcss()] },
});
