import { defineConfig } from 'vite';
import site from './site.config.json' with { type: 'json' };
import { siteProblem } from './src/share.ts';

export default defineConfig(({ command }) => {
  const wrong = command === 'build' && siteProblem(site.siteUrl);
  if (wrong) {
    console.error(wrong);
    process.exit(1);
  }
  return {
    // Relative base: the built site runs from any folder, GitHub Pages included.
    base: './',
    build: { target: 'es2022', assetsInlineLimit: 0 },
    server: { host: '127.0.0.1' },
    preview: { host: '127.0.0.1' },
  };
});
