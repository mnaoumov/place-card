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
  isFollowable,
  MAX_REDIRECTS
} from './expand.ts';

const SHORT = 'https://maps.app.goo.gl/abc123';
const PLACE = 'https://www.google.com/maps/place/Palacio+de+Bellas+Artes/@19.4352,-99.1412,17z';

type FakeFetch = FetchLink & OpenedLog;

interface OpenedLog {
  readonly opened: string[];
}

function fakeFetch(redirects: Map<string, string>): FakeFetch {
  const opened: string[] = [];

  function fetchLink(url: URL): Promise<Response> {
    opened.push(url.href);
    const location = redirects.get(url.href);
    return Promise.resolve(location === undefined ? new Response('page', { status: 200 }) : new Response(null, { headers: { location }, status: 302 }));
  }

  return Object.assign(fetchLink, { opened });
}

function notModified(): Promise<Response> {
  return Promise.resolve(new Response(null, { status: 304 }));
}

describe('isFollowable', () => {
  it.each([
    SHORT,
    'https://maps.apple/p/abc',
    'https://maps.apple.com/place?coordinate=19.4,-99.1',
    'https://maps.google.com/?q=19.4,-99.1',
    'https://goo.gl/maps/abc',
    'https://www.google.com/maps',
    PLACE,
    'https://www.google.com.mx/maps/place/x'
  ])('follows %s', (link) => {
    expect(isFollowable(new URL(link))).toBe(true);
  });

  it.each([
    SHORT.replace('https:', 'http:'),
    'https://example.com/maps/x',
    'https://goo.gl/abc',
    'https://www.google.com/search?q=x',
    'https://www.google.com/mapsx',
    'https://user:pass@maps.app.goo.gl/abc',
    'https://maps.app.goo.gl:8443/abc',
    'https://consent.google.com/ml?continue=x'
  ])('refuses %s', (link) => {
    expect(isFollowable(new URL(link))).toBe(false);
  });
});

describe('expandLink', () => {
  it('follows a short link to the page it stands for', async () => {
    const fetchLink = fakeFetch(new Map([[SHORT, PLACE]]));

    const result = await expandLink({ fetchLink, link: SHORT });

    expect(result).toEqual({ redirects: [PLACE], status: 200, stop: ExpandStop.Final, url: PLACE });
    expect(fetchLink.opened).toEqual([SHORT, PLACE]);
  });

  it('resolves a relative redirect against the link it came from', async () => {
    const fetchLink = fakeFetch(new Map([[SHORT, '/maps/place/x']]));

    const result = await expandLink({ fetchLink, link: SHORT });

    expect(result.url).toBe('https://maps.app.goo.gl/maps/place/x');
  });

  it('reads a consent redirect without opening it', async () => {
    const consent = `https://consent.google.com/ml?continue=${encodeURIComponent(PLACE)}&gl=MX`;
    const fetchLink = fakeFetch(new Map([[SHORT, consent]]));

    const result = await expandLink({ fetchLink, link: SHORT });

    expect(result).toEqual({ redirects: [PLACE], status: 302, stop: ExpandStop.Consent, url: PLACE });
    expect(fetchLink.opened).toEqual([SHORT]);
  });

  it('stops at a consent redirect whose target is not a maps link', async () => {
    const consent = 'https://consent.google.com/ml?continue=https://example.com/';
    const fetchLink = fakeFetch(new Map([[SHORT, consent]]));

    const result = await expandLink({ fetchLink, link: SHORT });

    expect(result.stop).toBe(ExpandStop.OtherHost);
    expect(result.url).toBe(consent);
    expect(fetchLink.opened).toEqual([SHORT]);
  });

  it('returns a link on another host without opening it', async () => {
    const fetchLink = fakeFetch(new Map([[SHORT, 'https://example.com/elsewhere']]));

    const result = await expandLink({ fetchLink, link: SHORT });

    expect(result.stop).toBe(ExpandStop.OtherHost);
    expect(result.url).toBe('https://example.com/elsewhere');
    expect(fetchLink.opened).toEqual([SHORT]);
  });

  it(`follows at most ${String(MAX_REDIRECTS)} redirects`, async () => {
    const chain = Array.from({ length: MAX_REDIRECTS + 2 }, (_, index) => `https://maps.app.goo.gl/step${String(index)}`);
    const fetchLink = fakeFetch(new Map(chain.slice(0, -1).map((link, index) => [link, chain[index + 1] ?? ''])));

    const result = await expandLink({ fetchLink, link: chain[0] ?? '' });

    expect(result.stop).toBe(ExpandStop.TooManyRedirects);
    expect(result.redirects).toHaveLength(MAX_REDIRECTS);
    expect(fetchLink.opened).toHaveLength(MAX_REDIRECTS);
  });

  it('treats a redirect with no location as the final answer', async () => {
    const result = await expandLink({ fetchLink: notModified, link: SHORT });

    expect(result).toEqual({ redirects: [], status: 304, stop: ExpandStop.Final, url: SHORT });
  });

  it.each([
    'not a link',
    'https://example.com/x',
    'data:text/plain,maps'
  ])('refuses to start from %s', async (link) => {
    const fetchLink = fakeFetch(new Map());

    await expect(expandLink({ fetchLink, link })).rejects.toBeInstanceOf(ExpandInputError);
    expect(fetchLink.opened).toEqual([]);
  });
});
