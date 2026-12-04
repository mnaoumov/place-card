/**
 * @file
 *
 * Where the service worker leaves an Android share for the page. The share never leaves the device
 * (`docs/design.md` section 7 point 6).
 */

/**
 * The cache the share is kept in until the page reads it.
 */
export const SHARE_CACHE = 'place-card-share';

/**
 * The key the share is kept under.
 */
export const SHARE_KEY = '/shared-place';

/**
 * The path the web manifest's share target posts to.
 */
export const SHARE_PATH = '/share';
