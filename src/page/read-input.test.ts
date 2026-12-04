import {
  describe,
  expect,
  it
} from 'vitest';

import {
  readCoordinates,
  readInput,
  readMapsLink
} from './read-input.ts';

const ZOCALO = { lat: 19.4326, lon: -99.1332 };

function readLink(link: string): ReturnType<typeof readMapsLink> {
  return readMapsLink(new URL(link));
}

describe('readCoordinates', () => {
  it.each([
    ['19.4326, -99.1332', ZOCALO],
    ['19.4326 -99.1332', ZOCALO],
    ['+19.4326;-99.1332', ZOCALO]
  ])('reads decimal degrees %s', (text, point) => {
    expect(readCoordinates(text)).toEqual(point);
  });

  it('reads the degrees, minutes and seconds of a dropped pin', () => {
    const point = readCoordinates('19°25\'57.4"N 99°07\'59.5"W');

    expect(point?.lat).toBeCloseTo(19.43261, 4);
    expect(point?.lon).toBeCloseTo(-99.13319, 4);
  });

  it.each([
    'Zócalo',
    '91, 10',
    '10°N',
    '19°N 200°W'
  ])('refuses %s', (text) => {
    expect(readCoordinates(text)).toBeNull();
  });
});

describe('readMapsLink', () => {
  it('reads a Google place link: its name and the place point, not the map centre', () => {
    expect(readLink('https://www.google.com/maps/place/Palacio+de+Bellas+Artes/@19.43,-99.14,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d19.4352!4d-99.1412'))
      .toEqual({ addressText: null, name: 'Palacio de Bellas Artes', point: { lat: 19.4352, lon: -99.1412 } });
  });

  it('reads a Google dropped pin, whose name is its coordinates', () => {
    const hint = readLink('https://www.google.com/maps/place/19%C2%B025\'57.4%22N+99%C2%B007\'59.5%22W/@19.4326,-99.1332,17z');

    expect(hint?.name).toBeNull();
    expect(hint?.point).toEqual(ZOCALO);
  });

  it('reads a Google place link that holds an address and no point', () => {
    expect(readLink('https://www.google.com/maps/place/Av.+Ju%C3%A1rez+1,+Centro,+06050+Ciudad+de+M%C3%A9xico,+CDMX/'))
      .toEqual({ addressText: 'Av. Juárez 1, Centro, 06050 Ciudad de México, CDMX', name: null, point: null });
  });

  it('reads a Google search link and a q parameter', () => {
    expect(readLink('https://www.google.com/maps/search/Z%C3%B3calo')).toEqual({ addressText: 'Zócalo', name: null, point: null });
    expect(readLink('https://maps.google.com/?q=19.4326,-99.1332')).toEqual({ addressText: null, name: null, point: ZOCALO });
    expect(readLink('https://www.google.com/maps/dir/?api=1&destination=Z%C3%B3calo')?.addressText).toBe('Zócalo');
  });

  it('reads a Google map view by its centre', () => {
    expect(readLink('https://www.google.com/maps/@19.4326,-99.1332,15z')?.point).toEqual(ZOCALO);
  });

  it('gives nothing for a Google link with no place', () => {
    expect(readLink('https://www.google.com/maps')).toBeNull();
  });

  it('reads Apple Maps links', () => {
    expect(readLink('https://maps.apple.com/place?coordinate=19.4326,-99.1332&name=Z%C3%B3calo&address=Plaza+de+la+Constituci%C3%B3n'))
      .toEqual({ addressText: 'Plaza de la Constitución', name: 'Zócalo', point: ZOCALO });
    expect(readLink('https://maps.apple.com/?ll=19.4326,-99.1332&q=Z%C3%B3calo')).toEqual({ addressText: null, name: 'Zócalo', point: ZOCALO });
    expect(readLink('https://maps.apple.com/?q=Z%C3%B3calo')).toEqual({ addressText: 'Zócalo', name: null, point: null });
    expect(readLink('https://maps.apple.com/')).toBeNull();
  });

  it('reads Waze links', () => {
    expect(readLink('https://waze.com/ul?ll=19.4326%2C-99.1332&navigate=yes')?.point).toEqual(ZOCALO);
    expect(readLink('https://www.waze.com/live-map/directions?to=ll.19.4326%2C-99.1332')?.point).toEqual(ZOCALO);
    expect(readLink('https://waze.com/ul?q=Z%C3%B3calo')?.addressText).toBe('Zócalo');
  });

  it('reads OpenStreetMap links', () => {
    expect(readLink('https://www.openstreetmap.org/?mlat=19.4326&mlon=-99.1332#map=17/19.43/-99.13')?.point).toEqual(ZOCALO);
    expect(readLink('https://www.openstreetmap.org/#map=17/19.4326/-99.1332')?.point).toEqual(ZOCALO);
    expect(readLink('https://www.openstreetmap.org/about')).toBeNull();
  });

  it('reads geo: links', () => {
    expect(readLink('geo:19.4326,-99.1332')).toEqual({ addressText: null, name: null, point: ZOCALO });
    expect(readLink('geo:0,0?q=19.4326,-99.1332(Z%C3%B3calo)')).toEqual({ addressText: null, name: 'Zócalo', point: ZOCALO });
    expect(readLink('geo:0,0?q=Z%C3%B3calo')).toEqual({ addressText: 'Zócalo', name: null, point: null });
    expect(readLink('geo:19.4326,-99.1332?q=Plaza(Z%C3%B3calo)')).toEqual({ addressText: 'Plaza', name: 'Zócalo', point: ZOCALO });
    expect(readLink('geo:0,0')).toBeNull();
  });

  it('gives nothing for another site', () => {
    expect(readLink('https://example.com/?q=19.4,-99.1')).toBeNull();
  });
});

describe('readInput', () => {
  it('reads nothing from blank text', () => {
    expect(readInput('  \n ')).toEqual({ kind: 'empty' });
  });

  it('sends a short link to the helper, keeping the name shared beside it', () => {
    expect(readInput('Palacio de Bellas Artes\nhttps://maps.app.goo.gl/NCuaN1DxzUisjzPx6.'))
      .toEqual({ kind: 'short-link', link: 'https://maps.app.goo.gl/NCuaN1DxzUisjzPx6', textBeside: 'Palacio de Bellas Artes' });
    expect(readInput('https://goo.gl/maps/abc')).toEqual({ kind: 'short-link', link: 'https://goo.gl/maps/abc', textBeside: null });
  });

  it('reads a full link, naming the place from the text beside it', () => {
    expect(readInput('Zócalo https://www.openstreetmap.org/?mlat=19.4326&mlon=-99.1332'))
      .toEqual({ hint: { addressText: null, name: 'Zócalo', point: ZOCALO }, kind: 'place' });
  });

  it('reads coordinates', () => {
    expect(readInput('19.4326, -99.1332')).toEqual({ hint: { addressText: null, name: null, point: ZOCALO }, kind: 'place' });
  });

  it('searches for plain text', () => {
    expect(readInput('Palacio de Bellas Artes')).toEqual({ kind: 'search', query: 'Palacio de Bellas Artes', unreadableLink: null });
  });

  it('searches the text beside a link it cannot read, and says which link', () => {
    expect(readInput('Casa\nhttps://example.com/x')).toEqual({ kind: 'search', query: 'Casa', unreadableLink: 'https://example.com/x' });
    expect(readInput('https://example.com/x')).toEqual({ kind: 'search', query: 'https://example.com/x', unreadableLink: 'https://example.com/x' });
  });
});
