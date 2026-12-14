/**
 * @file
 *
 * The link the iPhone Shortcut opens (`docs/design.md` section 10): the shared text travels after `#text=`, which a
 * browser never sends to a server, so the place stays on the device as an Android share does. The page then reads
 * the text as if it had been pasted.
 */

/**
 * The longest shared text the page accepts, in characters after decoding. A maps share is a name, an address and
 * a link, far below this.
 */
export const MAX_SHARED_TEXT_LENGTH = 2000;

/**
 * A text read from a shared-text link.
 */
export interface SharedText {
  readonly text: string;
}

const HASH_PREFIX = '#text=';

/**
 * Builds the link that opens the page with a shared text, as the Shortcut does.
 *
 * @param text - The shared text.
 * @param origin - The site's origin, such as `https://place.mnaoumov.dev`.
 * @returns The link.
 */
export function makeSharedTextLink(text: string, origin: string): string {
  return `${origin}/${HASH_PREFIX}${encodeURIComponent(text)}`;
}

/**
 * Reads a shared text from a link's `#` part.
 *
 * @param hash - `location.hash`.
 * @returns The text in `{ text }`, `null` when the hash holds no shared text, or `'unreadable'` when it holds one that cannot be
 *   read or is too long.
 */
export function readSharedText(hash: string): 'unreadable' | null | SharedText {
  if (!hash.startsWith(HASH_PREFIX)) {
    return null;
  }

  let text: string;

  try {
    // The Shortcut's URL encoding may write a space as `+`; a `+` the text holds is encoded as `%2B`.
    text = decodeURIComponent(hash.slice(HASH_PREFIX.length).replaceAll('+', ' '));
  } catch {
    return 'unreadable';
  }

  return text.length > MAX_SHARED_TEXT_LENGTH ? 'unreadable' : { text };
}
