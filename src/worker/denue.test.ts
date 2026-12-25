import {
  describe,
  expect,
  it
} from 'vitest';

import {
  ColoniaServiceError,
  createDenueColonias,
  MAX_CHOICES,
  pickColonias,
  toTitleCase
} from './denue.ts';

const POINT = { lat: 16.7369079, lon: -92.6340536 };
const NEAR = 0.0001;

function entry(colonia: string, latOffset: number, extra: Record<string, string> = {}): Record<string, string> {
  return {
    Colonia: colonia,
    CP: '29230',
    Latitud: String(POINT.lat + latOffset),
    Longitud: String(POINT.lon),
    Ubicacion: 'SAN CRISTÓBAL DE LAS CASAS, San Cristóbal de las Casas, CHIAPAS',
    ...extra
  };
}

describe('pickColonias', () => {
  it('offers the nearest colonias first, one per colonia', () => {
    const choices = pickColonias([
      entry('BARRIO SANTA LUCIA', 3 * NEAR, { CP: '29250' }),
      entry('BARRIO GUADALUPE', NEAR),
      entry('BARRIO DE GUADALUPE', 2 * NEAR),
      entry('COLONIA CENTRO', 4 * NEAR, { CP: '29200' })
    ], POINT);

    expect(choices).toEqual([
      { name: 'Barrio Guadalupe', postalCode: '29230' },
      { name: 'Barrio Santa Lucia', postalCode: '29250' },
      { name: 'Colonia Centro', postalCode: '29200' }
    ]);
  });

  it(`offers at most ${String(MAX_CHOICES)}`, () => {
    const names = ['UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO'];
    expect(pickColonias(names.map((name, index) => entry(name, index * NEAR)), POINT)).toHaveLength(MAX_CHOICES);
  });

  it('writes a colonia the way most of its businesses do, preferring accents', () => {
    const choices = pickColonias([
      entry('COLON Y CIPRES I', NEAR),
      entry('COLON Y CIPRES I', NEAR),
      entry('COLÓN Y CIPRÉS I', 2 * NEAR)
    ], POINT);

    expect(choices).toEqual([{ name: 'Colón y Ciprés I', postalCode: '29230' }]);
  });

  it('skips a business that gives its locality as the colonia', () => {
    const choices = pickColonias([
      entry('ACXOTLA DEL RIO', NEAR, { Ubicacion: 'ACXOTLA DEL RÍO, Totolac, TLAXCALA' }),
      entry('SAN FRANCISCO OCOTELULCO', 2 * NEAR, { Ubicacion: 'ACXOTLA DEL RÍO, Totolac, TLAXCALA' })
    ], POINT);

    expect(choices.map((choice) => choice.name)).toEqual(['San Francisco Ocotelulco']);
  });

  it('gives no postal code when none is five digits, and skips what is not a business', () => {
    const choices = pickColonias([null, 'text', entry('', NEAR), entry('MANCHURIA', NEAR, { CP: '' })], POINT);
    expect(choices).toEqual([{ name: 'Manchuria', postalCode: null }]);
  });

  it('puts a business with no usable point last', () => {
    const choices = pickColonias([entry('LEJOS', NEAR, { Latitud: 'x' }), entry('CERCA', 2 * NEAR)], POINT);
    expect(choices.map((choice) => choice.name)).toEqual(['Cerca', 'Lejos']);
  });
});

describe('toTitleCase', () => {
  it('keeps small words low and Roman numerals high', () => {
    expect(toTitleCase('ISIDRO FABELA PRIMERA SECCIÓN')).toBe('Isidro Fabela Primera Sección');
    expect(toTitleCase('MODERNA DE LA CRUZ II')).toBe('Moderna de la Cruz II');
    expect(toTitleCase('EL CERRILLO')).toBe('El Cerrillo');
  });
});

describe('createDenueColonias', () => {
  it('asks the Buscar method around the point with the token', async () => {
    const asked: URL[] = [];
    const find = createDenueColonias({
      fetchUrl: (url) => {
        asked.push(url);
        return Promise.resolve(Response.json([entry('BARRIO GUADALUPE', NEAR)]));
      },
      token: 'abc-123'
    });

    expect(await find(POINT)).toEqual([{ name: 'Barrio Guadalupe', postalCode: '29230' }]);
    expect(asked.map(String)).toEqual(['https://www.inegi.org.mx/app/api/denue/v1/consulta/Buscar/todos/16.736908,-92.634054/250/abc-123']);
  });

  it('offers nothing when DENUE answers with something other than a list', async () => {
    const find = createDenueColonias({ fetchUrl: () => Promise.resolve(Response.json({ mensaje: 'Sin resultados' })), token: 't' });
    expect(await find(POINT)).toEqual([]);
  });

  it('fails when DENUE fails', async () => {
    const failing = createDenueColonias({ fetchUrl: () => Promise.resolve(new Response('', { status: 500 })), token: 't' });
    await expect(failing(POINT)).rejects.toThrow(ColoniaServiceError);

    const notJson = createDenueColonias({ fetchUrl: () => Promise.resolve(new Response('<html>')), token: 't' });
    await expect(notJson(POINT)).rejects.toThrow(ColoniaServiceError);

    // DENUE answers a token it does not know with a 200 and this plain text (seen on 2026-12-25).
    const badToken = createDenueColonias({ fetchUrl: () => Promise.resolve(new Response('No Autorizado, utilice una clave valida. ')), token: 't' });
    await expect(badToken(POINT)).rejects.toThrow(ColoniaServiceError);
  });
});
