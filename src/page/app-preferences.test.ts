import {
  describe,
  expect,
  it
} from 'vitest';

import type { ListedApp } from './app-preferences.ts';
import type { CatalogApp } from './catalog.ts';
import type { KeyValueStorage } from './saved-places.ts';

import {
  AppPreferenceStore,
  orderApps,
  PREFERENCES_KEY,
  readPreferences
} from './app-preferences.ts';

class MemoryStorage implements KeyValueStorage {
  public readonly items = new Map<string, string>();

  public getItem(key: string): null | string {
    return this.items.get(key) ?? null;
  }

  public setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

function makeApp(id: string, use: CatalogApp['use'], countries: readonly string[] = ['MX']): CatalogApp {
  return {
    countries,
    id,
    level: 'copy-and-open',
    name: id.toUpperCase(),
    open: { url: `${id}://` },
    source: 'A test.',
    tested: null,
    use,
    website: `https://${id}.example/`
  };
}

const APPS = [makeApp('alpha', 'taxi'), makeApp('bravo', 'taxi', ['UA']), makeApp('charlie', 'taxi'), makeApp('delta', 'delivery')];

function ids(apps: readonly ListedApp[]): string[] {
  return apps.map((item) => item.app.id);
}

describe(orderApps, () => {
  it('keeps taxi and delivery apart, the country\'s apps first', () => {
    const ordered = orderApps(APPS, { hidden: [], pinned: [] }, 'mx');
    expect(ids(ordered.shown.taxi)).toStrictEqual(['alpha', 'charlie', 'bravo']);
    expect(ids(ordered.shown.delivery)).toStrictEqual(['delta']);
    expect(ordered.shown.taxi.map((item) => item.isForCountry)).toStrictEqual([true, true, false]);
  });

  it('puts pinned apps on top in pin order, and leaves hidden ones out', () => {
    const ordered = orderApps(APPS, { hidden: ['alpha'], pinned: ['bravo', 'charlie'] }, 'MX');
    expect(ids(ordered.shown.taxi)).toStrictEqual(['bravo', 'charlie']);
    expect(ordered.hidden.map((app) => app.id)).toStrictEqual(['alpha']);
  });

  it('treats every app as the country\'s when the country is not known', () => {
    const ordered = orderApps(APPS, { hidden: [], pinned: [] }, null);
    expect(ids(ordered.shown.taxi)).toStrictEqual(['alpha', 'bravo', 'charlie']);
  });
});

describe(AppPreferenceStore, () => {
  it('pins, hides, shows and unpins, and keeps the choices', () => {
    const storage = new MemoryStorage();
    const store = new AppPreferenceStore(storage);
    store.pin('alpha');
    store.pin('bravo');
    store.pin('alpha');
    expect(store.current.pinned).toStrictEqual(['alpha', 'bravo']);
    store.hide('alpha');
    expect(store.current).toStrictEqual({ hidden: ['alpha'], pinned: ['bravo'] });
    store.pin('alpha');
    expect(store.current).toStrictEqual({ hidden: [], pinned: ['bravo', 'alpha'] });
    store.unpin('bravo');
    store.hide('charlie');
    store.show('charlie');
    expect(new AppPreferenceStore(storage).current).toStrictEqual({ hidden: [], pinned: ['alpha'] });
  });

  it('works without storage', () => {
    const store = new AppPreferenceStore(null);
    store.hide('alpha');
    expect(store.current.hidden).toStrictEqual(['alpha']);
  });
});

describe(readPreferences, () => {
  it.each(['not json', 'null', '[]', '{"pinned": 3}'])('reads %s as no choice', (text) => {
    const storage = new MemoryStorage();
    storage.setItem(PREFERENCES_KEY, text);
    expect(readPreferences(storage)).toStrictEqual({ hidden: [], pinned: [] });
  });

  it('drops ids that are not short strings, and repeats', () => {
    const storage = new MemoryStorage();
    storage.setItem(PREFERENCES_KEY, JSON.stringify({ hidden: ['a', 'a', 1, '', 'x'.repeat(41)], pinned: ['b'] }));
    expect(readPreferences(storage)).toStrictEqual({ hidden: ['a'], pinned: ['b'] });
  });
});
