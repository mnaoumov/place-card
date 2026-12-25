/**
 * @file
 *
 * The shapes the page and the Worker exchange through `/api/lookup` and `/api/colonias`.
 */

/**
 * An address split into the parts the card shows. A part that was not found is `null`, never guessed.
 */
export interface AddressParts {
  /**
   * The city or town.
   */
  readonly city: null | string;
  /**
   * The country's name, in the local language.
   */
  readonly country: null | string;
  /**
   * The ISO 3166-1 alpha-2 code, upper case.
   */
  readonly countryCode: null | string;
  /**
   * The house number.
   */
  readonly houseNumber: null | string;
  /**
   * The neighbourhood: a colonia in Mexico.
   */
  readonly neighbourhood: null | string;
  /**
   * The postal code.
   */
  readonly postalCode: null | string;
  /**
   * The state or region.
   */
  readonly state: null | string;
  /**
   * The street, without the house number.
   */
  readonly street: null | string;
}

/**
 * One colonia offered for an empty colonia line, from INEGI's business directory (DENUE): the name a business
 * near the point gave, not a checked one (`docs/design.md` section 6).
 */
export interface ColoniaChoice {
  /**
   * The colonia, as the nearby businesses write it.
   */
  readonly name: string;
  /**
   * The postal code those businesses give with it, or `null` when none did.
   */
  readonly postalCode: null | string;
}

/**
 * The answer of `/api/colonias`.
 */
export interface ColoniasAnswer {
  /**
   * The colonias near the point, nearest first. Empty when no business is near.
   */
  readonly choices: readonly ColoniaChoice[];
}

/**
 * A point on the map, in degrees.
 */
export interface GeoPoint {
  /**
   * The latitude.
   */
  readonly lat: number;
  /**
   * The longitude.
   */
  readonly lon: number;
}

/**
 * The answer of `/api/lookup`.
 */
export interface LookupAnswer {
  /**
   * The places found, best first. Empty when nothing was found.
   */
  readonly places: readonly LookupPlace[];
}

/**
 * One place the lookup service found.
 */
export interface LookupPlace {
  /**
   * The address, split into parts.
   */
  readonly address: AddressParts;
  /**
   * The address as the service writes it on one line.
   */
  readonly formatted: string;
  /**
   * The place's own name, for a business or a landmark.
   */
  readonly name: null | string;
  /**
   * Where the place is.
   */
  readonly point: GeoPoint;
}

/**
 * What `/api/lookup` is asked: a text to search for, or a point to name.
 */
export type LookupRequest = PointLookupRequest | SearchLookupRequest;

/**
 * Asks for the address at a point.
 */
export interface PointLookupRequest {
  /**
   * The point.
   */
  readonly point: GeoPoint;
}

/**
 * Asks for the places a text describes.
 */
export interface SearchLookupRequest {
  /**
   * The text: an address or a place's name.
   */
  readonly query: string;
}

/**
 * The longest search text `/api/lookup` takes.
 */
export const MAX_QUERY_LENGTH = 300;

const MAX_LATITUDE = 90;
const MAX_LONGITUDE = 180;

/**
 * Tells whether a point is a real place on Earth.
 *
 * @param point - The point.
 * @returns `true` when both numbers are finite and in range.
 */
export function isValidPoint(point: GeoPoint): boolean {
  return Number.isFinite(point.lat) && Number.isFinite(point.lon) && Math.abs(point.lat) <= MAX_LATITUDE
    && Math.abs(point.lon) <= MAX_LONGITUDE;
}
