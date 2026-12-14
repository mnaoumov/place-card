import {
  describe,
  expect,
  it
} from 'vitest';

import {
  makeSharedTextLink,
  MAX_SHARED_TEXT_LENGTH,
  readSharedText
} from './shared-text.ts';

const ORIGIN = 'https://place.mnaoumov.dev';
const GOOGLE_SHARE = 'Palacio de Bellas Artes\nhttps://maps.app.goo.gl/abc123?g_st=ic';

describe('readSharedText', () => {
  it('reads back the text a link carries', () => {
    const link = makeSharedTextLink(GOOGLE_SHARE, ORIGIN);
    expect(readSharedText(new URL(link).hash)).toEqual({ text: GOOGLE_SHARE });
  });

  it('keeps the text after #, which a browser never sends', () => {
    const url = new URL(makeSharedTextLink(GOOGLE_SHARE, ORIGIN));
    expect(url.pathname).toBe('/');
    expect(url.search).toBe('');
  });

  it('reads an Apple Maps link with its own query and ampersands', () => {
    const share = 'https://maps.apple.com/?address=Av.%20Ju%C3%A1rez&ll=19.4352,-99.1412&q=Bellas%20Artes';
    expect(readSharedText(new URL(makeSharedTextLink(share, ORIGIN)).hash)).toEqual({ text: share });
  });

  it('reads a + as a space, and an encoded plus as a plus', () => {
    expect(readSharedText('#text=Bellas+Artes%2B1')).toEqual({ text: 'Bellas Artes+1' });
  });

  it('returns null for a hash that holds no shared text', () => {
    expect(readSharedText('')).toBeNull();
    expect(readSharedText('#card=abc')).toBeNull();
  });

  it('returns unreadable for a broken encoding', () => {
    expect(readSharedText('#text=%E0%A4%A')).toBe('unreadable');
  });

  it('returns unreadable for a text that is too long', () => {
    expect(readSharedText(`#text=${'a'.repeat(MAX_SHARED_TEXT_LENGTH + 1)}`)).toBe('unreadable');
    expect(readSharedText(`#text=${'a'.repeat(MAX_SHARED_TEXT_LENGTH)}`)).toEqual({ text: 'a'.repeat(MAX_SHARED_TEXT_LENGTH) });
  });
});
