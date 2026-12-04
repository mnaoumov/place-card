import {
  describe,
  expect,
  it
} from 'vitest';

import { MAX_QUERY_LENGTH } from '../shared/place.ts';
import { readLookupRequest } from './lookup.ts';

describe('readLookupRequest', () => {
  it('reads a search', () => {
    expect(readLookupRequest('{"query":"  Zócalo "}')).toEqual({ query: 'Zócalo' });
  });

  it('reads a point', () => {
    expect(readLookupRequest('{"point":{"lat":19.43,"lon":-99.13}}')).toEqual({ point: { lat: 19.43, lon: -99.13 } });
  });

  it.each([
    'not json',
    'null',
    '5',
    '{}',
    '{"query":"   "}',
    `{"query":"${'x'.repeat(MAX_QUERY_LENGTH + 1)}"}`,
    '{"point":null}',
    '{"point":{"lat":"19","lon":-99}}',
    '{"point":{"lat":91,"lon":0}}',
    '{"point":{"lat":0,"lon":181}}'
  ])('refuses %s', (body) => {
    expect(readLookupRequest(body)).toBeNull();
  });
});
