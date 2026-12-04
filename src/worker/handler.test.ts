import {
  describe,
  expect,
  it
} from 'vitest';

import type {
  Env,
  RateLimitOutcome
} from './handler.ts';

import {
  handleRequest,
  MAX_BODY_BYTES
} from './handler.ts';

const ORIGIN = 'https://place.mnaoumov.dev';
const SHORT = 'https://maps.app.goo.gl/abc123';
const PLACE = 'https://www.google.com/maps/place/x';

interface Harness {
  readonly env: Env;
  readonly limitedKeys: string[];
}

function createHarness(isAllowed = true): Harness {
  const limitedKeys: string[] = [];
  return {
    env: {
      ASSETS: {
        fetch: servePage
      },
      EXPAND_RATE_LIMIT: {
        limit: ({ key }): Promise<RateLimitOutcome> => {
          limitedKeys.push(key);
          return Promise.resolve({ success: isAllowed });
        }
      }
    },
    limitedKeys
  };
}

function failingFetch(): Promise<Response> {
  return Promise.reject(new TypeError('network down'));
}

function fetchLink(url: URL): Promise<Response> {
  return Promise.resolve(url.href === SHORT ? new Response(null, { headers: { location: PLACE }, status: 301 }) : new Response('ok'));
}

function post(body: string): Request {
  return new Request(`${ORIGIN}/api/expand`, { body, headers: { 'cf-connecting-ip': '203.0.113.7' }, method: 'POST' });
}

function servePage(): Promise<Response> {
  return Promise.resolve(new Response('<html></html>', { headers: { 'content-type': 'text/html' } }));
}

describe('handleRequest', () => {
  it('expands a posted link', async () => {
    const harness = createHarness();

    const response = await handleRequest({ env: harness.env, fetchLink, request: post(JSON.stringify({ url: SHORT })) });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ redirects: [PLACE], status: 200, stop: 'final', url: PLACE });
    expect(harness.limitedKeys).toEqual(['203.0.113.7']);
  });

  it('refuses GET, so a place never sits in a logged address', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, request: new Request(`${ORIGIN}/api/expand?url=${SHORT}`) });

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
  });

  it('answers 429 once the client is over its limit', async () => {
    const response = await handleRequest({ env: createHarness(false).env, fetchLink, request: post(JSON.stringify({ url: SHORT })) });

    expect(response.status).toBe(429);
  });

  it('counts a request without a client address under one shared key', async () => {
    const harness = createHarness();
    const request = new Request(`${ORIGIN}/api/expand`, { body: JSON.stringify({ url: SHORT }), method: 'POST' });

    await handleRequest({ env: harness.env, fetchLink, request });

    expect(harness.limitedKeys).toEqual(['unknown']);
  });

  it('refuses a body over the size limit', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, request: post('x'.repeat(MAX_BODY_BYTES + 1)) });

    expect(response.status).toBe(413);
  });

  it.each([
    'not json',
    'null',
    '"text"',
    '{}',
    '{"url":5}'
  ])('refuses the body %s', async (body) => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, request: post(body) });

    expect(response.status).toBe(400);
  });

  it('refuses a link that is not on a maps host', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, request: post(JSON.stringify({ url: 'https://example.com/' })) });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Only https links on a maps host are expanded.' });
  });

  it('answers 502 when the maps site cannot be reached', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink: failingFetch, request: post(JSON.stringify({ url: SHORT })) });

    expect(response.status).toBe(502);
  });

  it('answers 404 for any other API path', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, request: new Request(`${ORIGIN}/api/other`) });

    expect(response.status).toBe(404);
  });

  it('serves the page for every other path', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, request: new Request(`${ORIGIN}/`) });

    expect(await response.text()).toBe('<html></html>');
  });
});
