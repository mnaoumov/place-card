/**
 * @file
 *
 * Follows a maps short link to the full link it stands for.
 *
 * A web page cannot read where a short link redirects to, so the Worker does it. It follows links only on a
 * fixed list of maps hosts and at most {@link MAX_REDIRECTS} steps, so it cannot be used to reach other sites.
 * A redirect to Google's consent page is not followed: the page it was sent to is in its `continue` parameter.
 */

/**
 * The most redirects followed for one link.
 */
export const MAX_REDIRECTS = 5;

const CONSENT_HOST = 'consent.google.com';
const CONTINUE_PARAMETER = 'continue';
const HTTP_REDIRECT_MIN = 300;
const HTTP_REDIRECT_MAX = 399;

/**
 * Hosts whose every path may be followed.
 */
const OPEN_HOSTS: ReadonlySet<string> = new Set([
  'maps.app.goo.gl',
  'maps.apple',
  'maps.apple.com',
  'maps.google.com',
  'maps.google.com.mx'
]);

/**
 * Hosts that serve maps only under `/maps`, so only those paths are followed.
 */
const MAPS_PATH_HOSTS: ReadonlySet<string> = new Set([
  'goo.gl',
  'google.com',
  'google.com.mx',
  'www.google.com',
  'www.google.com.mx'
]);

const MAPS_PATH_PATTERN = /^\/maps(?:\/|$)/v;

/**
 * Why following stopped.
 */
export enum ExpandStop {
  /**
   * The redirect led to Google's consent page; {@link ExpandResult.url} is the page it was sent to.
   */
  Consent = 'consent',
  /**
   * The last link answered without a redirect.
   */
  Final = 'final',
  /**
   * The next link is not on the host list, so it was returned without being opened.
   */
  OtherHost = 'other-host',
  /**
   * {@link MAX_REDIRECTS} redirects were followed and the last one still redirects.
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
 * @throws {@link ExpandInputError} When the link is not an `https` link on the host list.
 */
export async function expandLink(params: ExpandLinkParams): Promise<ExpandResult> {
  const first = parseLink(params.link);

  if (!first || !isFollowable(first)) {
    throw new ExpandInputError('Only https links on a maps host are expanded.');
  }

  const redirects: string[] = [];
  let current = first;

  for (let step = 0;; step++) {
    const response = await params.fetchLink(current);
    const location = getRedirectLocation(response, current);
    await response.body?.cancel();

    if (!location) {
      return { redirects, status: response.status, stop: ExpandStop.Final, url: current.href };
    }

    const consentTarget = getConsentTarget(location);

    if (consentTarget) {
      redirects.push(consentTarget.href);
      return { redirects, status: response.status, stop: ExpandStop.Consent, url: consentTarget.href };
    }

    redirects.push(location.href);

    if (!isFollowable(location)) {
      return { redirects, status: response.status, stop: ExpandStop.OtherHost, url: location.href };
    }

    if (step + 1 >= MAX_REDIRECTS) {
      return { redirects, status: response.status, stop: ExpandStop.TooManyRedirects, url: location.href };
    }

    current = location;
  }
}

/**
 * Tells whether a link may be opened by the Worker.
 *
 * @param url - The link.
 * @returns `true` for an `https` link on the host list.
 */
export function isFollowable(url: URL): boolean {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    return false;
  }

  const host = url.hostname.toLowerCase();
  return OPEN_HOSTS.has(host) || (MAPS_PATH_HOSTS.has(host) && MAPS_PATH_PATTERN.test(url.pathname));
}

function getConsentTarget(location: URL): null | URL {
  if (location.hostname.toLowerCase() !== CONSENT_HOST) {
    return null;
  }

  const target = parseLink(location.searchParams.get(CONTINUE_PARAMETER) ?? '');
  return target && isFollowable(target) ? target : null;
}

function getRedirectLocation(response: Response, base: URL): null | URL {
  if (response.status < HTTP_REDIRECT_MIN || response.status > HTTP_REDIRECT_MAX) {
    return null;
  }

  const location = response.headers.get('location');
  return location ? parseLink(location, base) : null;
}

function parseLink(text: string, base?: URL): null | URL {
  return URL.parse(text.trim(), base);
}
