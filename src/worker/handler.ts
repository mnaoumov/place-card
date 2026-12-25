/**
 * @file
 *
 * Answers every request the Worker gets: the helper under `/api/`, and the page for everything else.
 */

import type { FindColonias } from './denue.ts';
import type { FetchLink } from './expand.ts';
import type { Geocoder } from './lookup.ts';

import { createDenueColonias } from './denue.ts';
import {
  ExpandInputError,
  expandLink
} from './expand.ts';
import { createGeoapifyGeocoder } from './geoapify.ts';
import {
  lookUp,
  readLookupRequest
} from './lookup.ts';

/**
 * The largest request body `/api/expand`, `/api/lookup` and `/api/colonias` read, in bytes. A link or an address is far shorter.
 */
export const MAX_BODY_BYTES = 4096;

const API_PREFIX = '/api/';
const COLONIAS_PATH = '/api/colonias';
const EXPAND_PATH = '/api/expand';
const LOOKUP_PATH = '/api/lookup';
const SHARE_PATH = '/share';
const HTTP_SEE_OTHER = 303;
const HTTP_SERVICE_UNAVAILABLE = 503;
const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_METHOD_NOT_ALLOWED = 405;
const HTTP_NOT_FOUND = 404;
const HTTP_PAYLOAD_TOO_LARGE = 413;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_BAD_GATEWAY = 502;
const UNKNOWN_CLIENT = 'unknown';

/**
 * The static files built from the page.
 */
export interface AssetsBinding {
  /**
   * Answers a request from the built files.
   */
  readonly fetch: (request: Request) => Promise<Response>;
}

/**
 * Everything the Worker is given by its configuration.
 */
export interface Env {
  /**
   * The built page.
   */
  readonly ASSETS: AssetsBinding;
  /**
   * The per-minute limit on `/api/colonias`.
   */
  readonly COLONIAS_RATE_LIMIT: RateLimitBinding;
  /**
   * The DENUE API token, a Worker secret. Without it `/api/colonias` answers that colonia choices are not set up.
   */
  readonly DENUE_TOKEN?: string;
  /**
   * The per-minute limit on `/api/expand`.
   */
  readonly EXPAND_RATE_LIMIT: RateLimitBinding;
  /**
   * The Geoapify key, a Worker secret. Without it `/api/lookup` answers that lookups are not set up.
   */
  readonly GEOAPIFY_API_KEY?: string;
  /**
   * The per-minute limit on `/api/lookup`.
   */
  readonly LOOKUP_RATE_LIMIT: RateLimitBinding;
}

/**
 * Parameters for {@link handleRequest}.
 */
export interface HandleRequestParams {
  /**
   * The Worker's bindings.
   */
  readonly env: Env;
  /**
   * Opens one link without following its redirect.
   */
  readonly fetchLink: FetchLink;
  /**
   * Finds the colonias near a point, or `null` when that is not set up.
   */
  readonly findColonias: FindColonias | null;
  /**
   * The lookup service, or `null` when it is not set up.
   */
  readonly geocoder: Geocoder | null;
  /**
   * The incoming request.
   */
  readonly request: Request;
}

/**
 * A Workers rate-limit binding.
 */
export interface RateLimitBinding {
  /**
   * Counts one request for the key.
   */
  readonly limit: (options: RateLimitOptions) => Promise<RateLimitOutcome>;
}

/**
 * The key a request is counted under.
 */
export interface RateLimitOptions {
  /**
   * Who is counted.
   */
  readonly key: string;
}

/**
 * The answer of a rate-limit binding.
 */
export interface RateLimitOutcome {
  /**
   * `false` once the key went over its limit.
   */
  readonly success: boolean;
}

interface CheckedPost {
  readonly response: null | Response;
  readonly text: string;
}

interface ErrorBody {
  readonly error: string;
}

interface ExpandRequestBody {
  readonly url?: unknown;
}

/**
 * Makes the colonia finder the Worker's bindings allow.
 *
 * @param env - The bindings.
 * @returns The DENUE finder, or `null` when no token is set.
 */
export function createColoniaFinder(env: Env): FindColonias | null {
  const token = env.DENUE_TOKEN?.trim();
  return token ? createDenueColonias({ fetchUrl: async (url) => await fetch(url), token }) : null;
}

/**
 * Makes the lookup service the Worker's bindings allow.
 *
 * @param env - The bindings.
 * @returns The Geoapify geocoder, or `null` when no key is set.
 */
export function createGeocoder(env: Env): Geocoder | null {
  const apiKey = env.GEOAPIFY_API_KEY?.trim();
  return apiKey ? createGeoapifyGeocoder({ apiKey, fetchUrl: async (url) => await fetch(url) }) : null;
}

/**
 * Opens one link the way the Worker does: a plain GET that does not follow redirects.
 *
 * @param url - The link.
 * @returns The answer of the link's server.
 */
export async function fetchWithoutRedirect(url: URL): Promise<Response> {
  return await fetch(url, { redirect: 'manual' });
}

/**
 * Answers one request.
 *
 * @param params - The request, the bindings and the way to open links.
 * @returns The response.
 */
export async function handleRequest(params: HandleRequestParams): Promise<Response> {
  const { pathname } = new URL(params.request.url);

  if (pathname === EXPAND_PATH) {
    return await handleExpand(params);
  }

  if (pathname === LOOKUP_PATH) {
    return await handleLookup(params);
  }

  if (pathname === COLONIAS_PATH) {
    return await handleColonias(params);
  }

  if (pathname === SHARE_PATH && params.request.method === 'POST') {
    return handleShareFallback(params.request);
  }

  return pathname.startsWith(API_PREFIX)
    ? jsonResponse({ error: 'Not found.' }, HTTP_NOT_FOUND)
    : await params.env.ASSETS.fetch(params.request);
}

async function handleColonias(params: HandleRequestParams): Promise<Response> {
  const { env, findColonias, request } = params;
  const checked = await validatePost(request, env.COLONIAS_RATE_LIMIT);

  if (checked.response) {
    return checked.response;
  }

  const coloniasRequest = readLookupRequest(checked.text);

  if (coloniasRequest === null || !('point' in coloniasRequest)) {
    return jsonResponse({ error: 'Send JSON with a "point" with "lat" and "lon".' }, HTTP_BAD_REQUEST);
  }

  if (findColonias === null) {
    return jsonResponse({ error: 'Colonia choices are not set up yet.' }, HTTP_SERVICE_UNAVAILABLE);
  }

  try {
    return jsonResponse({ choices: await findColonias(coloniasRequest.point) });
  } catch {
    return jsonResponse({ error: 'The business directory could not be reached.' }, HTTP_BAD_GATEWAY);
  }
}

async function handleExpand(params: HandleRequestParams): Promise<Response> {
  const { env, fetchLink, request } = params;
  const checked = await validatePost(request, env.EXPAND_RATE_LIMIT);

  if (checked.response) {
    return checked.response;
  }

  const link = readLink(checked.text);

  if (link === null) {
    return jsonResponse({ error: 'Send JSON with a "url" string.' }, HTTP_BAD_REQUEST);
  }

  try {
    return jsonResponse(await expandLink({ fetchLink, link }));
  } catch (error) {
    return error instanceof ExpandInputError
      ? jsonResponse({ error: error.message }, HTTP_BAD_REQUEST)
      : jsonResponse({ error: 'The maps site could not be reached.' }, HTTP_BAD_GATEWAY);
  }
}

async function handleLookup(params: HandleRequestParams): Promise<Response> {
  const { env, geocoder, request } = params;
  const checked = await validatePost(request, env.LOOKUP_RATE_LIMIT);

  if (checked.response) {
    return checked.response;
  }

  const lookupRequest = readLookupRequest(checked.text);

  if (lookupRequest === null) {
    return jsonResponse({ error: 'Send JSON with a "query" string or a "point" with "lat" and "lon".' }, HTTP_BAD_REQUEST);
  }

  if (geocoder === null) {
    return jsonResponse({ error: 'Address lookups are not set up yet.' }, HTTP_SERVICE_UNAVAILABLE);
  }

  try {
    return jsonResponse({ places: await lookUp(geocoder, lookupRequest) });
  } catch {
    return jsonResponse({ error: 'The address service could not be reached.' }, HTTP_BAD_GATEWAY);
  }
}

/**
 * The service worker takes a share on the device. This answers only when it did not, for example before it was
 * installed, and it never reads the shared text (`docs/design.md` section 7 point 6).
 *
 * @param request - The share.
 * @returns A redirect to the start screen, which says the share did not arrive.
 */
function handleShareFallback(request: Request): Response {
  const target = new URL('/?share=missed', request.url);
  return new Response(null, { headers: { 'cache-control': 'no-store', 'location': target.href }, status: HTTP_SEE_OTHER });
}

function jsonResponse(body: ErrorBody | object, status = HTTP_OK, headers: Headers | null = null): Response {
  const response = Response.json(body, { status });
  response.headers.set('cache-control', 'no-store');

  headers?.forEach((value, name) => {
    response.headers.set(name, value);
  });

  return response;
}

function readLink(text: string): null | string {
  let body: unknown;

  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }

  const url = typeof body === 'object' && body !== null ? (body as ExpandRequestBody).url : null;
  return typeof url === 'string' ? url : null;
}

async function validatePost(request: Request, rateLimit: RateLimitBinding): Promise<CheckedPost> {
  if (request.method !== 'POST') {
    return { response: jsonResponse({ error: 'Use POST.' }, HTTP_METHOD_NOT_ALLOWED, new Headers({ allow: 'POST' })), text: '' };
  }

  const client = request.headers.get('cf-connecting-ip') ?? UNKNOWN_CLIENT;
  const { success } = await rateLimit.limit({ key: client });

  if (!success) {
    return { response: jsonResponse({ error: 'Too many requests. Try again in a minute.' }, HTTP_TOO_MANY_REQUESTS), text: '' };
  }

  const text = await request.text();

  return new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES ? { response: jsonResponse({ error: 'The request is too large.' }, HTTP_PAYLOAD_TOO_LARGE), text: '' } : { response: null, text };
}
