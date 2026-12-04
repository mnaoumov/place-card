import {
  describe,
  expect,
  it
} from 'vitest';

import type {
  KeyValueStorage,
  SavedPlace
} from './saved-places.ts';

import {
  EXPORT_KIND,
  EXPORT_VERSION,
  getExportFileName,
  MAX_PLACES,
  readSavedPlace,
  SavedPlaceStore,
  STORAGE_KEY
} from './saved-places.ts';

class MemoryStorage implements KeyValueStorage {
  public isFull = false;
  public readonly items = new Map<string, string>();

  public getItem(key: string): null | string {
    return this.items.get(key) ?? null;
  }

  public setItem(key: string, value: string): void {
    if (this.isFull) {
      throw new DOMException('Full', 'QuotaExceededError');
    }

    this.items.set(key, value);
  }
}

const BELLAS_ARTES: SavedPlace = {
  countryCode: 'MX',
  id: '0f0e9d1c-1111-4222-8333-944455556666',
  includeTypedLines: true,
  name: 'Bellas Artes',
  notes: 'Main entrance',
  plainLatin: false,
  point: { lat: 19.4352, lon: -99.1412 },
  savedAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  values: {
    apartment: '',
    city: 'Ciudad de México',
    country: 'México',
    neighbourhood: 'Centro',
    postalCode: '06050',
    state: 'CDMX',
    street: 'Av. Juárez s/n'
  }
};

const ZOCALO: SavedPlace = {
  ...BELLAS_ARTES,
  id: 'zocalo',
  includeTypedLines: false,
  name: 'Zócalo',
  notes: '',
  point: null,
  values: { ...BELLAS_ARTES.values, postalCode: '06000', street: 'Plaza de la Constitución' }
};

const NOW = new Date('2026-12-04T09:00:00.000Z');

function exportOf(places: readonly unknown[]): string {
  return JSON.stringify({ exportedAt: NOW.toISOString(), kind: EXPORT_KIND, places, version: EXPORT_VERSION });
}

describe('SavedPlaceStore', () => {
  it('saves, lists by name, replaces by id and forgets', () => {
    const store = new SavedPlaceStore(new MemoryStorage());

    expect(store.save(ZOCALO)).toBe(true);
    expect(store.save(BELLAS_ARTES)).toBe(true);
    expect(store.list().map((place) => place.name)).toEqual(['Bellas Artes', 'Zócalo']);

    expect(store.save({ ...ZOCALO, name: 'Plaza' })).toBe(true);
    expect(store.list()).toHaveLength(2);
    expect(store.get('zocalo')?.name).toBe('Plaza');

    expect(store.remove('zocalo')).toBe(true);
    expect(store.list()).toEqual([BELLAS_ARTES]);
  });

  it('refuses an invalid place and says so when the browser refuses', () => {
    const storage = new MemoryStorage();
    const store = new SavedPlaceStore(storage);

    expect(store.save({ ...ZOCALO, name: '  ' })).toBe(false);
    storage.isFull = true;
    expect(store.save(ZOCALO)).toBe(false);
    expect(store.list()).toEqual([]);
  });

  it('works with no storage at all', () => {
    const store = new SavedPlaceStore(null);

    expect(store.isAvailable).toBe(false);
    expect(store.save(ZOCALO)).toBe(false);
    expect(store.list()).toEqual([]);
  });

  it('drops a damaged stored entry and keeps the rest', () => {
    const storage = new MemoryStorage();
    storage.items.set(STORAGE_KEY, JSON.stringify([ZOCALO, { id: 'broken' }]));

    expect(new SavedPlaceStore(storage).list()).toEqual([ZOCALO]);

    storage.items.set(STORAGE_KEY, 'not json');
    expect(new SavedPlaceStore(storage).list()).toEqual([]);
  });

  it('round-trips through an export file', () => {
    const source = new SavedPlaceStore(new MemoryStorage());
    source.save(BELLAS_ARTES);
    source.save(ZOCALO);
    const file = source.exportFile(NOW);

    expect(JSON.parse(file)).toMatchObject({ exportedAt: NOW.toISOString(), kind: EXPORT_KIND, version: EXPORT_VERSION });

    const target = new SavedPlaceStore(new MemoryStorage());
    expect(target.importFile(file)).toEqual({ added: 2, kind: 'imported', skipped: 0, unchanged: 0, updated: 0 });
    expect(target.list()).toEqual(source.list());

    expect(target.importFile(file)).toEqual({ added: 0, kind: 'imported', skipped: 0, unchanged: 2, updated: 0 });
  });

  it('keeps the later edit when a place is in both', () => {
    const store = new SavedPlaceStore(new MemoryStorage());
    store.save(ZOCALO);
    store.save({ ...BELLAS_ARTES, name: 'Edited here', updatedAt: '2026-12-03T10:00:00.000Z' });

    const result = store.importFile(exportOf([
      { ...ZOCALO, name: 'Edited there', updatedAt: '2026-12-02T10:00:00.000Z' },
      BELLAS_ARTES
    ]));

    expect(result).toEqual({ added: 0, kind: 'imported', skipped: 0, unchanged: 1, updated: 1 });
    expect(store.get('zocalo')?.name).toBe('Edited there');
    expect(store.get(BELLAS_ARTES.id)?.name).toBe('Edited here');
  });

  it('skips unreadable places in a file and imports the rest', () => {
    const store = new SavedPlaceStore(new MemoryStorage());

    expect(store.importFile(exportOf([ZOCALO, { ...BELLAS_ARTES, point: { lat: 200, lon: 0 } }, 'text'])))
      .toEqual({ added: 1, kind: 'imported', skipped: 2, unchanged: 0, updated: 0 });
  });

  it('refuses a file that is not an export', () => {
    const store = new SavedPlaceStore(new MemoryStorage());

    expect(store.importFile('{')).toMatchObject({ kind: 'refused' });
    expect(store.importFile(JSON.stringify([ZOCALO]))).toMatchObject({ kind: 'refused' });
    expect(store.importFile(JSON.stringify({ kind: EXPORT_KIND, places: [], version: EXPORT_VERSION + 1 })))
      .toMatchObject({ kind: 'refused', message: expect.stringContaining('newer') as unknown });
    expect(store.importFile(JSON.stringify({ kind: EXPORT_KIND, version: EXPORT_VERSION })))
      .toMatchObject({ kind: 'refused' });
    expect(store.list()).toEqual([]);
  });

  it('refuses an import past the limit and keeps what was there', () => {
    const store = new SavedPlaceStore(new MemoryStorage());
    store.save(ZOCALO);
    const many = Array.from({ length: MAX_PLACES }, (_, index) => ({ ...BELLAS_ARTES, id: `place-${String(index)}` }));

    expect(store.importFile(exportOf(many))).toMatchObject({ kind: 'refused' });
    expect(store.list()).toEqual([ZOCALO]);
  });

  it('refuses an import the browser will not keep', () => {
    const storage = new MemoryStorage();
    const store = new SavedPlaceStore(storage);
    storage.isFull = true;

    expect(store.importFile(exportOf([ZOCALO]))).toMatchObject({ kind: 'refused' });
  });
});

describe('readSavedPlace', () => {
  it('reads a valid place and drops unknown fields', () => {
    expect(readSavedPlace({ ...ZOCALO, extra: '<script>' })).toEqual(ZOCALO);
  });

  it.each([
    ['an id with other characters', { id: '../x' }],
    ['an empty id', { id: '' }],
    ['a name that is too long', { name: 'x'.repeat(201) }],
    ['notes that are not text', { notes: 1 }],
    ['a lower-case country code', { countryCode: 'mx' }],
    ['a date that is not ISO', { savedAt: 'yesterday' }],
    ['a switch that is not a boolean', { plainLatin: 'yes' }],
    ['a point with text', { point: { lat: '19', lon: -99 } }],
    ['a missing card line', { values: { ...ZOCALO.values, city: undefined } }],
    ['a card line that is too long', { values: { ...ZOCALO.values, street: 'x'.repeat(301) } }]
  ])('refuses %s', (_, change) => {
    expect(readSavedPlace({ ...ZOCALO, ...change })).toBeNull();
  });

  it('refuses what is not an object', () => {
    expect(readSavedPlace(null)).toBeNull();
    expect(readSavedPlace([ZOCALO])).toBeNull();
  });
});

describe('getExportFileName', () => {
  it('names the file by the day', () => {
    expect(getExportFileName(NOW)).toBe('place-card-saved-places-2026-12-04.json');
  });
});
