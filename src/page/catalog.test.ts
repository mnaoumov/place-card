import {
  readdirSync,
  readFileSync
} from 'node:fs';
import {
  describe,
  expect,
  it
} from 'vitest';

import type {
  CatalogApp,
  PlaceForApp
} from './catalog.ts';

import {
  buildAppLink,
  CATALOG,
  ENTRY_FIELDS,
  findEntryProblems,
  readCatalog
} from './catalog.ts';

interface SchemaFile {
  readonly properties: Readonly<Record<string, unknown>>;
  readonly required: readonly string[];
}

const APPS_FOLDER = new URL('catalog/apps/', import.meta.url);
const SCHEMA_FILE = new URL('catalog/app.schema.json', import.meta.url);

// The fixed public place every link is built from.
const BELLAS_ARTES: PlaceForApp = {
  address: 'Avenida Juárez SN, Centro, 06050 Ciudad de México, CDMX, México',
  name: 'Palacio de Bellas Artes',
  point: { lat: 19.4352, lon: -99.1412 }
};

const EXPECTED_LINKS: Readonly<Record<string, string>> = {
  didi: 'intent://didirider.page.link/#Intent;scheme=https;package=com.didiglobal.passenger;end',
  didifood: 'gsodacustomer://',
  indrive: 'intent:19.4352,-99.1412?q=19.4352,-99.1412(Palacio%20de%20Bellas%20Artes)#Intent;scheme=geo;package=sinet.startup.inDriver;end',
  rappi: 'gbrappi://',
  // Uber's documented drop[0] object, in the catalog file's key order.
  uber: 'https://m.uber.com/looking?pickup=my_location&drop%5B0%5D=%7B%22latitude%22%3A19.4352%2C%22longitude%22%3A-99.1412%2C%22addressLine1%22%3A%22Palacio%20de%20Bellas%20Artes%22%2C%22addressLine2%22%3A%22Avenida%20Ju%C3%A1rez%20SN%2C%20Centro%2C%2006050%20Ciudad%20de%20M%C3%A9xico%2C%20CDMX%2C%20M%C3%A9xico%22%7D',
  ubereats: 'https://www.ubereats.com/mx'
};

function findApp(id: string): CatalogApp {
  const app = CATALOG.find((candidate) => candidate.id === id);

  if (!app) {
    throw new Error(`No app ${id} in the catalog.`);
  }

  return app;
}

function makeEntry(overrides: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return {
    countries: ['MX'],
    id: 'sample',
    level: 'copy-and-open',
    name: 'Sample',
    open: { url: 'sample://' },
    source: 'A test.',
    tested: null,
    use: 'taxi',
    website: 'https://example.com/',
    ...overrides
  };
}

function readFiles(): Record<string, unknown> {
  return Object.fromEntries(readdirSync(APPS_FOLDER).map((file) => [`./catalog/apps/${file}`, readJson(new URL(file, APPS_FOLDER))]));
}

function readJson(url: URL): unknown {
  const content: unknown = JSON.parse(readFileSync(url, 'utf-8'));
  return content;
}

describe('the catalog files', () => {
  it('every file passes the schema checks and points at the schema', () => {
    const files = readFiles();
    expect(Object.keys(files).length).toBeGreaterThan(0);

    for (const [path, content] of Object.entries(files)) {
      expect(findEntryProblems(content, path), path).toStrictEqual([]);
      expect((content as Record<string, unknown>)['$schema'], path).toBe('../app.schema.json');
    }
  });

  it('the page loads every file', () => {
    expect(CATALOG.map((app) => app.id).toSorted()).toStrictEqual(Object.keys(EXPECTED_LINKS).toSorted());
  });

  it('the JSON schema and the checker know the same fields', () => {
    const schema = JSON.parse(readFileSync(SCHEMA_FILE, 'utf-8')) as SchemaFile;
    expect(schema.required).toStrictEqual(ENTRY_FIELDS);
    expect(Object.keys(schema.properties).filter((key) => key !== '$schema')).toStrictEqual(ENTRY_FIELDS);
  });

  it('no app claims a level a phone test has not shown', () => {
    expect(CATALOG.filter((app) => app.level !== 'copy-and-open' && app.tested === null)).toStrictEqual([]);
  });

  it.each(Object.entries(EXPECTED_LINKS))('builds the %s link for the Palacio de Bellas Artes', (id, expected) => {
    expect(buildAppLink(findApp(id), BELLAS_ARTES)).toBe(expected);
  });
});

describe(findEntryProblems, () => {
  it('accepts a minimal entry', () => {
    expect(findEntryProblems(makeEntry({}), 'catalog/apps/sample.json')).toStrictEqual([]);
  });

  it('refuses an id that is not the file name', () => {
    expect(findEntryProblems(makeEntry({}), 'catalog/apps/other.json')).toHaveLength(1);
  });

  it('refuses a claimed level with no phone test', () => {
    expect(findEntryProblems(makeEntry({ level: 'filled-in' }), 'sample.json')).toStrictEqual(['level filled-in needs a phone test in tested']);
    expect(findEntryProblems(makeEntry({ level: 'filled-in', tested: { appVersion: '1.0', date: '2026-12-13' } }), 'sample.json')).toStrictEqual([]);
  });

  it('refuses unknown fields, placeholders and bad values', () => {
    const problems = findEntryProblems(
      makeEntry({ countries: ['mx'], extra: 1, open: { query: { a: '{street}', b: 2 }, url: 'sample://' }, use: 'walk', website: 'ftp://example.com' }),
      'sample.json'
    );
    expect(problems).toStrictEqual([
      'unknown fields extra',
      'use must be one of delivery, taxi',
      'countries must be distinct ISO codes, at least one',
      'open.query.b must be a string or { json: object }',
      'unknown placeholders street',
      'website must be an https link'
    ]);
  });

  it('refuses an unknown placeholder in an address with no query', () => {
    expect(findEntryProblems(makeEntry({ open: { url: 'sample://{street}' } }), 'sample.json')).toStrictEqual(['unknown placeholders street']);
  });

  it('refuses what is not an object', () => {
    expect(findEntryProblems([], 'sample.json')).toStrictEqual(['not an object']);
  });
});

describe(readCatalog, () => {
  it('throws on a broken file', () => {
    expect(() => readCatalog({ './catalog/apps/sample.json': makeEntry({ name: '' }) })).toThrow(/sample\.json: name/v);
  });
});

describe(buildAppLink, () => {
  it('falls back to the website when the link needs a point the card does not have', () => {
    const uber = findApp('uber');
    expect(buildAppLink(uber, { ...BELLAS_ARTES, point: null })).toBe(uber.website);
  });

  it('encodes a name that would end an address early', () => {
    const place = { ...BELLAS_ARTES, name: 'Bar (2) #1;end' };
    expect(buildAppLink(findApp('indrive'), place)).toContain('(Bar%20%282%29%20%231%3Bend)#Intent;');
  });

  it('falls back to the inDrive website when the card has no point', () => {
    const indrive = findApp('indrive');
    expect(buildAppLink(indrive, { ...BELLAS_ARTES, point: null })).toBe(indrive.website);
  });

  it('fills placeholders in plain query values', () => {
    const app: CatalogApp = { ...findApp('rappi'), open: { query: { q: '{name} @ {lat},{lon}' }, url: 'sample://go' } };
    expect(buildAppLink(app, BELLAS_ARTES)).toBe(`sample://go?q=${encodeURIComponent('Palacio de Bellas Artes @ 19.4352,-99.1412')}`);
  });
});
