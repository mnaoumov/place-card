/**
 * @file
 *
 * Saved places: kept in this browser only, with no account, sync, analytics or cookie, and moved between browsers
 * as a file (`docs/design.md` section 7 point 1). Clearing the browser's data deletes them, which is what the export
 * is for. An imported file is untrusted, so every field is checked before anything is kept.
 */

import type { GeoPoint } from '../shared/place.ts';
import type {
  CardField,
  CardValues
} from './address-format.ts';

import { isValidPoint } from '../shared/place.ts';

/**
 * A card as it travels outside this browser, in a saved place or in a card link.
 */
export interface CardSnapshot {
  /**
   * The ISO country code the card's lines follow, or `null` for the default.
   */
  readonly countryCode: null | string;
  /**
   * `true` when the whole address includes the apartment and the notes.
   */
  readonly includeTypedLines: boolean;
  /**
   * The name the user gave it.
   */
  readonly name: string;
  /**
   * Courier notes.
   */
  readonly notes: string;
  /**
   * `true` when copies are in plain Latin letters.
   */
  readonly plainLatin: boolean;
  /**
   * Where the place is, or `null` when the card had no point.
   */
  readonly point: GeoPoint | null;
  /**
   * The card's lines, as edited.
   */
  readonly values: CardValues;
}

/**
 * The file was read.
 */
export interface ImportDone {
  /**
   * Places that were not here before.
   */
  readonly added: number;
  readonly kind: 'imported';
  /**
   * Places in the file that could not be read, and were left out.
   */
  readonly skipped: number;
  /**
   * Places already here, kept because they were edited at the same time as, or later than, the file's copy.
   */
  readonly unchanged: number;
  /**
   * Places already here, replaced by the file's later copy.
   */
  readonly updated: number;
}

/**
 * The file was not read at all.
 */
export interface ImportRefused {
  readonly kind: 'refused';
  /**
   * Why, for the user.
   */
  readonly message: string;
}

/**
 * What an import did.
 */
export type ImportResult = ImportDone | ImportRefused;

/**
 * The part of `localStorage` the store uses, so tests can pass a fake.
 */
export interface KeyValueStorage {
  readonly getItem: (key: string) => null | string;
  readonly setItem: (key: string, value: string) => void;
}

/**
 * One saved place: the card as the user left it.
 */
export interface SavedPlace extends CardSnapshot {
  /**
   * A random id, kept across export and import so a re-import updates rather than doubles.
   */
  readonly id: string;
  /**
   * When it was first saved, as an ISO date-time.
   */
  readonly savedAt: string;
  /**
   * When it was last saved, as an ISO date-time. An import keeps the later of two copies.
   */
  readonly updatedAt: string;
}

/**
 * An export file's places that could be read.
 */
interface ExportFileReading {
  readonly kind: 'file';
  readonly places: readonly SavedPlace[];
  /**
   * Places that could not be read.
   */
  readonly skipped: number;
}

/**
 * The largest export file an import reads, in bytes.
 */
export const MAX_IMPORT_BYTES = 1_000_000;

/**
 * The most places kept.
 */
export const MAX_PLACES = 1000;

/**
 * The `kind` an export file carries.
 */
export const EXPORT_KIND = 'place-card-saved-places';

/**
 * The export format's version.
 */
export const EXPORT_VERSION = 1;

/**
 * The key the places are kept under in `localStorage`.
 */
export const STORAGE_KEY = 'place-card.saved-places';

/**
 * The longest name a saved place takes.
 */
export const MAX_NAME_LENGTH = 200;

/**
 * The longest card line a saved place takes.
 */
export const MAX_LINE_LENGTH = 300;

/**
 * The longest courier notes a saved place takes.
 */
export const MAX_NOTES_LENGTH = 2000;

const MAX_ID_LENGTH = 64;
const ID_PATTERN = /^[\w\-]+$/v;
const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/v;
const ISO_DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/v;
const JSON_INDENT = 2;

const CARD_FIELDS: readonly CardField[] = ['apartment', 'city', 'country', 'neighbourhood', 'postalCode', 'state', 'street'];

/**
 * The saved places of this browser.
 */
export class SavedPlaceStore {
  /**
   * `false` when the browser gives no storage, so no place can be kept.
   */
  public readonly isAvailable: boolean;

  /**
   * Opens the store.
   *
   * @param storage - Where the places are kept, or `null` when the browser gives no storage.
   */
  public constructor(private readonly storage: KeyValueStorage | null) {
    this.isAvailable = storage !== null;
  }

  /**
   * Builds the export file.
   *
   * @param now - The export's time.
   * @returns The file's text.
   */
  public exportFile(now: Date): string {
    return `${JSON.stringify({ exportedAt: now.toISOString(), kind: EXPORT_KIND, places: this.list(), version: EXPORT_VERSION }, null, JSON_INDENT)}\n`;
  }

  /**
   * Finds a place.
   *
   * @param id - Its id.
   * @returns The place, or `null`.
   */
  public get(id: string): null | SavedPlace {
    return readPlaces(this.storage).find((place) => place.id === id) ?? null;
  }

  /**
   * Reads an export file and merges it in. A place already here is replaced only by a later copy.
   *
   * @param text - The file's text.
   * @returns What was done.
   */
  public importFile(text: string): ImportResult {
    const file = parseExportFile(text);

    if (file.kind === 'refused') {
      return file;
    }

    const merged = readPlaces(this.storage);
    const indexById = new Map(merged.map((place, index) => [place.id, index]));
    let added = 0;
    let updated = 0;
    let unchanged = 0;

    for (const imported of file.places) {
      const index = indexById.get(imported.id);
      const existing = index === undefined ? undefined : merged[index];

      if (index === undefined || !existing) {
        if (merged.length >= MAX_PLACES) {
          return { kind: 'refused', message: `At most ${String(MAX_PLACES)} places can be kept. Nothing was imported.` };
        }

        indexById.set(imported.id, merged.length);
        merged.push(imported);
        added++;
      } else if (imported.updatedAt > existing.updatedAt) {
        merged[index] = imported;
        updated++;
      } else {
        unchanged++;
      }
    }

    const isKept = added + updated === 0 || didWritePlaces(this.storage, merged);
    return isKept
      ? { added, kind: 'imported', skipped: file.skipped, unchanged, updated }
      : { kind: 'refused', message: 'The browser did not let the page keep the places. Nothing was imported.' };
  }

  /**
   * Lists the places, by name.
   *
   * @returns The places.
   */
  public list(): readonly SavedPlace[] {
    return readPlaces(this.storage).toSorted((a, b) => a.name.localeCompare(b.name) || a.savedAt.localeCompare(b.savedAt));
  }

  /**
   * Forgets a place.
   *
   * @param id - Its id.
   * @returns `true` when the change was kept.
   */
  public remove(id: string): boolean {
    return didWritePlaces(this.storage, readPlaces(this.storage).filter((place) => place.id !== id));
  }

  /**
   * Saves a place, replacing the one with the same id.
   *
   * @param place - The place.
   * @returns `true` when it was kept; `false` when it is not valid, the list is full, or the browser refused.
   */
  public save(place: SavedPlace): boolean {
    if (!readSavedPlace(place)) {
      return false;
    }

    const places = readPlaces(this.storage);
    const index = places.findIndex((candidate) => candidate.id === place.id);

    if (index === -1) {
      if (places.length >= MAX_PLACES) {
        return false;
      }

      places.push(place);
    } else {
      places[index] = place;
    }

    return didWritePlaces(this.storage, places);
  }
}

/**
 * The file name an export is offered under.
 *
 * @param now - The export's time.
 * @returns A name such as `place-card-saved-places-2026-12-04.json`.
 */
export function getExportFileName(now: Date): string {
  return `${EXPORT_KIND}-${now.toISOString().slice(0, 'yyyy-mm-dd'.length)}.json`;
}

/**
 * Checks one card as it travels outside this browser: in a saved place, or in a card link. Unknown fields are
 * dropped.
 *
 * @param value - The value.
 * @returns The card, or `null` when any field is missing or wrong.
 */
export function readCardSnapshot(value: unknown): CardSnapshot | null {
  if (!isRecord(value)) {
    return null;
  }

  const { countryCode, includeTypedLines, name, notes, plainLatin, point, values } = value;

  if (
    typeof includeTypedLines !== 'boolean' || typeof plainLatin !== 'boolean' || !isName(name)
    || !isText(notes, MAX_NOTES_LENGTH) || !isCountryCode(countryCode)
  ) {
    return null;
  }

  const readPoint = point === null ? null : readGeoPoint(point);
  const readValues = readCardValues(values);

  return !readValues || (point !== null && !readPoint) ? null : { countryCode, includeTypedLines, name, notes, plainLatin, point: readPoint, values: readValues };
}

/**
 * Checks one place from storage or a file. Unknown fields are dropped.
 *
 * @param value - The value.
 * @returns The place, or `null` when any field is missing or wrong.
 */
export function readSavedPlace(value: unknown): null | SavedPlace {
  if (!isRecord(value)) {
    return null;
  }

  const { id, savedAt, updatedAt } = value;
  const snapshot = readCardSnapshot(value);

  return snapshot && isId(id) && isDateTime(savedAt) && isDateTime(updatedAt) ? { ...snapshot, id, savedAt, updatedAt } : null;
}

function didWritePlaces(storage: KeyValueStorage | null, places: readonly SavedPlace[]): boolean {
  if (!storage) {
    return false;
  }

  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(places));
    return true;
  } catch {
    return false;
  }
}

function isCountryCode(value: unknown): value is null | string {
  return value === null || (typeof value === 'string' && COUNTRY_CODE_PATTERN.test(value));
}

function isDateTime(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE_TIME_PATTERN.test(value) && !Number.isNaN(Date.parse(value));
}

function isId(value: unknown): value is string {
  return isText(value, MAX_ID_LENGTH) && ID_PATTERN.test(value);
}

function isName(value: unknown): value is string {
  return isText(value, MAX_NAME_LENGTH) && value.trim() !== '';
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length <= maxLength;
}

function parseExportFile(text: string): ExportFileReading | ImportRefused {
  const parsed = parseJson(text);

  if (!isRecord(parsed) || parsed['kind'] !== EXPORT_KIND) {
    return { kind: 'refused', message: 'This is not a Place Card export file. Nothing was imported.' };
  }

  const { places, version } = parsed;

  if (typeof version !== 'number' || version > EXPORT_VERSION) {
    return { kind: 'refused', message: 'This file was made by a newer Place Card. Reload the page and try again.' };
  }

  if (!Array.isArray(places)) {
    return { kind: 'refused', message: 'This export file has no places in it. Nothing was imported.' };
  }

  const read = places.map((value) => readSavedPlace(value)).filter((place) => place !== null);
  return { kind: 'file', places: read, skipped: places.length - read.length };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function readCardValues(value: unknown): CardValues | null {
  if (!isRecord(value)) {
    return null;
  }

  const read: Partial<Record<CardField, string>> = {};

  for (const field of CARD_FIELDS) {
    const line = value[field];

    if (!isText(line, MAX_LINE_LENGTH)) {
      return null;
    }

    read[field] = line;
  }

  return read as CardValues;
}

function readGeoPoint(value: unknown): GeoPoint | null {
  if (!isRecord(value)) {
    return null;
  }

  const { lat, lon } = value;

  if (typeof lat !== 'number' || typeof lon !== 'number') {
    return null;
  }

  const point = { lat, lon };
  return isValidPoint(point) ? point : null;
}

function readPlaces(storage: KeyValueStorage | null): SavedPlace[] {
  let text: null | string;

  try {
    text = storage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return [];
  }

  if (!text) {
    return [];
  }

  const parsed = parseJson(text);
  return Array.isArray(parsed) ? parsed.map((value) => readSavedPlace(value)).filter((place) => place !== null) : [];
}
