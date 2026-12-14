/**
 * @file
 *
 * The app catalog (`docs/design.md` sections 4 and 9 point 2): one JSON file per app in `catalog/apps`, each
 * checked here against the rules of `catalog/app.schema.json`, and the link each app is opened with.
 */

import type { GeoPoint } from '../shared/place.ts';

/**
 * What an app is for.
 */
export type AppUse = 'delivery' | 'taxi';

/**
 * One app the card can hand a place to.
 */
export interface CatalogApp {
  /**
   * ISO 3166-1 alpha-2 codes of the countries the app serves.
   */
  readonly countries: readonly string[];
  /**
   * The file's name without `.json`.
   */
  readonly id: string;
  /**
   * What the app does with the place.
   */
  readonly level: SupportLevel;
  /**
   * The app's name.
   */
  readonly name: string;
  /**
   * The link the Open button follows.
   */
  readonly open: LinkTemplate;
  /**
   * Where the open link comes from.
   */
  readonly source: string;
  /**
   * The phone test the level rests on, or `null` when none has been made.
   */
  readonly tested: null | PhoneTest;
  /**
   * Taxi goes to the place; delivery brings something to it.
   */
  readonly use: AppUse;
  /**
   * The app's website, offered when the app did not open.
   */
  readonly website: string;
}

/**
 * A query value sent as a JSON object.
 */
export interface JsonQueryValue {
  readonly json: Readonly<Record<string, unknown>>;
}

/**
 * A link with placeholders.
 */
export interface LinkTemplate {
  /**
   * Query values, in order. A string may hold placeholders.
   */
  readonly query?: Readonly<Record<string, JsonQueryValue | string>>;
  /**
   * The address, before the query. It may hold placeholders, each filled in percent-encoded.
   */
  readonly url: string;
}

/**
 * The test an app's level rests on.
 */
export interface PhoneTest {
  /**
   * The app's version.
   */
  readonly appVersion: string;
  /**
   * The test's date, `yyyy-mm-dd`.
   */
  readonly date: string;
}

/**
 * The place an app is opened with.
 */
export interface PlaceForApp {
  /**
   * The address on one line.
   */
  readonly address: string;
  /**
   * The place's name, or its first line when it has none.
   */
  readonly name: string;
  /**
   * Where it is, or `null` when the card has no point.
   */
  readonly point: GeoPoint | null;
}

/**
 * What an app does with the place.
 */
export type SupportLevel = 'copy-and-open' | 'copy-only' | 'filled-in';

/**
 * The words shown under an app's name for each level (`docs/design.md` section 8 point 3).
 */
export const LEVEL_WORDS: Readonly<Record<SupportLevel, string>> = {
  'copy-and-open': 'Address copied, paste it there',
  'copy-only': 'Address copied, open the app yourself',
  'filled-in': 'Destination filled in'
};

/**
 * The fields an entry has, in the schema's order.
 */
export const ENTRY_FIELDS: readonly string[] = ['id', 'name', 'use', 'countries', 'level', 'tested', 'open', 'website', 'source'];

const ID_PATTERN = /^[a-z][a-z\d]*$/v;
const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/v;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/v;
const SCHEME_PATTERN = /^[a-z][a-z\d+.\-]*:/iv;
const PLACEHOLDER_PATTERN = /\{(?<name>[a-z]+)\}/gv;
const MAX_NAME_LENGTH = 40;
const LEVELS: readonly string[] = ['copy-and-open', 'copy-only', 'filled-in'];
const USES: readonly string[] = ['delivery', 'taxi'];
const POINT_PLACEHOLDERS = new Set(['lat', 'lon']);
const PLACEHOLDERS = new Set(['address', 'lat', 'lon', 'name']);
const SCHEMA_KEY = '$schema';
const PHONE_TEST_FIELD_COUNT = 2;

/**
 * Reads the catalog's files.
 *
 * @param files - Each file's path and parsed content, as `import.meta.glob` gives them.
 * @returns The apps, by name. A file that breaks a rule throws, so a broken catalog never reaches the page.
 */
export function readCatalog(files: Readonly<Record<string, unknown>>): readonly CatalogApp[] {
  const apps = Object.entries(files).map(([path, content]) => {
    const problems = findEntryProblems(content, path);

    if (problems.length > 0) {
      throw new TypeError(`${path}: ${problems.join('; ')}`);
    }

    return content as CatalogApp;
  });

  return apps.toSorted((a, b) => a.name.localeCompare(b.name));
}

/**
 * Every app in `catalog/apps`, by name. A new app is one new file there.
 */
export const CATALOG: readonly CatalogApp[] = readCatalog(import.meta.glob('./catalog/apps/*.json', { eager: true, import: 'default' }));

/**
 * Builds the link an app is opened with.
 *
 * @param app - The app.
 * @param place - The place.
 * @returns The link, or the app's website when the link needs a point the place does not have.
 */
export function buildAppLink(app: CatalogApp, place: PlaceForApp): string {
  const { open } = app;

  if (!place.point && needsPoint(open)) {
    return app.website;
  }

  const values: Readonly<Record<string, string>> = {
    address: place.address,
    lat: place.point ? String(place.point.lat) : '',
    lon: place.point ? String(place.point.lon) : '',
    name: place.name
  };
  const query = Object.entries(open.query ?? {}).map(([key, value]) => {
    const text = typeof value === 'string' ? fill(value, values) : JSON.stringify(fillJson(value.json, values)) ?? '';
    return `${encodeURIComponent(key)}=${encodeURIComponent(text)}`;
  });

  const url = fill(open.url, Object.fromEntries(Object.entries(values).map(([key, value]) => [key, encodeForAddress(value)])));
  return query.length > 0 ? `${url}?${query.join('&')}` : url;
}

/**
 * Checks one catalog entry against the rules of `catalog/app.schema.json`.
 *
 * @param value - The parsed file.
 * @param path - The file's path, whose name must be the entry's id.
 * @returns What is wrong, empty when nothing is.
 */
export function findEntryProblems(value: unknown, path: string): string[] {
  if (!isRecord(value)) {
    return ['not an object'];
  }

  const problems: string[] = [];
  const unknown = Object.keys(value).filter((key) => key !== SCHEMA_KEY && !ENTRY_FIELDS.includes(key));

  if (unknown.length > 0) {
    problems.push(`unknown fields ${unknown.join(', ')}`);
  }

  problems.push(...findIdentityProblems(value, path), ...findLevelProblems(value), ...findLinkProblems(value['open']));
  const { source, website } = value;

  if (typeof website !== 'string' || !website.startsWith('https://')) {
    problems.push('website must be an https link');
  }

  if (typeof source !== 'string' || !source.trim()) {
    problems.push('source must say where the open link comes from');
  }

  return problems;
}

function* collectStrings(value: unknown): Generator<string, void, undefined> {
  if (typeof value === 'string') {
    yield value;
  } else if (Array.isArray(value)) {
    for (const item of value) {
      yield* collectStrings(item);
    }
  } else if (isRecord(value)) {
    for (const item of Object.values(value)) {
      yield* collectStrings(item);
    }
  }
}

/**
 * Percent-encodes a value for an address. Parentheses are encoded too, because a `geo:` link wraps the place's name in them.
 *
 * @param value - The value.
 * @returns The encoded value.
 */
function encodeForAddress(value: string): string {
  return encodeURIComponent(value).replaceAll('(', '%28').replaceAll(')', '%29');
}

function fill(text: string, values: Readonly<Record<string, string>>): string {
  return text.replaceAll(PLACEHOLDER_PATTERN, (match) => values[match.slice(1, -1)] ?? match);
}

function fillJson(value: unknown, values: Readonly<Record<string, string>>): unknown {
  if (typeof value === 'string') {
    const whole = /^\{(?<name>lat|lon)\}$/v.exec(value)?.groups?.['name'];
    return whole ? Number(values[whole]) : fill(value, values);
  }

  if (Array.isArray(value)) {
    return value.map((item: unknown) => fillJson(item, values));
  }

  if (isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fillJson(item, values)]));
  }

  return value;
}

function findIdentityProblems(value: Readonly<Record<string, unknown>>, path: string): string[] {
  const problems: string[] = [];
  const { countries, id, name, use } = value;
  const fileName = path.split('/').at(-1)?.replace(/\.json$/v, '');

  if (typeof id !== 'string' || !ID_PATTERN.test(id) || id !== fileName) {
    problems.push('id must be lower-case letters and digits, and the file\'s name');
  }

  if (typeof name !== 'string' || !name.trim() || name.length > MAX_NAME_LENGTH) {
    problems.push(`name must be 1 to ${String(MAX_NAME_LENGTH)} characters`);
  }

  if (typeof use !== 'string' || !USES.includes(use)) {
    problems.push(`use must be one of ${USES.join(', ')}`);
  }

  if (!isCountryList(countries)) {
    problems.push('countries must be distinct ISO codes, at least one');
  }

  return problems;
}

function findLevelProblems(value: Readonly<Record<string, unknown>>): string[] {
  const problems: string[] = [];
  const { level, tested } = value;

  if (typeof level !== 'string' || !LEVELS.includes(level)) {
    problems.push(`level must be one of ${LEVELS.join(', ')}`);
  } else if (level !== 'copy-and-open' && tested === null) {
    problems.push(`level ${level} needs a phone test in tested`);
  }

  if (tested !== null && !isPhoneTest(tested)) {
    problems.push('tested must be null or { date: yyyy-mm-dd, appVersion }');
  }

  return problems;
}

function findLinkProblems(open: unknown): string[] {
  if (!isRecord(open) || typeof open['url'] !== 'string' || !SCHEME_PATTERN.test(open['url'])) {
    return ['open.url must be a link'];
  }

  const unknown = Object.keys(open).filter((key) => key !== 'url' && key !== 'query');
  const problems = unknown.length > 0 ? [`open has unknown fields ${unknown.join(', ')}`] : [];
  const { query = {} } = open;

  if (!isRecord(query)) {
    return [...problems, 'open.query must be an object'];
  }

  for (const [key, item] of Object.entries(query)) {
    const isJson = isRecord(item) && Object.keys(item).length === 1 && isRecord(item['json']);

    if (typeof item !== 'string' && !isJson) {
      problems.push(`open.query.${key} must be a string or { json: object }`);
    }
  }

  const unknownPlaceholders = [...collectStrings(open)].flatMap((text) => [...text.matchAll(PLACEHOLDER_PATTERN)])
    .map((match) => match.groups?.['name'] ?? '').filter((placeholder) => !PLACEHOLDERS.has(placeholder));

  if (unknownPlaceholders.length > 0) {
    problems.push(`unknown placeholders ${unknownPlaceholders.join(', ')}`);
  }

  return problems;
}

function isCountryList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length
    && value.every((code) => typeof code === 'string' && COUNTRY_CODE_PATTERN.test(code));
}

function isPhoneTest(value: unknown): value is PhoneTest {
  return isRecord(value) && Object.keys(value).length === PHONE_TEST_FIELD_COUNT && typeof value['date'] === 'string'
    && DATE_PATTERN.test(value['date']) && typeof value['appVersion'] === 'string' && value['appVersion'].trim() !== '';
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function needsPoint(open: LinkTemplate): boolean {
  return [...collectStrings(open)].some((text) => [...text.matchAll(PLACEHOLDER_PATTERN)].some((match) => POINT_PLACEHOLDERS.has(match.groups?.['name'] ?? '')));
}
