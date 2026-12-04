/**
 * @file
 *
 * Answers every request the Worker gets: the helper under `/api/`, and the page for everything else.
 */

import type { FetchLink } from './expand.ts';

import {
  ExpandInputError,
  expandLink
} from './expand.ts';

/**
 * The largest request body `/api/expand` reads, in bytes. A link is far shorter.
 */
export const MAX_BODY_BYTES = 4096;

const API_PREFIX = '/api/';
const EXPAND_PATH = '/api/expand';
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
   * The per-minute limit on `/api/expand`.
   */
  readonly EXPAND_RATE_LIMIT: RateLimitBinding;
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

interface ErrorBody {
  readonly error: string;
}

interface ExpandRequestBody {
  readonly url?: unknown;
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

  return pathname.startsWith(API_PREFIX)
    ? jsonResponse({ error: 'Not found.' }, HTTP_NOT_FOUND)
    : await params.env.ASSETS.fetch(params.request);
}

async function handleExpand(params: HandleRequestParams): Promise<Response> {
  const { env, fetchLink, request } = params;

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Use POST.' }, HTTP_METHOD_NOT_ALLOWED, new Headers({ allow: 'POST' }));
  }

  const client = request.headers.get('cf-connecting-ip') ?? UNKNOWN_CLIENT;
  const { success } = await env.EXPAND_RATE_LIMIT.limit({ key: client });

  if (!success) {
    return jsonResponse({ error: 'Too many requests. Try again in a minute.' }, HTTP_TOO_MANY_REQUESTS);
  }

  const text = await request.text();

  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: 'The request is too large.' }, HTTP_PAYLOAD_TOO_LARGE);
  }

  const link = readLink(text);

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
