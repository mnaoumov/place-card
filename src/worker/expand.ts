/**
 * @file
 *
 * Follows a maps short link to the full link it stands for.
 *
 * A web page cannot read where a short link redirects to, so the Worker does it. It opens only short links on a
 * fixed list of hosts, at most {@link MAX_REDIRECTS} of them, so it cannot be used to reach other sites.
 *
 * The full maps link a short link leads to is returned WITHOUT being opened: it already holds what the page needs
 * (the place's name and, for Google, its coordinates), and Google answers a Worker that opens it with its
 * `/sorry` bot check. For the same reason a redirect to Google's consent or bot-check page is never opened; the
 * page it was sent to is read from its `continue` parameter.
 */

/**
 * The most redirects followed for one link.
 */
export const MAX_REDIRECTS = 5;

const CONTINUE_PARAMETER = 'continue';
const HTTP_REDIRECT_MIN = 300;
const HTTP_REDIRECT_MAX = 399;

const GOOGLE_HOSTS: ReadonlySet<string> = new Set([
  'google.com',
  'google.com.mx',
  'www.google.com',
  'www.google.com.mx'
]);

const MAPS_PATH_PATTERN = /^\/maps(?:\/|$)/v;
const SORRY_PATH_PATTERN = /^\/sorry(?:\/|$)/v;

/**
 * Why following stopped.
 */
export enum ExpandStop {
  /**
   * Google sent the request to its consent or bot-check page; {@link ExpandResult.url} is the page it was sent to.
   */
  CheckPage = 'check-page',
  /**
   * A full maps link was reached. It is returned without being opened.
   */
  Expanded = 'expanded',
  /**
   * A short link answered without a redirect, for example because it no longer exists.
   */
  NoRedirect = 'no-redirect',
  /**
   * The redirect leads to a host that is not a maps host, so it was returned without being opened.
   */
  OtherHost = 'other-host',
  /**
   * {@link MAX_REDIRECTS} short links were opened and the last one still leads to another short link.
   */
  TooManyRedirects = 'too-many-redirects'
}

/**
 * Parameters for {@link expandLink}.
 */
export interface ExpandLinkParams {
  /**
   * Opens one link without following its redirect.
   */
  readonly fetchLink: FetchLink;
  /**
   * The short link to expand.
   */
  readonly link: string;
}

/**
 * The outcome of {@link expandLink}.
 */
export interface ExpandResult {
  /**
   * Every link after the first, in the order they were reached.
   */
  readonly redirects: readonly string[];
  /**
   * The HTTP status of the last link opened.
   */
  readonly status: number;
  /**
   * Why following stopped.
   */
  readonly stop: ExpandStop;
  /**
   * The furthest link reached.
   */
  readonly url: string;
}

/**
 * Opens one link without following its redirect.
 */
export type FetchLink = (url: URL) => Promise<Response>;

interface GetStopParams {
  readonly isCheckPage: boolean;
  readonly next: URL;
  readonly opened: number;
}

/**
 * Thrown when the link given to {@link expandLink} cannot be expanded at all.
 */
export class ExpandInputError extends Error {
  /**
   * The error's name, shown in stack traces.
   */
  public override readonly name = 'ExpandInputError';
}

/**
 * Follows a maps short link to the full link it stands for.
 *
 * @param params - The link and the way to open it.
 * @returns Where the link leads.
 * @throws {@link ExpandInputError} When the link is not an `https` short link on the host list.
 */
export async function expandLink(params: ExpandLinkParams): Promise<ExpandResult> {
  const first = parseLink(params.link);

  if (!first || !isShortLink(first)) {
    throw new ExpandInputError('Only https maps short links are expanded.');
  }

  const redirects: string[] = [];
  let current = first;

  for (let opened = 1;; opened++) {
    const response = await params.fetchLink(current);
    const location = getRedirectLocation(response, current);
    await response.body?.cancel();

    if (!location) {
      return { redirects, status: response.status, stop: ExpandStop.NoRedirect, url: current.href };
    }

    const targetBehindCheckPage = getCheckPageTarget(location);
    const next = targetBehindCheckPage ?? location;
    redirects.push(next.href);
    const stop = getStop({ isCheckPage: targetBehindCheckPage !== null, next, opened });

    if (stop) {
      return { redirects, status: response.status, stop, url: next.href };
    }

    current = next;
  }
}

/**
 * Tells whether a link is a full maps link, which holds the place itself.
 *
 * @param url - The link.
 * @returns `true` for an `https` Google Maps or Apple Maps link that is not a short link.
 */
export function isFullMapsLink(url: URL): boolean {
  if (!isPlainHttps(url)) {
    return false;
  }

  const host = url.hostname.toLowerCase();
  return host === 'maps.google.com' || host === 'maps.google.com.mx' || host === 'maps.apple.com'
    || (GOOGLE_HOSTS.has(host) && MAPS_PATH_PATTERN.test(url.pathname));
}

/**
 * Tells whether a link is a maps short link, the only kind the Worker opens.
 *
 * @param url - The link.
 * @returns `true` for an `https` link on `maps.app.goo.gl`, `goo.gl/maps` or `maps.apple`.
 */
export function isShortLink(url: URL): boolean {
  if (!isPlainHttps(url)) {
    return false;
  }

  const host = url.hostname.toLowerCase();
  return host === 'maps.app.goo.gl' || host === 'maps.apple' || (host === 'goo.gl' && MAPS_PATH_PATTERN.test(url.pathname));
}

function getCheckPageTarget(location: URL): null | URL {
  const host = location.hostname.toLowerCase();
  const isCheckPage = host === 'consent.google.com' || (GOOGLE_HOSTS.has(host) && SORRY_PATH_PATTERN.test(location.pathname));

  if (!isCheckPage) {
    return null;
  }

  const target = parseLink(location.searchParams.get(CONTINUE_PARAMETER) ?? '');
  return target && (isFullMapsLink(target) || isShortLink(target)) ? target : null;
}

function getRedirectLocation(response: Response, base: URL): null | URL {
  if (response.status < HTTP_REDIRECT_MIN || response.status > HTTP_REDIRECT_MAX) {
    return null;
  }

  const location = response.headers.get('location');
  return location ? parseLink(location, base) : null;
}

function getStop(params: GetStopParams): ExpandStop | null {
  const { isCheckPage, next, opened } = params;

  if (isFullMapsLink(next)) {
    return isCheckPage ? ExpandStop.CheckPage : ExpandStop.Expanded;
  }

  if (!isShortLink(next)) {
    return ExpandStop.OtherHost;
  }

  return opened >= MAX_REDIRECTS ? ExpandStop.TooManyRedirects : null;
}

function isPlainHttps(url: URL): boolean {
  return url.protocol === 'https:' && !url.username && !url.password && !url.port;
}

function parseLink(text: string, base?: URL): null | URL {
  return URL.parse(text.trim(), base);
}
