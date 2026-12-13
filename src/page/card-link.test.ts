import {
  describe,
  expect,
  it
} from 'vitest';

import type { CardSnapshot } from './saved-places.ts';

import {
  CARD_LINK_VERSION,
  makeCardLink,
  MAX_CARD_LINK_HASH_LENGTH,
  readCardLink
} from './card-link.ts';
import { getQrPath } from './qr.ts';

const ORIGIN = 'https://place.mnaoumov.dev';

const BELLAS_ARTES: CardSnapshot = {
  countryCode: 'MX',
  includeTypedLines: true,
  name: 'Palacio de Bellas Artes',
  notes: 'Puerta principal, frente a la Alameda',
  plainLatin: false,
  point: { lat: 19.4352, lon: -99.1412 },
  values: {
    apartment: '',
    city: 'Ciudad de México',
    country: 'México',
    neighbourhood: 'Centro',
    postalCode: '06050',
    state: 'CDMX',
    street: 'Avenida Juárez SN'
  }
};

function encodeHash(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return `#card=${btoa(String.fromCodePoint(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/[=]+$/v, '')}`;
}

function hashOf(link: string): string {
  return new URL(link).hash;
}

describe(makeCardLink, () => {
  it('puts the card after # on the site, and reads it back with accents intact', () => {
    const link = makeCardLink(BELLAS_ARTES, ORIGIN);
    expect(link.startsWith(`${ORIGIN}/#card=`)).toBe(true);
    expect(new URL(link).search).toBe('');
    expect(readCardLink(hashOf(link))).toStrictEqual(BELLAS_ARTES);
  });

  it('carries a card with no point', () => {
    const card = { ...BELLAS_ARTES, point: null };
    expect(readCardLink(hashOf(makeCardLink(card, ORIGIN)))).toStrictEqual(card);
  });

  it('fits a QR code for an ordinary card', () => {
    const link = makeCardLink(BELLAS_ARTES, ORIGIN);
    expect(hashOf(link).length).toBeLessThan(MAX_CARD_LINK_HASH_LENGTH);
    expect(getQrPath(link).size).toBeGreaterThan(0);
  });
});

describe(readCardLink, () => {
  it('ignores a hash that is not a card link', () => {
    expect(readCardLink('')).toBeNull();
    expect(readCardLink('#saved')).toBeNull();
  });

  it.each([
    ['not base64', '#card=%%%'],
    ['not JSON', `#card=${btoa('nope')}`],
    ['another version', encodeHash({ card: BELLAS_ARTES, version: CARD_LINK_VERSION + 1 })],
    ['a bad field', encodeHash({ card: { ...BELLAS_ARTES, point: { lat: 200, lon: 0 } }, version: CARD_LINK_VERSION })],
    ['an empty name', encodeHash({ card: { ...BELLAS_ARTES, name: ' ' }, version: CARD_LINK_VERSION })],
    ['too long', `#card=${'A'.repeat(MAX_CARD_LINK_HASH_LENGTH)}`]
  ])('refuses %s', (_what, hash) => {
    expect(readCardLink(hash)).toBe('unreadable');
  });

  it('drops unknown fields', () => {
    expect(readCardLink(encodeHash({ card: { ...BELLAS_ARTES, extra: 'x' }, version: CARD_LINK_VERSION }))).toStrictEqual(BELLAS_ARTES);
  });
});
