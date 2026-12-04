/**
 * @file
 *
 * The service worker, served as `/sw.js`. It takes an Android share (a POST to `/share`) on the device, keeps it
 * in a cache for the page, and sends the page to the start screen to read it. It also keeps the page shell for
 * offline use, so saved places open with no connection (`offline.ts`).
 */

import {
  getCacheStrategy,
  isStaleAsset,
  PAGE_KEY,
  readShellFiles,
  SHELL_CACHE
} from './offline.ts';
import {
  SHARE_CACHE,
  SHARE_KEY,
  SHARE_PATH
} from './share.ts';

interface ClientsLike {
  readonly claim: () => Promise<void>;
}

interface ExtendableEventLike extends Event {
  readonly waitUntil: (promise: Promise<unknown>) => void;
}

/**
 * The parts of a service worker's fetch event this file uses. The DOM library has no service-worker types.
 */
interface FetchEventLike extends ExtendableEventLike {
  readonly request: Request;
  readonly respondWith: (response: Promise<Response> | Response) => void;
}

interface ServiceWorkerScopeLike {
  readonly addEventListener:
    & ((type: 'activate' | 'install', listener: (extendableEvent: ExtendableEventLike) => void) => void)
    & ((type: 'fetch', listener: (fetchEvent: FetchEventLike) => void) => void);
  readonly clients: ClientsLike;
  readonly location: Location;
  readonly skipWaiting: () => Promise<void>;
}

const HTTP_SEE_OTHER = 303;
const scope = getScope();

scope.addEventListener('install', (installEvent) => {
  installEvent.waitUntil(install());
});

scope.addEventListener('activate', (activateEvent) => {
  activateEvent.waitUntil(activate());
});

scope.addEventListener('fetch', (fetchEvent) => {
  const { request } = fetchEvent;
  const url = new URL(request.url);

  if (request.method === 'POST' && url.pathname === SHARE_PATH) {
    fetchEvent.respondWith(keepShare(request));
    return;
  }

  const strategy = getCacheStrategy(url, request.method, scope.location.origin);

  if (strategy === 'cache-first') {
    fetchEvent.respondWith(cacheFirst(request));
  } else if (strategy === 'network-first') {
    fetchEvent.respondWith(networkFirst(request));
  }
});

async function activate(): Promise<void> {
  // Drops the built assets of earlier versions, which the current page no longer names.
  const cache = await caches.open(SHELL_CACHE);
  const page = await cache.match(PAGE_KEY);

  if (page) {
    const shellFiles = readShellFiles(await page.text(), scope.location.href);

    const cached = await cache.keys();

    for (const request of cached) {
      if (isStaleAsset(new URL(request.url).pathname, shellFiles)) {
        await cache.delete(request);
      }
    }
  }

  await scope.clients.claim();
}

async function cacheFirst(request: Request): Promise<Response> {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);

  if (cached) {
    return cached;
  }

  const response = await fetch(request);

  if (response.ok) {
    await cache.put(request, response.clone());
  }

  return response;
}

function getCacheKey(request: Request): Request | string {
  // The page is one document, so `/?share=1` and `/` are the same file.
  return request.mode === 'navigate' ? PAGE_KEY : request;
}

function getScope(): ServiceWorkerScopeLike {
  const candidate: unknown = globalThis;

  if (!isServiceWorkerScope(candidate)) {
    throw new TypeError('sw.js must run as a service worker.');
  }

  return candidate;
}

async function install(): Promise<void> {
  try {
    const cache = await caches.open(SHELL_CACHE);
    const page = await fetch(PAGE_KEY, { cache: 'no-cache' });

    if (page.ok) {
      const html = await page.clone().text();
      await cache.put(PAGE_KEY, page);
      await cache.addAll([...readShellFiles(html, scope.location.href)]);
    }
  } catch (error) {
    // Offline use waits for the next install; shares still work.
    console.error(error);
  }

  await scope.skipWaiting();
}

function isServiceWorkerScope(value: unknown): value is ServiceWorkerScopeLike {
  return typeof value === 'object' && value !== null && 'skipWaiting' in value && 'clients' in value;
}

async function keepShare(request: Request): Promise<Response> {
  const form = await request.formData();
  const fields = {
    text: readField(form, 'text'),
    title: readField(form, 'title'),
    url: readField(form, 'url')
  };
  const cache = await caches.open(SHARE_CACHE);
  await cache.put(SHARE_KEY, Response.json(fields));
  return Response.redirect(new URL('/?share=1', request.url).href, HTTP_SEE_OTHER);
}

async function networkFirst(request: Request): Promise<Response> {
  const cache = await caches.open(SHELL_CACHE);
  const key = getCacheKey(request);

  try {
    const response = await fetch(request);

    if (response.ok && response.type === 'basic') {
      await cache.put(key, response.clone());
    }

    return response;
  } catch (error) {
    const cached = await cache.match(key);

    if (cached) {
      return cached;
    }

    throw error;
  }
}

function readField(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}
