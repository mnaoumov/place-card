/**
 * @file
 *
 * What the service worker keeps for offline use, so saved places open with no connection (`docs/design.md`
 * section 9 point 5). The page shell is cached; lookups, the short-link helper and shares never are.
 */

/**
 * How a request is answered.
 *
 * - `cache-first`: a built asset, whose name changes with its content, so a cached copy is never stale.
 * - `network-first`: the page and its other files, so an update shows at once while online.
 * - `null`: left to the network, never cached.
 */
export type CacheStrategy = 'cache-first' | 'network-first' | null;

/**
 * The cache the page shell is kept in.
 */
export const SHELL_CACHE = 'place-card-shell';

/**
 * The key the page itself is kept under, whatever its query.
 */
export const PAGE_KEY = '/';

const ASSETS_PREFIX = '/assets/';
const NEVER_CACHED = new Set(['/share', '/sw.js']);
const REFERENCE_PATTERN = /\b(?:href|src)="(?<reference>[^"]+)"/gv;

/**
 * Decides how a request is answered.
 *
 * @param url - The request's address.
 * @param method - The request's method.
 * @param origin - The page's origin.
 * @returns The strategy, or `null` to leave it to the network.
 */
export function getCacheStrategy(url: URL, method: string, origin: string): CacheStrategy {
  if (method !== 'GET' || url.origin !== origin || url.pathname.startsWith('/api/') || NEVER_CACHED.has(url.pathname)) {
    return null;
  }

  return url.pathname.startsWith(ASSETS_PREFIX) ? 'cache-first' : 'network-first';
}

/**
 * Tells whether a cached file is a built asset the current page no longer names, so it can be dropped.
 *
 * @param path - The cached file's path.
 * @param shellFiles - The files the current page names.
 * @returns `true` for an old built asset.
 */
export function isStaleAsset(path: string, shellFiles: readonly string[]): boolean {
  return path.startsWith(ASSETS_PREFIX) && !shellFiles.includes(path);
}

/**
 * Lists the page's own files its HTML names: scripts, styles, the manifest and icons.
 *
 * @param html - The page's HTML.
 * @param pageUrl - The page's address, to resolve relative references.
 * @returns The paths, each once, without other sites' links.
 */
export function readShellFiles(html: string, pageUrl: string): readonly string[] {
  const { origin } = new URL(pageUrl);
  const paths = new Set<string>();

  for (const match of html.matchAll(REFERENCE_PATTERN)) {
    const url = URL.parse(match.groups?.['reference'] ?? '', pageUrl);

    if (url && getCacheStrategy(url, 'GET', origin) !== null && url.pathname !== PAGE_KEY) {
      paths.add(url.pathname);
    }
  }

  return [...paths];
}
