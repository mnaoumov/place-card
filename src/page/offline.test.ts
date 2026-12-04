import {
  describe,
  expect,
  it
} from 'vitest';

import {
  getCacheStrategy,
  isStaleAsset,
  readShellFiles
} from './offline.ts';

const ORIGIN = 'https://place.mnaoumov.dev';

describe('getCacheStrategy', () => {
  it.each([
    ['/', 'GET', 'network-first'],
    ['/?share=1', 'GET', 'network-first'],
    ['/manifest.webmanifest', 'GET', 'network-first'],
    ['/assets/main-abc123.js', 'GET', 'cache-first'],
    ['/api/lookup', 'POST', null],
    ['/api/anything', 'GET', null],
    ['/share', 'POST', null],
    ['/share', 'GET', null],
    ['/sw.js', 'GET', null]
  ])('answers %s %s with %s', (path, method, strategy) => {
    expect(getCacheStrategy(new URL(path, ORIGIN), method, ORIGIN)).toBe(strategy);
  });

  it('leaves other sites to the network', () => {
    expect(getCacheStrategy(new URL('https://tiles.openfreemap.org/styles/liberty'), 'GET', ORIGIN)).toBeNull();
  });
});

describe('readShellFiles', () => {
  it('lists the page files the HTML names, once each', () => {
    const html = `
      <link rel="manifest" href="/manifest.webmanifest" />
      <link rel="icon" href="/icon-192.png" type="image/png" />
      <link rel="apple-touch-icon" href="/icon-192.png" />
      <script type="module" crossorigin src="/assets/main-abc123.js"></script>
      <link rel="stylesheet" crossorigin href="./assets/main-def456.css">
      <a href="https://www.geoapify.com/">Geoapify</a>
      <a href="/">Home</a>`;

    expect(readShellFiles(html, `${ORIGIN}/`)).toEqual([
      '/manifest.webmanifest',
      '/icon-192.png',
      '/assets/main-abc123.js',
      '/assets/main-def456.css'
    ]);
  });
});

describe('isStaleAsset', () => {
  it('drops only built assets the page no longer names', () => {
    const shell = ['/assets/main-new.js'];

    expect(isStaleAsset('/assets/main-old.js', shell)).toBe(true);
    expect(isStaleAsset('/assets/main-new.js', shell)).toBe(false);
    expect(isStaleAsset('/', shell)).toBe(false);
  });
});
