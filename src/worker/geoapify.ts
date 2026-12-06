/**
 * @file
 *
 * The Geoapify lookup service (`docs/design.md` section 6): 3,000 lookups a day free, and it keeps requests at
 * most 24 hours.
 */

import type {
  AddressParts,
  GeoPoint,
  LookupPlace
} from '../shared/place.ts';
import type { Geocoder } from './lookup.ts';

import { isValidPoint } from '../shared/place.ts';

/**
 * The most places one search returns.
 */
export const SEARCH_LIMIT = 5;

const API_ORIGIN = 'https://api.geoapify.com';
const REVERSE_PATH = '/v1/geocode/reverse';
const SEARCH_PATH = '/v1/geocode/search';

/**
 * Searches prefer this country, the only one the card supports first (`docs/design.md` section 3).
 */
const BIAS_COUNTRY = 'mx';

/**
 * Parameters for {@link createGeoapifyGeocoder}.
 */
export interface CreateGeoapifyGeocoderParams {
  /**
   * The Geoapify API key.
   */
  readonly apiKey: string;
  /**
   * Opens one URL.
   */
  readonly fetchUrl: (url: URL) => Promise<Response>;
}

/**
 * One result in Geoapify's `format=json` answer. Only the fields the card reads are listed.
 */
export interface GeoapifyResult {
  readonly city?: string;
  readonly country?: string;
  readonly country_code?: string;
  /**
   * In Mexico City, the borough. Never read as the neighbourhood.
   */
  readonly district?: string;
  readonly formatted?: string;
  readonly housenumber?: string;
  readonly lat?: number;
  readonly lon?: number;
  readonly name?: string;
  /**
   * In Mexico City, the colonia when present.
   */
  readonly neighbourhood?: string;
  readonly postcode?: string;
  readonly quarter?: string;
  readonly state?: string;
  readonly street?: string;
  /**
   * In Mexico City, often a wider area holding several colonias.
   */
  readonly suburb?: string;
  readonly town?: string;
  readonly village?: string;
}

interface GeoapifyAnswer {
  readonly results?: readonly GeoapifyResult[];
}

/**
 * Thrown when Geoapify does not answer with places.
 */
export class LookupServiceError extends Error {
  /**
   * The error's name, shown in stack traces.
   */
  public override readonly name = 'LookupServiceError';
}

/**
 * Makes a {@link Geocoder} that asks Geoapify.
 *
 * @param params - The key and the way to open a URL.
 * @returns The geocoder.
 */
export function createGeoapifyGeocoder(params: CreateGeoapifyGeocoderParams): Geocoder {
  async function ask(url: URL): Promise<readonly LookupPlace[]> {
    url.searchParams.set('format', 'json');
    url.searchParams.set('apiKey', params.apiKey);
    const response = await params.fetchUrl(url);

    if (!response.ok) {
      await response.body?.cancel();
      throw new LookupServiceError(`Geoapify answered ${String(response.status)}.`);
    }

    const answer = await response.json() as GeoapifyAnswer;
    return (answer.results ?? []).map((result) => toPlace(result)).filter((place) => place !== null);
  }

  return {
    async reverse(point: GeoPoint): Promise<readonly LookupPlace[]> {
      const url = new URL(REVERSE_PATH, API_ORIGIN);
      url.searchParams.set('lat', String(point.lat));
      url.searchParams.set('lon', String(point.lon));
      return await ask(url);
    },
    async search(query: string): Promise<readonly LookupPlace[]> {
      const url = new URL(SEARCH_PATH, API_ORIGIN);
      url.searchParams.set('text', query);
      url.searchParams.set('limit', String(SEARCH_LIMIT));
      url.searchParams.set('bias', `countrycode:${BIAS_COUNTRY}`);
      return await ask(url);
    }
  };
}

/**
 * Turns one Geoapify result into a place.
 *
 * The neighbourhood is read from `neighbourhood`, then `quarter`, then `suburb`, never from `district`, which in
 * Mexico City is the borough (alcaldía) rather than the colonia. In Mexico City `suburb` is often a wider area that
 * holds several colonias (Roma for Roma Norte, Condesa for Hipódromo, even Roma for the Palacio de Bellas Artes in
 * Centro), so it is the colonia only when no `neighbourhood` is given (checked live on 2026-12-05).
 *
 * @param result - The result.
 * @returns The place, or `null` when the result has no usable point.
 */
export function toPlace(result: GeoapifyResult): LookupPlace | null {
  if (typeof result.lat !== 'number' || typeof result.lon !== 'number') {
    return null;
  }

  const point = { lat: result.lat, lon: result.lon };

  if (!isValidPoint(point)) {
    return null;
  }

  const address: AddressParts = {
    city: text(result.city ?? result.town ?? result.village),
    country: text(result.country),
    countryCode: text(result.country_code)?.toUpperCase() ?? null,
    houseNumber: text(result.housenumber),
    neighbourhood: text(result.neighbourhood ?? result.quarter ?? result.suburb),
    postalCode: text(result.postcode),
    state: text(result.state),
    street: text(result.street)
  };

  const name = text(result.name);

  return {
    address,
    formatted: text(result.formatted) ?? '',
    name: name === address.street ? null : name,
    point
  };
}

function text(value: string | undefined): null | string {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed.length === 0 ? null : trimmed;
}
