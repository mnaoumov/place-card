import {
  describe,
  expect,
  it
} from 'vitest';

import {
  createGeoapifyGeocoder,
  LookupServiceError,
  toPlace
} from './geoapify.ts';

const BELLAS_ARTES = {
  city: 'Ciudad de México',
  country: 'México',
  // eslint-disable-next-line camelcase -- Geoapify's own field name.
  country_code: 'mx',
  district: 'Cuauhtémoc',
  formatted: 'Palacio de Bellas Artes, Avenida Juárez 1, Centro, 06050 Ciudad de México, México',
  housenumber: '1',
  lat: 19.4352,
  lon: -99.1412,
  name: 'Palacio de Bellas Artes',
  postcode: '06050',
  state: 'Ciudad de México',
  street: 'Avenida Juárez',
  suburb: 'Centro'
};

function answer(results: unknown[], status = 200): Response {
  return Response.json({ results }, { status });
}

describe('toPlace', () => {
  it('reads the parts the card shows', () => {
    expect(toPlace(BELLAS_ARTES)).toEqual({
      address: {
        city: 'Ciudad de México',
        country: 'México',
        countryCode: 'MX',
        houseNumber: '1',
        neighbourhood: 'Centro',
        postalCode: '06050',
        state: 'Ciudad de México',
        street: 'Avenida Juárez'
      },
      formatted: BELLAS_ARTES.formatted,
      name: 'Palacio de Bellas Artes',
      point: { lat: 19.4352, lon: -99.1412 }
    });
  });

  it('leaves a missing part empty and never takes the borough for the colonia', () => {
    const place = toPlace({ district: 'Cuauhtémoc', housenumber: ' ', lat: 19, lon: -99, street: 'Calle' });

    expect(place?.address.neighbourhood).toBeNull();
    expect(place?.address.houseNumber).toBeNull();
    expect(place?.address.countryCode).toBeNull();
    expect(place?.formatted).toBe('');
  });

  it('prefers the neighbourhood to the wider suburb', () => {
    // Geoapify's answer for Avenida Álvaro Obregón 130 on 2026-12-05.
    const place = toPlace({ lat: 19.4179, lon: -99.1606, neighbourhood: 'Roma Norte', suburb: 'Roma' });

    expect(place?.address.neighbourhood).toBe('Roma Norte');
  });

  it('takes the suburb when no neighbourhood is given', () => {
    expect(toPlace({ lat: 19.4326, lon: -99.1332, suburb: 'Centro' })?.address.neighbourhood).toBe('Centro');
  });

  it('falls back to the town and the quarter', () => {
    const place = toPlace({ lat: 20, lon: -100, quarter: 'Barrio', town: 'Pueblo' });

    expect(place?.address.city).toBe('Pueblo');
    expect(place?.address.neighbourhood).toBe('Barrio');
  });

  it('drops a name that only repeats the street', () => {
    expect(toPlace({ lat: 20, lon: -100, name: 'Calle', street: 'Calle' })?.name).toBeNull();
  });

  it('skips a result without a usable point', () => {
    expect(toPlace({ name: 'x' })).toBeNull();
    expect(toPlace({ lat: 91, lon: 0 })).toBeNull();
  });
});

describe('createGeoapifyGeocoder', () => {
  it('searches with the key, a limit and a bias to Mexico', async () => {
    const urls: URL[] = [];
    const geocoder = createGeoapifyGeocoder({
      apiKey: 'k',
      fetchUrl: (url) => {
        urls.push(url);
        return Promise.resolve(answer([BELLAS_ARTES, { name: 'no point' }]));
      }
    });

    const places = await geocoder.search('Bellas Artes');

    expect(places.map((place) => place.name)).toEqual(['Palacio de Bellas Artes']);
    expect(`${urls[0]?.origin ?? ''}${urls[0]?.pathname ?? ''}`).toBe('https://api.geoapify.com/v1/geocode/search');
    expect(Object.fromEntries(urls[0]?.searchParams ?? [])).toEqual({
      apiKey: 'k',
      bias: 'countrycode:mx',
      format: 'json',
      limit: '5',
      text: 'Bellas Artes'
    });
  });

  it('looks up a point', async () => {
    const urls: URL[] = [];
    const geocoder = createGeoapifyGeocoder({
      apiKey: 'k',
      fetchUrl: (url) => {
        urls.push(url);
        return Promise.resolve(Response.json({}));
      }
    });

    expect(await geocoder.reverse({ lat: 19.5, lon: -99.25 })).toEqual([]);
    expect(urls[0]?.pathname).toBe('/v1/geocode/reverse');
    expect(urls[0]?.searchParams.get('lat')).toBe('19.5');
    expect(urls[0]?.searchParams.get('lon')).toBe('-99.25');
  });

  it('throws when Geoapify refuses', async () => {
    const geocoder = createGeoapifyGeocoder({ apiKey: 'k', fetchUrl: () => Promise.resolve(answer([], 401)) });

    await expect(geocoder.search('x')).rejects.toBeInstanceOf(LookupServiceError);
  });
});
