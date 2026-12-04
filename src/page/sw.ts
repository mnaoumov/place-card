/**
 * @file
 *
 * The service worker, served as `/sw.js`. It takes an Android share (a POST to `/share`) on the device, keeps it
 * in a cache for the page, and sends the page to the start screen to read it. Every other request goes to the
 * network as usual.
 */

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
  readonly skipWaiting: () => Promise<void>;
}

const HTTP_SEE_OTHER = 303;
const scope = getScope();

scope.addEventListener('install', (installEvent) => {
  installEvent.waitUntil(scope.skipWaiting());
});

scope.addEventListener('activate', (activateEvent) => {
  activateEvent.waitUntil(scope.clients.claim());
});

scope.addEventListener('fetch', (fetchEvent) => {
  const url = new URL(fetchEvent.request.url);

  if (fetchEvent.request.method === 'POST' && url.pathname === SHARE_PATH) {
    fetchEvent.respondWith(keepShare(fetchEvent.request));
  }
});

function getScope(): ServiceWorkerScopeLike {
  const candidate: unknown = globalThis;

  if (!isServiceWorkerScope(candidate)) {
    throw new TypeError('sw.js must run as a service worker.');
  }

  return candidate;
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

function readField(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}
