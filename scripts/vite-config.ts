/**
 * @file
 *
 * Vite configuration: builds the page from `src/page` into `dist`, which the Worker serves.
 */

import { defineConfig } from 'vite';

export const config = defineConfig({
  build: {
    emptyOutDir: true,
    outDir: '../../dist'
  },
  root: 'src/page'
});
