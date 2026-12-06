import {
  describe,
  expect,
  it
} from 'vitest';

import type { FetchLink } from './expand.ts';

import {
  ExpandInputError,
  expandLink,
  ExpandStop,
  isFullMapsLink,
  isShortLink,
  MAX_REDIRECTS
} from './expand.ts';

// The shapes Google answered with on 2026-12-03, for a public landmark in Mexico City.
const SHORT = 'https://maps.app.goo.gl/NCuaN1DxzUisjzPx6';
const PLACE = 'https://www.google.com/maps/place/Palacio+de+Bellas+Artes/@19.4353375,-99.1411158,15z/data=!4m7!3m6!8m2!3d19.4352!4d-99.1412?entry=tts';
const SORRY = `https://www.google.com/sorry/index?continue=${encodeURIComponent(PLACE)}&q=abc`;

type FakeFetch = FetchLink & OpenedLog;

interface OpenedLog {
  readonly opened: string[];
}

function fakeFetch(redirects: Map<string, string>): FakeFetch {
  const opened: string[] = [];

  function fetchLink(url: URL): Promise<Response> {
    opened.push(url.href);
    const location = redirects.get(url.href);
    return Promise.resolve(location === undefined ? new Response('page', { status: 404 }) : new Response(null, { headers: { location }, status: 302 }));
  }

  return Object.assign(fetchLink, { opened });
}

function notModified(): Promise<Response> {
  return Promise.resolve(new Response(null, { status: 304 }));
}

describe('isShortLink', () => {
  it.each([
    SHORT,
    'https://MAPS.APP.GOO.GL/abc',
    'https://maps.apple/p/abc',
    'https://goo.gl/maps/abc'
  ])('accepts %s', (link) => {
    expect(isShortLink(new URL(link))).toBe(true);
  });

  it.each([
    SHORT.replace('https:', 'http:'),
    'https://goo.gl/abc',
    'https://user:pass@maps.app.goo.gl/abc',
    'https://maps.app.goo.gl:8443/abc',
    PLACE,
    'https://example.com/maps/x'
  ])('refuses %s', (link) => {
    expect(isShortLink(new URL(link))).toBe(false);
  });
});

describe('isFullMapsLink', () => {
  it.each([
    PLACE,
    'https://www.google.com/maps',
    'https://google.com.mx/maps/place/x',
    'https://maps.google.com/?q=19.4,-99.1',
    'https://maps.google.com.mx/?q=19.4,-99.1',
    'https://maps.apple.com/place?coordinate=19.4,-99.1'
  ])('accepts %s', (link) => {
    expect(isFullMapsLink(new URL(link))).toBe(true);
  });

  it.each([
    SORRY,
    'https://www.google.com/mapsx',
    'https://www.google.com/search?q=x',
    'https://example.com/maps/x',
    SHORT,
    PLACE.replace('https:', 'http:')
  ])('refuses %s', (link) => {
    expect(isFullMapsLink(new URL(link))).toBe(false);
  });
});

describe('expandLink', () => {
  it('returns the full maps link without opening it', async () => {
    const fetchLink = fakeFetch(new Map([[SHORT, PLACE]]));

    const result = await expandLink({ fetchLink, link: SHORT });

    expect(result).toEqual({ redirects: [PLACE], status: 302, stop: ExpandStop.Expanded, url: PLACE });
    expect(fetchLink.opened).toEqual([SHORT]);
  });

  it('follows a short link that leads to another short link', async () => {
    const apple = 'https://maps.apple/p/abc';
    const fetchLink = fakeFetch(new Map([['https://goo.gl/maps/abc', apple], [apple, 'https://maps.apple.com/place?coordinate=19.4,-99.1']]));

    const result = await expandLink({ fetchLink, link: 'https://goo.gl/maps/abc' });

    expect(result.stop).toBe(ExpandStop.Expanded);
    expect(result.url).toBe('https://maps.apple.com/place?coordinate=19.4,-99.1');
    expect(fetchLink.opened).toEqual(['https://goo.gl/maps/abc', apple]);
  });

  it('resolves a relative redirect against the link it came from', async () => {
    const fetchLink = fakeFetch(new Map([['https://goo.gl/maps/abc', '/maps/def']]));

    const result = await expandLink({ fetchLink, link: 'https://goo.gl/maps/abc' });

    expect(result.redirects[0]).toBe('https://goo.gl/maps/def');
  });

  it.each([
    SORRY,
    `https://consent.google.com/ml?continue=${encodeURIComponent(PLACE)}&gl=MX`
  ])('reads the target of a check page without opening it: %s', async (checkPage) => {
    const fetchLink = fakeFetch(new Map([[SHORT, checkPage]]));

    const result = await expandLink({ fetchLink, link: SHORT });

    expect(result).toEqual({ redirects: [PLACE], status: 302, stop: ExpandStop.CheckPage, url: PLACE });
    expect(fetchLink.opened).toEqual([SHORT]);
  });

  it('returns a check page whose target is not a maps link as another host', async () => {
    const consentPage = 'https://consent.google.com/ml?continue=https://example.com/';
    const fetchLink = fakeFetch(new Map([[SHORT, consentPage]]));

    const result = await expandLink({ fetchLink, link: SHORT });

    expect(result.stop).toBe(ExpandStop.OtherHost);
    expect(result.url).toBe(consentPage);
  });

  it('returns a link on another host without opening it', async () => {
    const fetchLink = fakeFetch(new Map([[SHORT, 'https://example.com/elsewhere']]));

    const result = await expandLink({ fetchLink, link: SHORT });

    expect(result.stop).toBe(ExpandStop.OtherHost);
    expect(result.url).toBe('https://example.com/elsewhere');
    expect(fetchLink.opened).toEqual([SHORT]);
  });

  it(`opens at most ${String(MAX_REDIRECTS)} short links`, async () => {
    const chain = Array.from({ length: MAX_REDIRECTS + 2 }, (_, index) => `https://maps.app.goo.gl/step${String(index)}`);
    const fetchLink = fakeFetch(new Map(chain.slice(0, -1).map((link, index) => [link, chain[index + 1] ?? ''])));

    const result = await expandLink({ fetchLink, link: chain[0] ?? '' });

    expect(result.stop).toBe(ExpandStop.TooManyRedirects);
    expect(result.redirects).toHaveLength(MAX_REDIRECTS);
    expect(fetchLink.opened).toHaveLength(MAX_REDIRECTS);
  });

  it('reports a short link that does not redirect', async () => {
    const fetchLink = fakeFetch(new Map());

    const result = await expandLink({ fetchLink, link: SHORT });

    expect(result).toEqual({ redirects: [], status: 404, stop: ExpandStop.NoRedirect, url: SHORT });
  });

  it('treats a redirect status with no location as no redirect', async () => {
    const result = await expandLink({ fetchLink: notModified, link: SHORT });

    expect(result).toEqual({ redirects: [], status: 304, stop: ExpandStop.NoRedirect, url: SHORT });
  });

  it.each([
    'not a link',
    'https://example.com/x',
    PLACE,
    'data:text/plain,maps'
  ])('refuses to start from %s', async (link) => {
    const fetchLink = fakeFetch(new Map());

    await expect(expandLink({ fetchLink, link })).rejects.toBeInstanceOf(ExpandInputError);
    expect(fetchLink.opened).toEqual([]);
  });
});
