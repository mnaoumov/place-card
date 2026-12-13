/**
 * @file
 *
 * The link that opens the same card on another device (`docs/design.md` section 8 point 7): the card travels in
 * the part after `#`, which a browser never sends to a server. Whoever opens such a link may have been handed it by
 * anyone, so every field is checked as an import's is.
 */

import type { CardSnapshot } from './saved-places.ts';

import { readCardSnapshot } from './saved-places.ts';

interface CardLinkContent {
  readonly card?: unknown;
  readonly version?: unknown;
}

/**
 * The link format's version.
 */
export const CARD_LINK_VERSION = 1;

/**
 * The longest `#` part a card link may have. A QR code holds at most about 2,900 bytes.
 */
export const MAX_CARD_LINK_HASH_LENGTH = 2800;

const HASH_PREFIX = '#card=';
const BASE64_CHUNK = 0x80_00;

/**
 * Builds the link that opens a card.
 *
 * @param card - The card.
 * @param origin - The site's origin, such as `https://place.mnaoumov.dev`.
 * @returns The link.
 */
export function makeCardLink(card: CardSnapshot, origin: string): string {
  const { countryCode, includeTypedLines, name, notes, plainLatin, point, values } = card;
  const json = JSON.stringify({ card: { countryCode, includeTypedLines, name, notes, plainLatin, point, values }, version: CARD_LINK_VERSION });
  return `${origin}/${HASH_PREFIX}${toBase64Url(new TextEncoder().encode(json))}`;
}

/**
 * Reads a card from a link's `#` part.
 *
 * @param hash - `location.hash`.
 * @returns The card, `null` when the hash holds no card link, or `'unreadable'` when it holds one that cannot be
 *   read.
 */
export function readCardLink(hash: string): 'unreadable' | CardSnapshot | null {
  if (!hash.startsWith(HASH_PREFIX)) {
    return null;
  }

  if (hash.length > MAX_CARD_LINK_HASH_LENGTH) {
    return 'unreadable';
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fromBase64Url(hash.slice(HASH_PREFIX.length))));
  } catch {
    return 'unreadable';
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return 'unreadable';
  }

  const content = parsed as CardLinkContent;
  return content.version === CARD_LINK_VERSION ? readCardSnapshot(content.card) ?? 'unreadable' : 'unreadable';
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, (character) => character.codePointAt(0) ?? 0);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';

  for (let start = 0; start < bytes.length; start += BASE64_CHUNK) {
    binary += String.fromCodePoint(...bytes.subarray(start, start + BASE64_CHUNK));
  }

  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/[=]+$/v, '');
}
