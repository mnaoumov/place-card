// CSpell:disable -- the fixtures are ge0 codes and place names in other languages, not words.
import {
  describe,
  expect,
  it
} from 'vitest';

import { readOrganicMapsLink } from './organic-maps.ts';
import { readInput } from './read-input.ts';

// Upstream allows this much error for a nine-character code (`libs/ge0/ge0_tests/parser_tests.cpp`).
const LAT_TOLERANCE = 8 / (2 ** 30 - 1) * 180 / 1.77;
const LON_TOLERANCE = 8 / (2 ** 30 - 1) * 360 / 1.77;

function expectPoint(link: string, lat: number, lon: number): void {
  const place = read(link);

  expect(place).not.toBeNull();
  expect(Math.abs((place?.point.lat ?? NaN) - lat)).toBeLessThanOrEqual(LAT_TOLERANCE);
  expect(Math.abs((place?.point.lon ?? NaN) - lon)).toBeLessThanOrEqual(LON_TOLERANCE);
}

function read(link: string): ReturnType<typeof readOrganicMapsLink> {
  return readOrganicMapsLink(new URL(link));
}

describe('readOrganicMapsLink', () => {
  // The codes and points are Organic Maps' own parser tests, so this decoder reads what the app writes.
  it.each([
    ['ge0://AwAAAAAAAA/Name', 0, 0],
    ['ge0://Byqqqqqqqq/Name', 45, 0],
    ['ge0://B6qqqqqqqq/Name', 90, 0],
    ['ge0://BVVVVVVVVV/Name', -90, 179.999999],
    ['ge0://BP________/Name', -0.000001, -0.000001],
    ['ge0://Bzqqqqqqqq/Name', 45, 45],
    ['ge0://BaF6F6F6F6/Name', -20, 20],
    ['ge0://B4srhdHVVt/Name', 64.5234, 12.1234],
    ['ge0://B_________/Name', 90, 179.999999],
    ['ge0://Bqqqqqqqqq/Name', 90, -180],
    ['ge0://BAAAAAAAAA/Name', -90, -180],
    ['https://omaps.app/Byqqqqqqqq/Name', 45, 0],
    // eslint-disable-next-line unicorn/prefer-https -- the old http form must still be read.
    ['http://omaps.app/Byqqqqqqqq/Name', 45, 0],
    ['https://ge0.me/Byqqqqqqqq/Name', 45, 0],
    ['om://Byqqqqqqqq/Name', 45, 0]
  ])('decodes the point of %s', (link, lat, lon) => {
    expectPoint(link, lat, lon);
  });

  it('decodes a place in Mexico City: Palacio de Bellas Artes at zoom 17', () => {
    // Written by Organic Maps' own encoder (`libs/ge0/url_generator.cpp`) for 19.4352, -99.1412.
    const place = read('https://omaps.app/0h8uddVwbr/Palacio_de_Bellas_Artes');

    expect(place?.name).toBe('Palacio de Bellas Artes');
    expect(place?.point.lat).toBeCloseTo(19.4352, 5);
    expect(place?.point.lon).toBeCloseTo(-99.1412, 5);
  });

  it.each([
    ['https://omaps.app/AwAAAAAAAA/Super_Poi', 'Super Poi'],
    ['https://omaps.app/AwAAAAAAAA/Super%5FPoi', 'Super Poi'],
    ['https://omaps.app/AwAAAAAAAA/Super%5fPoi', 'Super Poi'],
    ['https://omaps.app/AwAAAAAAAA/Super%20Poi', 'Super_Poi'],
    ['https://omaps.app/AwAAAAAAAA/Name%', 'Name'],
    ['https://omaps.app/AwAAAAAAAA/Name%2', 'Name'],
    ['https://omaps.app/AwAAAAAAAA/Hello%%%%%%%%%World', 'Hello'],
    ['https://omaps.app/AwAAAAAAAA/Super%5', 'Super'],
    ['https://omaps.app/AwAAAAAAAA/z%c3%bcrich_bahnhofstrasse', 'zürich bahnhofstrasse'],
    ['https://omaps.app/AwAAAAAAAA/%e5%8c%97%e4%ba%ac_or_B%c4%9bij%c4%abng%3F', '北京 or Běijīng?'],
    ['https://omaps.app/AwAAAAAAAA/Caf%C3%A9_La_Habana', 'Café La Habana']
  ])('decodes the name of %s', (link, name) => {
    expect(read(link)?.name).toBe(name);
  });

  it.each([
    'https://omaps.app/AwAAAAAAAA',
    'https://omaps.app/AwAAAAAAAA/',
    'ge0://AwAAAAAAAA'
  ])('reads a link with no name: %s', (link) => {
    expect(read(link)).toEqual({ name: null, point: { lat: expect.closeTo(0, 5) as number, lon: expect.closeTo(0, 5) as number } });
  });

  it('reads the clear-coordinate form', () => {
    expect(read('https://omaps.app/19.435200,-99.141200/Palacio_de_Bellas_Artes?z=17'))
      .toEqual({ name: 'Palacio de Bellas Artes', point: { lat: 19.4352, lon: -99.1412 } });
    expect(read('https://omaps.app/19.4352,-99.1412')).toEqual({ name: null, point: { lat: 19.4352, lon: -99.1412 } });
  });

  it.each([
    'https://omaps.app/Byqqqqqqq',
    'https://omaps.app/Byqqqqqqq/Name',
    'https://omaps.app/AwAAAAAAAAs',
    'https://omaps.app/!wAAAAAAAA/Name',
    'https://omaps.app/B',
    'https://omaps.app/',
    'https://omapz.app/Byqqqqqqqq/Name',
    'https://omaps.app/19,-99/Name',
    'https://omaps.app/95.0,10.0',
    'https://www.openstreetmap.org/Byqqqqqqqq/Name'
  ])('refuses %s', (link) => {
    expect(read(link)).toBeNull();
  });
});

describe('readInput with an Organic Maps share', () => {
  it('reads the point and the name from the link, not the text beside it', () => {
    const reading = readInput('Palacio de Bellas Artes\nhttps://omaps.app/0h8uddVwbr/Palacio_de_Bellas_Artes');

    expect(reading.kind).toBe('place');
    expect(reading.kind === 'place' ? reading.hint.name : null).toBe('Palacio de Bellas Artes');
    expect(reading.kind === 'place' ? reading.hint.addressText : 'not a place').toBeNull();
  });

  it('takes the name from the text beside a link that carries none', () => {
    const reading = readInput('Zócalo https://omaps.app/0h8uddVwbr');

    expect(reading.kind === 'place' ? reading.hint.name : null).toBe('Zócalo');
  });

  it('reads the app\'s own om:// link', () => {
    const reading = readInput('om://0h8uddVwbr/Palacio_de_Bellas_Artes');

    expect(reading.kind === 'place' ? reading.hint.point?.lat : null).toBeCloseTo(19.4352, 5);
  });

  it('falls back to a search for a broken code, naming the link', () => {
    expect(readInput('Bellas Artes https://omaps.app/0h8uddVw'))
      .toEqual({ kind: 'search', query: 'Bellas Artes', unreadableLink: 'https://omaps.app/0h8uddVw' });
  });
});
