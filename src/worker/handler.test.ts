import {
  describe,
  expect,
  it
} from 'vitest';

import type {
  ColoniaChoice,
  GeoPoint,
  LookupPlace
} from '../shared/place.ts';
import type {
  Env,
  RateLimitOutcome
} from './handler.ts';
import type { Geocoder } from './lookup.ts';

import {
  createColoniaFinder,
  createGeocoder,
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
      COLONIAS_RATE_LIMIT: {
        limit: ({ key }): Promise<RateLimitOutcome> => {
          limitedKeys.push(`colonias:${key}`);
          return Promise.resolve({ success: isAllowed });
        }
      },
      EXPAND_RATE_LIMIT: {
        limit: ({ key }): Promise<RateLimitOutcome> => {
          limitedKeys.push(key);
          return Promise.resolve({ success: isAllowed });
        }
      },
      LOOKUP_RATE_LIMIT: {
        limit: ({ key }): Promise<RateLimitOutcome> => {
          limitedKeys.push(`lookup:${key}`);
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

function postColonias(body: string): Request {
  return new Request(`${ORIGIN}/api/colonias`, { body, headers: { 'cf-connecting-ip': '203.0.113.7' }, method: 'POST' });
}

function postLookup(body: string): Request {
  return new Request(`${ORIGIN}/api/lookup`, { body, headers: { 'cf-connecting-ip': '203.0.113.7' }, method: 'POST' });
}

function servePage(): Promise<Response> {
  return Promise.resolve(new Response('<html></html>', { headers: { 'content-type': 'text/html' } }));
}

describe('handleRequest', () => {
  it('expands a posted link', async () => {
    const harness = createHarness();

    const response = await handleRequest({ env: harness.env, fetchLink, findColonias: null, geocoder: null, request: post(JSON.stringify({ url: SHORT })) });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ redirects: [PLACE], status: 301, stop: 'expanded', url: PLACE });
    expect(harness.limitedKeys).toEqual(['203.0.113.7']);
  });

  it('refuses GET, so a place never sits in a logged address', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: new Request(`${ORIGIN}/api/expand?url=${SHORT}`) });

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
  });

  it('answers 429 once the client is over its limit', async () => {
    const response = await handleRequest({ env: createHarness(false).env, fetchLink, findColonias: null, geocoder: null, request: post(JSON.stringify({ url: SHORT })) });

    expect(response.status).toBe(429);
  });

  it('counts a request without a client address under one shared key', async () => {
    const harness = createHarness();
    const request = new Request(`${ORIGIN}/api/expand`, { body: JSON.stringify({ url: SHORT }), method: 'POST' });

    await handleRequest({ env: harness.env, fetchLink, findColonias: null, geocoder: null, request });

    expect(harness.limitedKeys).toEqual(['unknown']);
  });

  it('refuses a body over the size limit', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: post('x'.repeat(MAX_BODY_BYTES + 1)) });

    expect(response.status).toBe(413);
  });

  it.each([
    'not json',
    'null',
    '"text"',
    '{}',
    '{"url":5}'
  ])('refuses the body %s', async (body) => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: post(body) });

    expect(response.status).toBe(400);
  });

  it('refuses a link that is not on a maps host', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: post(JSON.stringify({ url: 'https://example.com/' })) });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Only https maps short links are expanded.' });
  });

  it('answers 502 when the maps site cannot be reached', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink: failingFetch, findColonias: null, geocoder: null, request: post(JSON.stringify({ url: SHORT })) });

    expect(response.status).toBe(502);
  });

  it('answers 404 for any other API path', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: new Request(`${ORIGIN}/api/other`) });

    expect(response.status).toBe(404);
  });

  it('serves the page for every other path', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: new Request(`${ORIGIN}/`) });

    expect(await response.text()).toBe('<html></html>');
  });

  it('sends a share the service worker missed back home, without reading it', async () => {
    const request = new Request(`${ORIGIN}/share`, { body: 'text=secret', method: 'POST' });

    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request });

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`${ORIGIN}/?share=missed`);
    expect(request.bodyUsed).toBe(false);
  });
});

describe('handleRequest /api/lookup', () => {
  const PLACE_FOUND: LookupPlace = {
    address: {
      city: 'Ciudad de México',
      country: 'México',
      countryCode: 'MX',
      houseNumber: '1',
      neighbourhood: 'Centro',
      postalCode: '06050',
      state: 'Ciudad de México',
      street: 'Avenida Juárez'
    },
    formatted: 'Avenida Juárez 1, Centro, 06050 Ciudad de México, México',
    name: 'Palacio de Bellas Artes',
    point: { lat: 19.4352, lon: -99.1412 }
  };

  function createGeocoderSpy(calls: string[]): Geocoder {
    return {
      reverse: (point: GeoPoint): Promise<readonly LookupPlace[]> => {
        calls.push(`reverse ${String(point.lat)},${String(point.lon)}`);
        return Promise.resolve([PLACE_FOUND]);
      },
      search: (query: string): Promise<readonly LookupPlace[]> => {
        calls.push(`search ${query}`);
        return Promise.resolve([PLACE_FOUND]);
      }
    };
  }

  it('searches for a text', async () => {
    const calls: string[] = [];
    const harness = createHarness();

    const response = await handleRequest({
      env: harness.env,
      fetchLink,
      findColonias: null,
      geocoder: createGeocoderSpy(calls),
      request: postLookup(JSON.stringify({ query: ' Bellas Artes ' }))
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ places: [PLACE_FOUND] });
    expect(calls).toEqual(['search Bellas Artes']);
    expect(harness.limitedKeys).toEqual(['lookup:203.0.113.7']);
  });

  it('names a point', async () => {
    const calls: string[] = [];

    await handleRequest({
      env: createHarness().env,
      fetchLink,
      findColonias: null,
      geocoder: createGeocoderSpy(calls),
      request: postLookup(JSON.stringify({ point: { lat: 19.4, lon: -99.1 } }))
    });

    expect(calls).toEqual(['reverse 19.4,-99.1']);
  });

  it('refuses GET', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: new Request(`${ORIGIN}/api/lookup`) });

    expect(response.status).toBe(405);
  });

  it('answers 429 once the client is over its limit', async () => {
    const response = await handleRequest({ env: createHarness(false).env, fetchLink, findColonias: null, geocoder: null, request: postLookup('{"query":"x"}') });

    expect(response.status).toBe(429);
  });

  it('refuses a body over the size limit', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: postLookup('x'.repeat(MAX_BODY_BYTES + 1)) });

    expect(response.status).toBe(413);
  });

  it('refuses a body that is not a lookup', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: postLookup('{"query":""}') });

    expect(response.status).toBe(400);
  });

  it('answers 503 while no lookup service is set up', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: postLookup('{"query":"x"}') });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Address lookups are not set up yet.' });
  });

  it('answers 502 when the service fails', async () => {
    const geocoder: Geocoder = {
      reverse: () => Promise.reject(new Error('down')),
      search: () => Promise.reject(new Error('down'))
    };

    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder, request: postLookup('{"query":"x"}') });

    expect(response.status).toBe(502);
  });
});

describe('createGeocoder', () => {
  it('makes none without a key', () => {
    expect(createGeocoder(createHarness().env)).toBeNull();
    expect(createGeocoder({ ...createHarness().env, GEOAPIFY_API_KEY: '  ' })).toBeNull();
  });

  it('makes one with a key', () => {
    expect(createGeocoder({ ...createHarness().env, GEOAPIFY_API_KEY: 'key' })).not.toBeNull();
  });
});

describe('handleRequest /api/colonias', () => {
  const CHOICE: ColoniaChoice = { name: 'Barrio de Guadalupe', postalCode: '29230' };
  const POINT_BODY = '{"point":{"lat":1,"lon":1}}';

  it('offers the colonias near a point', async () => {
    const asked: GeoPoint[] = [];
    const harness = createHarness();

    const response = await handleRequest({
      env: harness.env,
      fetchLink,
      findColonias: (point) => {
        asked.push(point);
        return Promise.resolve([CHOICE]);
      },
      geocoder: null,
      request: postColonias(JSON.stringify({ point: { lat: 16.73, lon: -92.63 } }))
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ choices: [CHOICE] });
    expect(asked).toEqual([{ lat: 16.73, lon: -92.63 }]);
    expect(harness.limitedKeys).toEqual(['colonias:203.0.113.7']);
  });

  it('refuses a text, since only a point has neighbours', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: postColonias('{"query":"x"}') });

    expect(response.status).toBe(400);
  });

  it('refuses GET and answers 429 over the limit', async () => {
    const get = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: new Request(`${ORIGIN}/api/colonias`) });
    const limited = await handleRequest({ env: createHarness(false).env, fetchLink, findColonias: null, geocoder: null, request: postColonias(POINT_BODY) });

    expect(get.status).toBe(405);
    expect(limited.status).toBe(429);
  });

  it('answers 503 while no token is set', async () => {
    const response = await handleRequest({ env: createHarness().env, fetchLink, findColonias: null, geocoder: null, request: postColonias(POINT_BODY) });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Colonia choices are not set up yet.' });
  });

  it('answers 502 when the directory fails', async () => {
    const response = await handleRequest({
      env: createHarness().env,
      fetchLink,
      findColonias: () => Promise.reject(new Error('down')),
      geocoder: null,
      request: postColonias(POINT_BODY)
    });

    expect(response.status).toBe(502);
  });
});

describe('createColoniaFinder', () => {
  it('makes none without a token, and one with it', () => {
    expect(createColoniaFinder(createHarness().env)).toBeNull();
    expect(createColoniaFinder({ ...createHarness().env, DENUE_TOKEN: ' ' })).toBeNull();
    expect(createColoniaFinder({ ...createHarness().env, DENUE_TOKEN: 'token' })).not.toBeNull();
  });
});
