/**
 * @file
 *
 * Reads Organic Maps links (`docs/design.md` section 5). The app shares `https://omaps.app/<code>/<name>`, where the
 * ten-character code is the `ge0` encoding: one character of zoom, then nine of interleaved latitude and longitude
 * bits. Newer builds can also write the coordinates in clear: `https://omaps.app/<lat>,<lon>/<name>`. Both follow
 * Organic Maps' own decoder, `libs/ge0/parser.cpp`.
 */

import type { GeoPoint } from '../shared/place.ts';

import { isValidPoint } from '../shared/place.ts';

/**
 * What an Organic Maps link says about a place.
 */
export interface OrganicMapsPlace {
  /**
   * The name the link carries, or `null` when it carries none.
   */
  readonly name: null | string;
  /**
   * Where the place is.
   */
  readonly point: GeoPoint;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const CODE_LENGTH = 10;
const POINT_CHARS = 9;
const MAX_POINT_CHARS = 10;
const BITS_PER_CHAR = 3;
const BINARY_BASE = 2;
const MAX_COORD_BITS = MAX_POINT_CHARS * BITS_PER_CHAR;
const MAX_COORD_VALUE = BINARY_BASE ** MAX_COORD_BITS - 1;
const MAX_NAME_LENGTH = 256;
const LATITUDE_SPAN = 180;
const LONGITUDE_SPAN = 360;
const HALF_LATITUDE_SPAN = 90;
const HALF_LONGITUDE_SPAN = 180;
const PERCENT_ESCAPE_LENGTH = 3;
// Latitude, longitude, and a third part that shows the path is not a pair.
const CLEAR_COORDINATE_PARTS_LIMIT = 3;
const LOWEST_BIT_MASK = 1;
const HTTP_HOSTS: ReadonlySet<string> = new Set(['ge0.me', 'omaps.app', 'www.omaps.app']);
const SCHEMES: ReadonlySet<string> = new Set(['ge0:', 'om:']);
const CLEAR_COORDINATE_PATTERN = /^-?\d+\.\d+$/v;
const HEX_ESCAPE_PATTERN = /^%[\dA-Fa-f]{2}/v;

/**
 * Reads an Organic Maps link: `https://omaps.app/…`, the older `ge0.me`, or the app's own `om://` and `ge0://`.
 *
 * @param url - The link.
 * @returns The point and name, or `null` when the link is not an Organic Maps place link.
 */
export function readOrganicMapsLink(url: URL): null | OrganicMapsPlace {
  const path = organicMapsPath(url);

  return path === null ? null : readClearCoordinates(path) ?? readGe0Code(path);
}

/**
 * Decodes a `ge0` name: a broken escape ends it, then `_` and space swap places, as the app writes spaces as `_`.
 *
 * @param encoded - The name as it stands in the link.
 * @returns The name, or `null` when it is empty.
 */
function decodeName(encoded: string): null | string {
  const valid = truncateAtBrokenEscape(encoded.slice(0, MAX_NAME_LENGTH));
  let decoded: string;

  try {
    decoded = decodeURIComponent(valid);
  } catch {
    decoded = valid;
  }

  const name = decoded.replaceAll(/[ _]/gv, (character) => character === ' ' ? '_' : ' ').trim();
  return name || null;
}

function decodePoint(code: string): GeoPoint | null {
  let latBits = 0;
  let lonBits = 0;
  let shift = MAX_COORD_BITS - BITS_PER_CHAR;

  for (const character of code) {
    const value = BASE64_ALPHABET.indexOf(character);

    if (value === -1) {
      return null;
    }

    /* eslint-disable no-bitwise, no-magic-numbers -- the ge0 code interleaves latitude and longitude bit by bit. */
    const latPart = (((value >> 5) & LOWEST_BIT_MASK) << 2) | (((value >> 3) & LOWEST_BIT_MASK) << 1) | ((value >> 1) & LOWEST_BIT_MASK);
    const lonPart = (((value >> 4) & LOWEST_BIT_MASK) << 2) | (((value >> 2) & LOWEST_BIT_MASK) << 1) | (value & LOWEST_BIT_MASK);
    latBits |= latPart << shift;
    lonBits |= lonPart << shift;
    /* eslint-enable no-bitwise, no-magic-numbers -- the interleaving ends here. */
    shift -= BITS_PER_CHAR;
  }

  // The code stops short of the last bits, so the point is placed in the middle of the square it names.
  const middleOfSquare = BINARY_BASE ** (BITS_PER_CHAR * (MAX_POINT_CHARS - code.length) - 1);
  const point = {
    lat: (latBits + middleOfSquare) / MAX_COORD_VALUE * LATITUDE_SPAN - HALF_LATITUDE_SPAN,
    lon: (lonBits + middleOfSquare) / (MAX_COORD_VALUE + 1) * LONGITUDE_SPAN - HALF_LONGITUDE_SPAN
  };

  return isValidPoint(point) ? point : null;
}

/**
 * Finds the part of an Organic Maps link after its prefix.
 *
 * @param url - The link.
 * @returns The rest of the link, still percent-encoded, or `null` when it is not an Organic Maps link.
 */
function organicMapsPath(url: URL): null | string {
  if (SCHEMES.has(url.protocol)) {
    return url.href.slice(url.protocol.length).replace(/^\/\//v, '');
  }

  return (url.protocol === 'https:' || url.protocol === 'http:') && HTTP_HOSTS.has(url.hostname.toLowerCase()) ? url.pathname.slice(1) : null;
}

/**
 * Reads the clear form `<lat>,<lon>[/<name>]`. Both numbers must have a decimal point, so a `ge0` code is never
 * read as coordinates.
 *
 * @param path - The link after its prefix.
 * @returns The place, or `null` when the path is not in that form.
 */
function readClearCoordinates(path: string): null | OrganicMapsPlace {
  const slash = path.indexOf('/');
  const coordinates = slash === -1 ? path : path.slice(0, slash);
  const [lat = '', lon = '', extra] = coordinates.split(',', CLEAR_COORDINATE_PARTS_LIMIT);

  if (extra !== undefined || !CLEAR_COORDINATE_PATTERN.test(lat) || !CLEAR_COORDINATE_PATTERN.test(lon)) {
    return null;
  }

  const point = { lat: Number(lat), lon: Number(lon) };

  if (!isValidPoint(point)) {
    return null;
  }

  return { name: slash === -1 ? null : decodeName(path.slice(slash + 1)), point };
}

/**
 * Reads the `ge0` form: the zoom character, nine point characters, then `/` and the name if there is one.
 *
 * @param path - The link after its prefix.
 * @returns The place, or `null` when the code is broken.
 */
function readGe0Code(path: string): null | OrganicMapsPlace {
  if (path.length < CODE_LENGTH || !BASE64_ALPHABET.includes(path.charAt(0))) {
    return null;
  }

  if (path.length > CODE_LENGTH && path.charAt(CODE_LENGTH) !== '/') {
    return null;
  }

  const point = decodePoint(path.slice(1, 1 + POINT_CHARS));

  return point ? { name: decodeName(path.slice(CODE_LENGTH + 1)), point } : null;
}

function truncateAtBrokenEscape(name: string): string {
  for (let index = name.indexOf('%'); index !== -1; index = name.indexOf('%', index + 1)) {
    if (!HEX_ESCAPE_PATTERN.test(name.slice(index, index + PERCENT_ESCAPE_LENGTH))) {
      return name.slice(0, index);
    }
  }

  return name;
}
