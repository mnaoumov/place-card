/**
 * @file
 *
 * Turns a text into places and a point into an address, behind an adapter so the service can be swapped
 * (`docs/design.md` section 6).
 */

import type {
  GeoPoint,
  LookupPlace,
  LookupRequest
} from '../shared/place.ts';

import {
  isValidPoint,
  MAX_QUERY_LENGTH
} from '../shared/place.ts';

/**
 * A lookup service.
 */
export interface Geocoder {
  /**
   * Finds the address at a point.
   */
  readonly reverse: (point: GeoPoint) => Promise<readonly LookupPlace[]>;
  /**
   * Finds the places a text describes.
   */
  readonly search: (query: string) => Promise<readonly LookupPlace[]>;
}

interface RawLookupRequest {
  readonly point?: unknown;
  readonly query?: unknown;
}

interface RawPoint {
  readonly lat?: unknown;
  readonly lon?: unknown;
}

/**
 * Asks the lookup service.
 *
 * @param geocoder - The service.
 * @param request - What to look up.
 * @returns The places found, best first.
 */
export async function lookUp(geocoder: Geocoder, request: LookupRequest): Promise<readonly LookupPlace[]> {
  return 'point' in request ? await geocoder.reverse(request.point) : await geocoder.search(request.query);
}

/**
 * Reads a `/api/lookup` request body.
 *
 * @param text - The body.
 * @returns The request, or `null` when the body is not one.
 */
export function readLookupRequest(text: string): LookupRequest | null {
  let body: unknown;

  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }

  if (typeof body !== 'object' || body === null) {
    return null;
  }

  const { point, query } = body as RawLookupRequest;

  if (typeof query === 'string') {
    const trimmed = query.trim();
    return trimmed && trimmed.length <= MAX_QUERY_LENGTH ? { query: trimmed } : null;
  }

  return readPoint(point);
}

function readPoint(value: unknown): LookupRequest | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const { lat, lon } = value as RawPoint;

  if (typeof lat !== 'number' || typeof lon !== 'number') {
    return null;
  }

  const point = { lat, lon };
  return isValidPoint(point) ? { point } : null;
}
