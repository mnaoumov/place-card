/**
 * @file
 *
 * Reads what the user pasted or shared: a maps link, a `geo:` link, coordinates, or plain text to search for
 * (`docs/design.md` section 5). Nothing here reaches the network.
 */

import type { GeoPoint } from '../shared/place.ts';

import { isValidPoint } from '../shared/place.ts';
import { readOrganicMapsLink } from './organic-maps.ts';

/**
 * Nothing to read.
 */
export interface EmptyReading {
  readonly kind: 'empty';
}

/**
 * What a pasted text was read as.
 */
export type InputReading = EmptyReading | PlaceReading | SearchReading | ShortLinkReading;

/**
 * What a link or a text says about a place. Any part may be missing.
 */
export interface PlaceHint {
  /**
   * The address as text, to be looked up for a point and its parts.
   */
  readonly addressText: null | string;
  /**
   * The place's own name.
   */
  readonly name: null | string;
  /**
   * Where the place is.
   */
  readonly point: GeoPoint | null;
}

/**
 * A place read straight from the text.
 */
export interface PlaceReading {
  readonly hint: PlaceHint;
  readonly kind: 'place';
}

/**
 * A text to search for.
 */
export interface SearchReading {
  readonly kind: 'search';
  readonly query: string;
  /**
   * The link in the text that could not be read, so the page can say so.
   */
  readonly unreadableLink: null | string;
}

/**
 * A maps short link, which only the Worker can open.
 */
export interface ShortLinkReading {
  readonly kind: 'short-link';
  readonly link: string;
  /**
   * The text shared beside the link, often the place's name.
   */
  readonly textBeside: null | string;
}

const LINK_PATTERN = /(?:https?:\/\/|geo:|om:\/\/|ge0:\/\/)\S+/iv;
const DECIMAL_PAIR_PATTERN = /^\s*(?<lat>[+\-]?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(?<lon>[+\-]?\d{1,3}(?:\.\d+)?)\s*$/v;
const DMS_PATTERN = /(?<degrees>\d{1,3})°\s*(?:(?<minutes>\d{1,2}(?:\.\d+)?)['′]\s*)?(?:(?<seconds>\d{1,2}(?:\.\d+)?)(?:"|″|'')\s*)?(?<hemisphere>[NSEW])/giv;
const GOOGLE_DATA_POINT_PATTERN = /!3d(?<lat>-?\d+(?:\.\d+)?)!4d(?<lon>-?\d+(?:\.\d+)?)/v;
const GOOGLE_AT_POINT_PATTERN = /@(?<lat>-?\d+(?:\.\d+)?),(?<lon>-?\d+(?:\.\d+)?)/v;
const GEO_LABEL_PATTERN = /^(?<point>[^\(]*)\((?<label>[^\)]*)\)\s*$/v;
const OSM_HASH_PATTERN = /map=\d+(?:\.\d+)?\/(?<lat>-?\d+(?:\.\d+)?)\/(?<lon>-?\d+(?:\.\d+)?)/v;
const WAZE_TO_PREFIX = 'll.';
const TRAILING_PUNCTUATION_PATTERN = /[\),.;!?]+$/v;
const MINUTES_PER_DEGREE = 60;
const PAIR_PARTS = 2;
const SECONDS_PER_DEGREE = 3600;

const SHORT_LINK_HOSTS: ReadonlySet<string> = new Set(['maps.app.goo.gl', 'maps.apple']);
const GOOGLE_HOSTS: ReadonlySet<string> = new Set([
  'google.com',
  'google.com.mx',
  'maps.google.com',
  'maps.google.com.mx',
  'www.google.com',
  'www.google.com.mx'
]);

/**
 * Reads coordinates written as text: decimal degrees (`19.4326, -99.1332`) or degrees, minutes and seconds
 * (`19°26'05.0"N 99°07'59.0"W`, the name Google gives a dropped pin).
 *
 * @param text - The text.
 * @returns The point, or `null` when the text is not coordinates.
 */
export function readCoordinates(text: string): GeoPoint | null {
  const decimal = DECIMAL_PAIR_PATTERN.exec(text);

  return decimal?.groups ? toPoint(decimal.groups['lat'], decimal.groups['lon']) : readDms(text);
}

/**
 * Reads a pasted or shared text.
 *
 * @param text - The text.
 * @returns What it was read as.
 */
export function readInput(text: string): InputReading {
  const trimmed = text.trim();

  if (!trimmed) {
    return { kind: 'empty' };
  }

  const linkMatch = LINK_PATTERN.exec(trimmed);

  if (!linkMatch) {
    const point = readCoordinates(trimmed);
    return point
      ? { hint: { addressText: null, name: null, point }, kind: 'place' }
      : { kind: 'search', query: trimmed, unreadableLink: null };
  }

  const link = linkMatch[0].replace(TRAILING_PUNCTUATION_PATTERN, '');
  const textBeside = firstLine(trimmed.replace(linkMatch[0], ''));
  const url = URL.parse(link);

  if (url && isShortLink(url)) {
    return { kind: 'short-link', link: url.href, textBeside };
  }

  const hint = url ? readMapsLink(url) : null;

  if (hint) {
    return { hint: { ...hint, name: hint.name ?? (hint.addressText ? null : textBeside) }, kind: 'place' };
  }

  return { kind: 'search', query: textBeside ?? link, unreadableLink: link };
}

/**
 * Reads a full maps link: Google Maps, Apple Maps, Waze, OpenStreetMap, Organic Maps or `geo:`.
 *
 * @param url - The link.
 * @returns What it says about the place, or `null` when it is not a maps link the page can read.
 */
export function readMapsLink(url: URL): null | PlaceHint {
  if (url.protocol === 'geo:') {
    return readGeoLink(url);
  }

  const host = url.hostname.toLowerCase().replace(/^www\./v, '');

  if (GOOGLE_HOSTS.has(host) || GOOGLE_HOSTS.has(`www.${host}`)) {
    return readGoogleLink(url);
  }

  if (host === 'maps.apple.com') {
    return readAppleLink(url);
  }

  if (host === 'waze.com' || host === 'ul.waze.com') {
    return readWazeLink(url);
  }

  if (host === 'openstreetmap.org' || host === 'osm.org') {
    return readOsmLink(url);
  }

  const organicMapsPlace = readOrganicMapsLink(url);
  return organicMapsPlace ? { addressText: null, ...organicMapsPlace } : null;
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment.replaceAll('+', ' ')).trim();
  } catch {
    return segment.trim();
  }
}

function firstLine(text: string): null | string {
  const line = text.split(/\r?\n/v).map((part) => part.trim()).find(Boolean);
  return line ?? null;
}

/**
 * Turns a text the place was named by into a hint: coordinates become the point, any other text the address.
 *
 * @param text - The text.
 * @param point - A point already read from elsewhere in the link.
 * @returns The hint, or `null` when there is neither.
 */
function hintFromText(text: null | string, point: GeoPoint | null): null | PlaceHint {
  const trimmed = text?.trim() ?? '';
  const textPoint = trimmed ? readCoordinates(trimmed) : null;

  if (textPoint) {
    return { addressText: null, name: null, point: point ?? textPoint };
  }

  return !trimmed && !point ? null : { addressText: trimmed || null, name: null, point };
}

function isShortLink(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return url.protocol === 'https:' && (SHORT_LINK_HOSTS.has(host) || (host === 'goo.gl' && url.pathname.startsWith('/maps')));
}

function nonEmpty(text: string | undefined): null | string {
  const trimmed = text?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

function pointFromPair(text: null | string): GeoPoint | null {
  if (!text) {
    return null;
  }

  const [lat, lon] = text.split(',', PAIR_PARTS);
  return toPoint(lat, lon);
}

function readAppleLink(url: URL): null | PlaceHint {
  const parameters = url.searchParams;
  const point = pointFromPair(parameters.get('coordinate') ?? parameters.get('ll') ?? parameters.get('sll'));
  const address = parameters.get('address')?.trim() ?? null;
  const name = (parameters.get('name') ?? parameters.get('q'))?.trim() ?? null;

  if (!point && !address && !name) {
    return null;
  }

  if (address || point) {
    return { addressText: address, name: name && name !== address ? name : null, point };
  }

  return hintFromText(name, null);
}

function readDms(text: string): GeoPoint | null {
  let lat: null | number = null;
  let lon: null | number = null;

  for (const match of text.matchAll(DMS_PATTERN)) {
    const groups = match.groups ?? {};
    const value = Number(groups['degrees']) + Number(groups['minutes'] ?? 0) / MINUTES_PER_DEGREE
      + Number(groups['seconds'] ?? 0) / SECONDS_PER_DEGREE;
    const hemisphere = (groups['hemisphere'] ?? '').toUpperCase();
    const signed = hemisphere === 'S' || hemisphere === 'W' ? -value : value;

    if (hemisphere === 'N' || hemisphere === 'S') {
      lat = signed;
    } else {
      lon = signed;
    }
  }

  if (lat === null || lon === null) {
    return null;
  }

  const point = { lat, lon };
  return isValidPoint(point) ? point : null;
}

function readGeoLink(url: URL): null | PlaceHint {
  const [pathPart = '', queryPart = ''] = url.href.slice('geo:'.length).split('?', PAIR_PARTS);
  const pathPoint = pointFromPair(pathPart.split(';', 1)[0] ?? '');
  const point = pathPoint && (pathPoint.lat !== 0 || pathPoint.lon !== 0) ? pathPoint : null;
  const query = new URLSearchParams(queryPart).get('q');

  if (!query) {
    return point ? { addressText: null, name: null, point } : null;
  }

  const labelled = GEO_LABEL_PATTERN.exec(query);

  if (labelled?.groups) {
    const labelledPoint = readCoordinates(labelled.groups['point'] ?? '');
    const label = nonEmpty(labelled.groups['label']);
    return { addressText: labelledPoint ? null : nonEmpty(labelled.groups['point']), name: label, point: point ?? labelledPoint };
  }

  return hintFromText(query, point);
}

function readGoogleLink(url: URL): null | PlaceHint {
  const dataPoint = GOOGLE_DATA_POINT_PATTERN.exec(url.pathname);
  const atPoint = GOOGLE_AT_POINT_PATTERN.exec(url.pathname);
  const pathPoint = dataPoint?.groups
    ? toPoint(dataPoint.groups['lat'], dataPoint.groups['lon'])
    : (atPoint?.groups
      ? toPoint(atPoint.groups['lat'], atPoint.groups['lon'])
      : null);
  const segments = url.pathname.split('/').filter(Boolean);
  const kindIndex = segments.findIndex((segment) => segment === 'place' || segment === 'search');
  const afterKind = kindIndex === -1 ? undefined : segments.at(kindIndex + 1);
  const pathText = afterKind && !afterKind.startsWith('@')
    ? decodePathSegment(afterKind)
    : null;

  if (pathText) {
    const textPoint = readCoordinates(pathText);

    if (textPoint) {
      return { addressText: null, name: null, point: pathPoint ?? textPoint };
    }

    return pathPoint && segments[kindIndex] === 'place' ? { addressText: null, name: pathText, point: pathPoint } : { addressText: pathText, name: null, point: pathPoint };
  }

  const parameters = url.searchParams;
  const queryText = parameters.get('q') ?? parameters.get('query') ?? parameters.get('destination') ?? parameters.get('daddr');
  return hintFromText(queryText, pathPoint ?? pointFromPair(parameters.get('ll')));
}

function readOsmLink(url: URL): null | PlaceHint {
  const marker = toPoint(url.searchParams.get('mlat') ?? undefined, url.searchParams.get('mlon') ?? undefined);

  if (marker) {
    return { addressText: null, name: null, point: marker };
  }

  const hash = OSM_HASH_PATTERN.exec(url.hash);
  const point = hash?.groups ? toPoint(hash.groups['lat'], hash.groups['lon']) : null;
  return point ? { addressText: null, name: null, point } : null;
}

function readWazeLink(url: URL): null | PlaceHint {
  const to = url.searchParams.get('to');
  const pair = url.searchParams.get('ll') ?? (to?.startsWith(WAZE_TO_PREFIX) ? to.slice(WAZE_TO_PREFIX.length) : null);
  const point = pointFromPair(pair);

  return point ? { addressText: null, name: null, point } : hintFromText(url.searchParams.get('q'), null);
}

function toPoint(lat: string | undefined, lon: string | undefined): GeoPoint | null {
  if (!lat?.trim() || !lon?.trim()) {
    return null;
  }

  const point = { lat: Number(lat), lon: Number(lon) };
  return isValidPoint(point) ? point : null;
}
