import {
  describe,
  expect,
  it
} from 'vitest';

import type {
  LookupPlace,
  LookupRequest
} from '../shared/place.ts';
import type {
  Api,
  LookupOutcome
} from './resolve.ts';

import { readInput } from './read-input.ts';
import {
  resolve,
  resolvePoint
} from './resolve.ts';

const ZOCALO = { lat: 19.4326, lon: -99.1332 };

const FOUND: LookupPlace = {
  address: {
    city: 'Ciudad de México',
    country: 'México',
    countryCode: 'MX',
    houseNumber: null,
    neighbourhood: 'Centro',
    postalCode: '06000',
    state: 'Ciudad de México',
    street: 'Plaza de la Constitución'
  },
  formatted: 'Plaza de la Constitución, Centro, 06000 Ciudad de México, México',
  name: 'Zócalo',
  point: { lat: 19.4327, lon: -99.1333 }
};

interface FakeApi extends Api {
  readonly requests: LookupRequest[];
}

function fakeApi(outcome: LookupOutcome, expanded: null | string = null): FakeApi {
  const requests: LookupRequest[] = [];
  return {
    expand: () => Promise.resolve(expanded),
    lookUp: (request): Promise<LookupOutcome> => {
      requests.push(request);
      return Promise.resolve(outcome);
    },
    requests
  };
}

describe('resolve', () => {
  it('names a point and keeps the point it was given', async () => {
    const api = fakeApi({ kind: 'found', places: [FOUND] });

    const resolution = await resolve(readInput('19.4326, -99.1332'), api);

    expect(api.requests).toEqual([{ point: ZOCALO }]);
    expect(resolution).toEqual({
      kind: 'card',
      place: { address: FOUND.address, name: 'Zócalo', point: ZOCALO, problem: null, sharedAddress: null }
    });
  });

  it('searches for an address that came with no point, keeping the shared text', async () => {
    const api = fakeApi({ kind: 'found', places: [FOUND] });

    const resolution = await resolve(readInput('https://www.google.com/maps/place/Plaza+de+la+Constituci%C3%B3n,+Centro/'), api);

    expect(api.requests).toEqual([{ query: 'Plaza de la Constitución, Centro' }]);
    expect(resolution).toEqual({
      kind: 'card',
      place: { address: FOUND.address, name: 'Zócalo', point: FOUND.point, problem: null, sharedAddress: 'Plaza de la Constitución, Centro' }
    });
  });

  it('opens a short link through the helper', async () => {
    const api = fakeApi({ kind: 'found', places: [FOUND] }, 'https://www.google.com/maps/place/Z%C3%B3calo/@1,1,17z/data=!3d19.4326!4d-99.1332');

    const resolution = await resolve(readInput('https://maps.app.goo.gl/x'), api);

    expect(resolution).toMatchObject({ kind: 'card', place: { name: 'Zócalo', point: ZOCALO } });
  });

  it('searches the text shared beside a short link that would not open', async () => {
    const api = fakeApi({ kind: 'found', places: [FOUND] });

    const resolution = await resolve(readInput('Zócalo https://maps.app.goo.gl/x'), api);

    expect(api.requests).toEqual([{ query: 'Zócalo' }]);
    expect(resolution).toMatchObject({ kind: 'card', place: { problem: 'The link could not be opened, so the text shared with it was searched for.' } });
  });

  it('says so when a lone short link would not open', async () => {
    expect(await resolve(readInput('https://maps.app.goo.gl/x'), fakeApi({ kind: 'found', places: [] })))
      .toMatchObject({ kind: 'nothing' });
  });

  it('offers a choice when a search finds several places', async () => {
    const resolution = await resolve(readInput('Centro'), fakeApi({ kind: 'found', places: [FOUND, FOUND] }));

    expect(resolution).toEqual({ kind: 'choices', places: [FOUND, FOUND], query: 'Centro' });
  });

  it('says nothing was found', async () => {
    expect(await resolve(readInput('qwerty'), fakeApi({ kind: 'found', places: [] })))
      .toEqual({ kind: 'nothing', message: 'Nothing was found. Try other words.', query: 'qwerty' });
  });

  it('still opens a card with what the link said when lookups fail', async () => {
    const resolution = await resolve(
      readInput('https://www.google.com/maps/place/Av.+Ju%C3%A1rez+1/'),
      fakeApi({ kind: 'failed', message: 'Address lookups are not set up yet.' })
    );

    expect(resolution).toEqual({
      kind: 'card',
      place: { address: null, name: null, point: null, problem: 'Address lookups are not set up yet.', sharedAddress: 'Av. Juárez 1' }
    });
  });

  it('opens an empty card for an address the search does not know', async () => {
    expect(await resolve(readInput('https://maps.apple.com/?address=Calle+1'), fakeApi({ kind: 'found', places: [] })))
      .toMatchObject({ kind: 'card', place: { address: null, sharedAddress: 'Calle 1' } });
  });

  it('asks for something when the text is empty', async () => {
    expect(await resolve(readInput(''), fakeApi({ kind: 'found', places: [] }))).toMatchObject({ kind: 'nothing', query: '' });
  });

  it('reports a failed search with the reason the link was searched', async () => {
    const resolution = await resolve(readInput('Casa https://example.com/x'), fakeApi({ kind: 'failed', message: 'Down.' }));

    expect(resolution).toEqual({ kind: 'nothing', message: 'That link could not be read, so its text was searched for. Down.', query: 'Casa' });
  });
});

describe('resolvePoint', () => {
  it('opens an empty card when no address is found at the point', async () => {
    expect(await resolvePoint(ZOCALO, null, fakeApi({ kind: 'found', places: [] })))
      .toEqual({ address: null, name: null, point: ZOCALO, problem: 'No address was found at this point. Type it in.', sharedAddress: null });
  });

  it('keeps the point when the lookup fails', async () => {
    expect(await resolvePoint(ZOCALO, 'Pin', fakeApi({ kind: 'failed', message: 'Down.' })))
      .toEqual({ address: null, name: 'Pin', point: ZOCALO, problem: 'Down.', sharedAddress: null });
  });
});
