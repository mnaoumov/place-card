import {
  describe,
  expect,
  it
} from 'vitest';

import type { CardValues } from './address-format.ts';

import {
  formatOneLine,
  getAddressFormat,
  getCardLines,
  getCardValues,
  isPostalCodeValid,
  toPlainLatin
} from './address-format.ts';

const MEXICO = getAddressFormat('mx');

const VALUES: CardValues = {
  apartment: 'Int. 3',
  city: 'Santiago de Querétaro',
  country: 'México',
  neighbourhood: 'Centro',
  postalCode: '76000',
  state: 'Querétaro',
  street: 'Avenida Ejemplo 100'
};

describe('getCardLines', () => {
  it('orders Mexico as its address data does, with the apartment after the street', () => {
    expect(getCardLines(MEXICO).map((line) => `${line.field}${line.required ? '*' : ''}${line.typedByUser ? ' (typed)' : ''}`)).toEqual([
      'street*',
      'apartment (typed)',
      'neighbourhood',
      'postalCode*',
      'city*',
      'state*',
      'country'
    ]);
  });

  it('calls the colonia a neighbourhood', () => {
    expect(getCardLines(MEXICO).find((line) => line.field === 'neighbourhood')?.label).toBe('Neighbourhood (colonia)');
  });

  it('falls back to the default entry for a country without data', () => {
    expect(getCardLines(getAddressFormat('XX')).map((line) => line.field)).toEqual(['street', 'apartment', 'city', 'country']);
  });

  it('uses Mexico when the place has no country', () => {
    expect(getAddressFormat(null)).toBe(MEXICO);
  });
});

describe('getCardValues', () => {
  it('joins the street and number, and leaves what was not found empty', () => {
    expect(getCardValues({
      city: 'Ciudad de México',
      country: null,
      countryCode: 'MX',
      houseNumber: null,
      neighbourhood: null,
      postalCode: '06000',
      state: 'Ciudad de México',
      street: 'Plaza de la Constitución'
    }, MEXICO)).toEqual({
      apartment: '',
      city: 'Ciudad de México',
      country: 'México',
      neighbourhood: '',
      postalCode: '06000',
      state: 'Ciudad de México',
      street: 'Plaza de la Constitución'
    });
  });

  it('puts the number after the street', () => {
    expect(
      getCardValues({
        city: null,
        country: 'México',
        countryCode: 'MX',
        houseNumber: '1',
        neighbourhood: null,
        postalCode: null,
        state: null,
        street: 'Avenida Juárez'
      }, MEXICO).street
    ).toBe('Avenida Juárez 1');
  });
});

describe('formatOneLine', () => {
  it('writes Mexico\'s order on one line', () => {
    expect(formatOneLine({ format: MEXICO, includeTypedLines: false, notes: 'Gate code 12', values: VALUES }))
      .toBe('Avenida Ejemplo 100, Centro, 76000 Santiago de Querétaro, Querétaro, México');
  });

  it('adds the apartment and the notes when asked', () => {
    expect(formatOneLine({ format: MEXICO, includeTypedLines: true, notes: ' Gate code 12 ', values: VALUES }))
      .toBe('Avenida Ejemplo 100, Int. 3, Centro, 76000 Santiago de Querétaro, Querétaro, México. Gate code 12');
  });

  it('drops empty lines without leaving stray commas', () => {
    expect(formatOneLine({
      format: MEXICO,
      includeTypedLines: true,
      notes: '',
      values: { ...VALUES, apartment: '', city: '', neighbourhood: '', postalCode: '' }
    })).toBe('Avenida Ejemplo 100, Querétaro, México');
  });

  it('keeps a postal code when the city is missing', () => {
    expect(formatOneLine({ format: MEXICO, includeTypedLines: false, notes: '', values: { ...VALUES, city: '', country: '' } }))
      .toBe('Avenida Ejemplo 100, Centro, 76000, Querétaro');
  });
});

describe('isPostalCodeValid', () => {
  it.each([
    ['76000', true],
    ['', true],
    ['7600', false],
    ['760001', false],
    ['abcde', false]
  ])('checks %s', (code, isValid) => {
    expect(isPostalCodeValid(code, MEXICO)).toBe(isValid);
  });

  it('takes any code where the country has no pattern', () => {
    expect(isPostalCodeValid('x', getAddressFormat('XX'))).toBe(true);
  });
});

describe('toPlainLatin', () => {
  it('drops the accents', () => {
    expect(toPlainLatin('Querétaro, México, Ñuñoa')).toBe('Queretaro, Mexico, Nunoa');
  });
});
