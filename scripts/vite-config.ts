/**
 * @file
 *
 * Vite configuration: builds the page from `src/page` into `dist`, which the Worker serves. The service worker is
 * its own entry, written as `sw.js` at the root so its scope is the whole site.
 */

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const SERVICE_WORKER_ENTRY = 'sw';
// MapLibre is one deferred chunk of about 1.1 MB, loaded only when a map is opened.
const CHUNK_SIZE_WARNING_LIMIT_KB = 1200;

export const config = defineConfig({
  build: {
    chunkSizeWarningLimit: CHUNK_SIZE_WARNING_LIMIT_KB,
    // eslint-disable-next-line unicorn/name-replacements -- `emptyOutDir` is a Vite build option name.
    emptyOutDir: true,
    // eslint-disable-next-line unicorn/name-replacements -- `outDir` is a Vite build option name.
    outDir: '../../dist',
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('../src/page/index.html', import.meta.url)),
        [SERVICE_WORKER_ENTRY]: fileURLToPath(new URL('../src/page/sw.ts', import.meta.url))
      },
      output: {
        entryFileNames: (chunk) => chunk.name === SERVICE_WORKER_ENTRY ? 'sw.js' : 'assets/[name]-[hash].js'
      }
    }
  },
  root: 'src/page'
});
