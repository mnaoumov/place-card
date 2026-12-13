/**
 * @file
 *
 * Which apps the user pinned and hid, and the order the "Use in an app" screen lists them in (`docs/design.md`
 * section 8 points 4 to 6): taxi and delivery apart, pinned apps on top, then the place's country's apps, then the
 * rest. A web page cannot tell which apps are installed, so any app can be hidden. Kept in this browser only.
 */

import type {
  AppUse,
  CatalogApp
} from './catalog.ts';
import type { KeyValueStorage } from './saved-places.ts';

/**
 * The user's choices.
 */
export interface AppPreferences {
  /**
   * Ids of hidden apps.
   */
  readonly hidden: readonly string[];
  /**
   * Ids of pinned apps, first pinned first.
   */
  readonly pinned: readonly string[];
}

/**
 * One visible app.
 */
export interface ListedApp {
  readonly app: CatalogApp;
  /**
   * `false` when the app does not list the place's country.
   */
  readonly isForCountry: boolean;
  readonly isPinned: boolean;
}

/**
 * The apps as the screen lists them.
 */
export interface OrderedApps {
  /**
   * Hidden apps, by name.
   */
  readonly hidden: readonly CatalogApp[];
  /**
   * Visible apps of each use, in order.
   */
  readonly shown: Readonly<Record<AppUse, readonly ListedApp[]>>;
}

/**
 * The key the choices are kept under in `localStorage`.
 */
export const PREFERENCES_KEY = 'place-card.app-preferences';

const MAX_IDS = 100;
const MAX_ID_LENGTH = 40;
const NO_PREFERENCES: AppPreferences = { hidden: [], pinned: [] };

/**
 * The pinned and hidden apps of this browser.
 */
export class AppPreferenceStore {
  /**
   * The choices as they are now.
   *
   * @returns The choices.
   */
  public get current(): AppPreferences {
    return this.preferences;
  }

  private preferences: AppPreferences;

  /**
   * Reads the stored choices.
   *
   * @param storage - The storage, or `null` when the browser gives none.
   */
  public constructor(private readonly storage: KeyValueStorage | null) {
    this.preferences = readPreferences(storage);
  }

  /**
   * Hides an app, and unpins it.
   *
   * @param id - The app's id.
   */
  public hide(id: string): void {
    this.write({ hidden: addId(this.preferences.hidden, id), pinned: this.preferences.pinned.filter((pinned) => pinned !== id) });
  }

  /**
   * Pins an app below the ones already pinned, and shows it.
   *
   * @param id - The app's id.
   */
  public pin(id: string): void {
    this.write({ hidden: this.preferences.hidden.filter((hidden) => hidden !== id), pinned: addId(this.preferences.pinned, id) });
  }

  /**
   * Shows a hidden app again.
   *
   * @param id - The app's id.
   */
  public show(id: string): void {
    this.write({ ...this.preferences, hidden: this.preferences.hidden.filter((hidden) => hidden !== id) });
  }

  /**
   * Unpins an app.
   *
   * @param id - The app's id.
   */
  public unpin(id: string): void {
    this.write({ ...this.preferences, pinned: this.preferences.pinned.filter((pinned) => pinned !== id) });
  }

  private write(preferences: AppPreferences): void {
    this.preferences = preferences;

    try {
      this.storage?.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
    } catch {
      // The choice still holds until the page is closed.
    }
  }
}

/**
 * Orders the apps for the screen.
 *
 * @param apps - The catalog.
 * @param preferences - The user's choices.
 * @param countryCode - The place's country, or `null` when it is not known.
 * @returns The apps, grouped.
 */
export function orderApps(apps: readonly CatalogApp[], preferences: AppPreferences, countryCode: null | string): OrderedApps {
  const country = countryCode?.toUpperCase() ?? null;
  const hiddenIds = new Set(preferences.hidden);
  const listed = apps.filter((app) => !hiddenIds.has(app.id)).map((app): ListedApp => ({
    app,
    isForCountry: country === null || app.countries.includes(country),
    isPinned: preferences.pinned.includes(app.id)
  }));
  const sorted = listed.toSorted((a, b) => rankApp(a, preferences) - rankApp(b, preferences) || a.app.name.localeCompare(b.app.name));

  return {
    hidden: apps.filter((app) => hiddenIds.has(app.id)).toSorted((a, b) => a.name.localeCompare(b.name)),
    shown: {
      delivery: sorted.filter((item) => item.app.use === 'delivery'),
      taxi: sorted.filter((item) => item.app.use === 'taxi')
    }
  };
}

/**
 * Reads the stored choices. Anything unreadable counts as no choice.
 *
 * @param storage - The storage, or `null` when the browser gives none.
 * @returns The choices.
 */
export function readPreferences(storage: KeyValueStorage | null): AppPreferences {
  let text: null | string;

  try {
    text = storage?.getItem(PREFERENCES_KEY) ?? null;
  } catch {
    return NO_PREFERENCES;
  }

  if (!text) {
    return NO_PREFERENCES;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    return NO_PREFERENCES;
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return NO_PREFERENCES;
  }

  const { hidden, pinned } = parsed as Readonly<Record<string, unknown>>;
  return { hidden: readIds(hidden), pinned: readIds(pinned) };
}

function addId(ids: readonly string[], id: string): readonly string[] {
  return ids.includes(id) ? ids : [...ids, id].slice(-MAX_IDS);
}

function rankApp(item: ListedApp, preferences: AppPreferences): number {
  if (item.isPinned) {
    return preferences.pinned.indexOf(item.app.id);
  }

  return item.isForCountry ? MAX_IDS : MAX_IDS + 1;
}

function readIds(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const ids = value.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= MAX_ID_LENGTH);
  return [...new Set(ids)].slice(0, MAX_IDS);
}
