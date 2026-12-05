import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    setupFiles: ['tests/setup.ts'],
    projects: [
      { extends: true, test: { name: 'unit', exclude: [...configDefaults.exclude, '**/*.dom.test.ts'] } },
      { extends: true, resolve: { conditions: ['browser'] }, test: { name: 'dom', include: ['tests/**/*.dom.test.ts'], environment: './tests/dom-environment.ts' } },
    ],
  },
});
