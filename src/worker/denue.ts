/**
 * @file
 *
 * Colonias near a point from INEGI's business directory (DENUE), for the colonia line Geoapify leaves empty outside
 * Mexico City (`docs/design.md` section 6). Every business in it carries the colonia it gave, so the names of the
 * nearest ones are offered as choices, never filled in: they are noisy (a taco stand's name typed as the colonia)
 * and neighbours can disagree.
 */

import type {
  ColoniaChoice,
  GeoPoint
} from '../shared/place.ts';

/**
 * How far from the point businesses are read, in metres. In the ten-place test of 2026-12-22 the right colonia was
 * among the nearest three names within this distance at 5 of 7 places.
 */
export const SEARCH_RADIUS_METRES = 250;

/**
 * The most colonias offered.
 */
export const MAX_CHOICES = 3;

const API_ORIGIN = 'https://www.inegi.org.mx';
const BUSCAR_PATH = '/app/api/denue/v1/consulta/Buscar/todos';
const COORDINATE_DIGITS = 6;
const EARTH_RADIUS_METRES = 6_371_000;
const DEGREES_IN_HALF_TURN = 180;
const HALVES = 2;
const POSTAL_CODE_PATTERN = /^\d{5}$/v;
const DIACRITIC_PATTERN = /\p{M}/gv;
/**
 * Words that start a colonia's name without telling it apart: its kind, and articles. `Barrio El Cerrillo`,
 * `Cerrillo` and `Del Cerrillo` are one colonia.
 */
const LEADING_WORDS = new Set(['barrio', 'col', 'colonia', 'de', 'del', 'el', 'fracc', 'fraccionamiento', 'la', 'las', 'los']);
const SMALL_WORDS = new Set(['de', 'del', 'e', 'el', 'la', 'las', 'los', 'y']);
const ROMAN_NUMERAL_PATTERN = /^[ivx]+$/v;

/**
 * Parameters for {@link createDenueColonias}.
 */
export interface CreateDenueColoniasParams {
  /**
   * Opens one URL.
   */
  readonly fetchUrl: (url: URL) => Promise<Response>;
  /**
   * The DENUE API token, issued by email on INEGI's API page.
   */
  readonly token: string;
}

/**
 * Finds the colonias near a point, nearest first.
 */
export type FindColonias = (point: GeoPoint) => Promise<readonly ColoniaChoice[]>;

interface ColoniaGroup {
  readonly count: number;
  readonly nearest: number;
  readonly postalCodes: Map<string, number>;
  readonly variants: Map<string, number>;
}

/**
 * One business in the answer of DENUE's `Buscar` method. Only the fields read here are listed, and every one is
 * checked, since the answer comes from outside.
 */
interface DenueEntry {
  readonly Colonia?: unknown;
  readonly CP?: unknown;
  readonly Latitud?: unknown;
  readonly Longitud?: unknown;
  /**
   * `locality, municipality, state`.
   */
  readonly Ubicacion?: unknown;
}

/**
 * DENUE could not be reached or did not answer as expected.
 */
export class ColoniaServiceError extends Error {
  /**
   * Makes the error.
   *
   * @param message - What went wrong.
   */
  public constructor(message: string) {
    super(message);
    this.name = 'ColoniaServiceError';
  }
}

/**
 * Makes the DENUE colonia finder.
 *
 * @param params - The token and the way to open URLs.
 * @returns The finder.
 */
export function createDenueColonias(params: CreateDenueColoniasParams): FindColonias {
  const { fetchUrl, token } = params;

  return async (point) => {
    const coordinates = `${point.lat.toFixed(COORDINATE_DIGITS)},${point.lon.toFixed(COORDINATE_DIGITS)}`;
    const url = new URL(`${BUSCAR_PATH}/${coordinates}/${String(SEARCH_RADIUS_METRES)}/${encodeURIComponent(token)}`, API_ORIGIN);
    const response = await fetchUrl(url);

    if (!response.ok) {
      throw new ColoniaServiceError(`DENUE answered ${String(response.status)}.`);
    }

    let body: unknown;

    try {
      body = await response.json();
    } catch {
      throw new ColoniaServiceError('DENUE did not answer with JSON.');
    }

    // With nothing near, DENUE answers with something other than a list.
    return Array.isArray(body) ? pickColonias(body, point) : [];
  };
}

/**
 * Picks the colonias to offer from the businesses near a point.
 *
 * @param entries - DENUE's answer: the businesses within {@link SEARCH_RADIUS_METRES}.
 * @param point - The point asked about.
 * @returns At most {@link MAX_CHOICES} colonias, nearest first, each written the way most of its businesses write
 * it.
 */
export function pickColonias(entries: readonly unknown[], point: GeoPoint): ColoniaChoice[] {
  const groups = new Map<string, ColoniaGroup>();

  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }

    const { Colonia: colonia, CP: postalCode, Latitud: lat, Longitud: lon, Ubicacion: location } = entry as DenueEntry;
    const name = typeof colonia === 'string' ? colonia.replaceAll(/\s+/gv, ' ').trim() : '';
    const key = toKey(name);

    if (!key || key === toKey(readLocality(location))) {
      // A rural business gives its locality, which is the card's city line, not a colonia.
      continue;
    }

    const previous = groups.get(key);
    const group: ColoniaGroup = {
      count: (previous?.count ?? 0) + 1,
      nearest: Math.min(previous?.nearest ?? Infinity, distanceMetres(point, lat, lon)),
      postalCodes: previous?.postalCodes ?? new Map<string, number>(),
      variants: previous?.variants ?? new Map<string, number>()
    };
    group.variants.set(name, (group.variants.get(name) ?? 0) + 1);

    if (typeof postalCode === 'string' && POSTAL_CODE_PATTERN.test(postalCode.trim())) {
      const code = postalCode.trim();
      group.postalCodes.set(code, (group.postalCodes.get(code) ?? 0) + 1);
    }

    groups.set(key, group);
  }

  return [...groups.values()]
    .toSorted((a, b) => a.nearest - b.nearest || b.count - a.count)
    .slice(0, MAX_CHOICES)
    .map((group) => ({
      name: toTitleCase(pickVariant(group.variants)),
      postalCode: mostCommon(group.postalCodes)
    }));
}

/**
 * Writes an upper-case DENUE name the way an address is written: `BARRIO DE GUADALUPE` as `Barrio de Guadalupe`.
 *
 * @param name - The name.
 * @returns The name in title case, with small words in lower case and Roman numerals in upper case.
 */
export function toTitleCase(name: string): string {
  return name
    .toLocaleLowerCase('es-MX')
    .split(' ')
    .map((word, index) => {
      if (ROMAN_NUMERAL_PATTERN.test(word)) {
        return word.toLocaleUpperCase('es-MX');
      }

      return index > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toLocaleUpperCase('es-MX') + word.slice(1);
    })
    .join(' ');
}

function countDiacritics(text: string): number {
  return text.normalize('NFD').match(DIACRITIC_PATTERN)?.length ?? 0;
}

function distanceMetres(point: GeoPoint, lat: unknown, lon: unknown): number {
  const entryLat = Number(lat);
  const entryLon = Number(lon);

  if (!isCoordinate(lat) || !isCoordinate(lon) || !Number.isFinite(entryLat) || !Number.isFinite(entryLon)) {
    return Infinity;
  }

  const radians = Math.PI / DEGREES_IN_HALF_TURN;
  const x = (entryLon - point.lon) * radians * Math.cos((entryLat + point.lat) / HALVES * radians);
  const y = (entryLat - point.lat) * radians;
  return EARTH_RADIUS_METRES * Math.hypot(x, y);
}

function isCoordinate(value: unknown): value is number | string {
  return typeof value === 'string' || typeof value === 'number';
}

function mostCommon(counts: ReadonlyMap<string, number>): null | string {
  let best: null | string = null;
  let bestCount = 0;

  for (const [value, count] of counts) {
    if (!(count > bestCount)) {
      continue;
    }

    best = value;
    bestCount = count;
  }

  return best;
}

/**
 * Picks how to write a colonia: the spelling with accents, since DENUE often drops them, then the most common.
 *
 * @param variants - Each spelling and how many businesses use it.
 * @returns The spelling.
 */
function pickVariant(variants: ReadonlyMap<string, number>): string {
  let best = '';
  let bestScore: readonly [number, number] = [-1, -1];

  for (const [variant, count] of variants) {
    const score = [countDiacritics(variant), count] as const;

    const [diacritics, uses] = score;
    const isBetter = diacritics > bestScore[0] || (diacritics === bestScore[0] && uses > bestScore[1]);

    if (!isBetter) {
      continue;
    }

    best = variant;
    bestScore = score;
  }

  return best;
}

function readLocality(location: unknown): string {
  return typeof location === 'string' ? location.split(',', 1)[0] ?? '' : '';
}

function toKey(name: string): string {
  const words = name.normalize('NFD').replaceAll(DIACRITIC_PATTERN, '').toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gv, ' ').trim().split(' ');

  while (words.length > 1 && LEADING_WORDS.has(words[0] ?? '')) {
    words.shift();
  }

  return words.join(' ');
}
