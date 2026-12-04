/**
 * @file
 *
 * The page: the start screen (paste, search, current location, an Android share), then the address card.
 */

import type { GeoPoint } from '../shared/place.ts';
import type { OpenedMap } from './map.ts';
import type {
  CardPlace,
  ChoicesResolution,
  Resolution
} from './resolve.ts';

import { siteApi } from './api.ts';
import { renderCard } from './card.ts';
import {
  announce,
  setAnnouncer
} from './copy.ts';
import { openMap } from './map.ts';
import { readInput } from './read-input.ts';
import {
  cardFromLookup,
  resolve,
  resolvePoint
} from './resolve.ts';
import {
  SHARE_CACHE,
  SHARE_KEY
} from './share.ts';

interface SharedFields {
  readonly text?: string;
  readonly title?: string;
  readonly url?: string;
}

const LOCATION_TIMEOUT_MS = 15_000;

/**
 * The page's screens and what moves between them.
 */
class PlacePage {
  private readonly cancelLocationButton = mustFind('#cancel-location', HTMLButtonElement);
  private readonly cardScreen = mustFind('#card', HTMLElement);
  private readonly choicesList = mustFind('#choices-list', HTMLElement);
  private readonly choicesScreen = mustFind('#choices', HTMLElement);
  private readonly form = mustFind('#place-form', HTMLFormElement);
  private readonly input = mustFind('#place-input', HTMLTextAreaElement);
  private readonly locateButton = mustFind('#locate', HTMLButtonElement);
  private readonly locationMap = mustFind('#location-map', HTMLElement);
  private locationPoint: GeoPoint | null = null;
  private readonly locationScreen = mustFind('#location', HTMLElement);
  private readonly message = mustFind('#start-message', HTMLElement);
  private openedLocationMap: null | OpenedMap = null;
  private readonly startScreen = mustFind('#start', HTMLElement);
  private readonly useLocationButton = mustFind('#use-location', HTMLButtonElement);

  public closeLocationMap(): void {
    this.openedLocationMap?.close();
    this.openedLocationMap = null;
  }

  public async findPlace(text: string): Promise<void> {
    this.setMessage('Looking it up...');
    this.show(await resolve(readInput(text), siteApi));
  }

  public listen(): void {
    setAnnouncer(mustFind('#announcer', HTMLElement));

    this.form.addEventListener('submit', (submitEvent) => {
      submitEvent.preventDefault();
      this.run(this.findPlace(this.input.value));
    });

    this.input.addEventListener('keydown', (keyEvent) => {
      if (keyEvent.key !== 'Enter' || keyEvent.shiftKey) {
        return;
      }

      keyEvent.preventDefault();
      this.form.requestSubmit();
    });

    this.locateButton.addEventListener('click', () => {
      this.run(this.startLocation());
    });

    this.useLocationButton.addEventListener('click', () => {
      if (this.locationPoint) {
        this.run(this.showPoint(this.locationPoint));
      }
    });

    this.cancelLocationButton.addEventListener('click', () => {
      this.closeLocationMap();
      this.showScreen(this.startScreen);
    });

    mustFind('#choices-back', HTMLButtonElement).addEventListener('click', () => {
      this.showScreen(this.startScreen);
    });
  }

  public async readShare(): Promise<void> {
    const share = new URLSearchParams(location.search).get('share');

    if (!share) {
      return;
    }

    history.replaceState(null, '', '/');

    if (share === 'missed') {
      this.setMessage('The share did not reach Place Card. Copy the link in the maps app and paste it here.');
      return;
    }

    const cache = await caches.open(SHARE_CACHE);
    const response = await cache.match(SHARE_KEY);
    await cache.delete(SHARE_KEY);

    if (!response) {
      return;
    }

    const fields = await response.json() as SharedFields;
    const text = [fields.title, fields.text, fields.url].filter(Boolean).join('\n');
    this.input.value = text;

    if (text.trim()) {
      await this.findPlace(text);
    }
  }

  public run(promise: Promise<void>): void {
    // eslint-disable-next-line unicorn/prefer-await -- Called from listeners that cannot await, so the promise is ended here.
    promise.catch((error: unknown) => {
      console.error(error);
      this.setMessage('Something went wrong. Try again.');
      this.showScreen(this.startScreen);
    });
  }

  public setMessage(text: string): void {
    this.message.textContent = text;
    this.message.hidden = !text;
  }

  public show(resolution: Resolution): void {
    if (resolution.kind === 'card') {
      this.showCard(resolution.place);
    } else if (resolution.kind === 'choices') {
      this.showChoices(resolution);
    } else {
      this.setMessage(resolution.message);
      this.showScreen(this.startScreen);
      this.input.focus();
    }
  }

  public showCard(place: CardPlace): void {
    this.setMessage('');
    this.showScreen(this.cardScreen);
    renderCard({
      container: this.cardScreen,
      onPointMoved: async (point, name) => await resolvePoint(point, name, siteApi),
      onStartOver: () => {
        this.showScreen(this.startScreen);
        this.input.select();
      },
      place
    });
  }

  public showChoices(resolution: ChoicesResolution): void {
    this.setMessage('');
    this.choicesList.replaceChildren();

    for (const place of resolution.places) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'choice';
      const title = document.createElement('strong');
      title.textContent = place.name ?? place.address.street ?? place.formatted;
      const detail = document.createElement('span');
      detail.className = 'label';
      detail.textContent = place.formatted;
      button.append(title, detail);
      button.addEventListener('click', () => {
        this.showCard(cardFromLookup(place));
      });
      item.append(button);
      this.choicesList.append(item);
    }

    this.showScreen(this.choicesScreen);
    announce(`${String(resolution.places.length)} places found. Pick one.`);
    this.choicesList.querySelector('button')?.focus();
  }

  public async showPoint(point: GeoPoint): Promise<void> {
    this.closeLocationMap();
    this.setMessage('Looking up the address here...');
    this.showCard(await resolvePoint(point, null, siteApi));
  }

  public showScreen(screen: HTMLElement): void {
    for (const candidate of [this.startScreen, this.locationScreen, this.choicesScreen, this.cardScreen]) {
      candidate.hidden = candidate !== screen;
    }
  }

  public async startLocation(): Promise<void> {
    if (!('geolocation' in navigator)) {
      this.setMessage('This browser cannot give your location. Search for the place instead.');
      return;
    }

    this.setMessage('Finding your location...');
    let point: GeoPoint;

    try {
      point = await getCurrentPoint();
    } catch {
      this.setMessage('Your location is not available. Allow it in the browser, or search for the place instead.');
      return;
    }

    this.setMessage('');
    this.locationPoint = point;
    this.showScreen(this.locationScreen);
    this.closeLocationMap();
    this.openedLocationMap = await openMap({
      container: this.locationMap,
      onMove: (moved) => {
        this.locationPoint = moved;
      },
      point
    });
    this.useLocationButton.focus();
  }
}

async function getCurrentPoint(): Promise<GeoPoint> {
  return await new Promise((resolvePromise, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolvePromise({ lat: position.coords.latitude, lon: position.coords.longitude });
      },
      reject,
      { enableHighAccuracy: true, timeout: LOCATION_TIMEOUT_MS }
    );
  });
}

function mustFind<T extends Element>(selector: string, type: abstract new () => T): T {
  const found = document.querySelector(selector);

  if (!(found instanceof type)) {
    throw new TypeError(`The page has no ${type.name} ${selector}.`);
  }

  return found;
}

async function registerServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) {
    return;
  }

  try {
    await navigator.serviceWorker.register('/sw.js', { type: 'module' });
  } catch (error) {
    // Only the share target needs it, so the page goes on without it.
    console.error(error);
  }
}

const page = new PlacePage();
page.listen();
page.run(page.readShare());
await registerServiceWorker();
