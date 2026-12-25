/**
 * @file
 *
 * The page: the start screen (paste, search, current location, an Android share, a saved place), then the address
 * card.
 */

import type { GeoPoint } from '../shared/place.ts';
import type { HandOff } from './apps-screen.ts';
import type { OpenedMap } from './map.ts';
import type {
  CardPlace,
  ChoicesResolution,
  Resolution
} from './resolve.ts';
import type {
  CardSnapshot,
  ImportResult,
  KeyValueStorage,
  SavedPlace
} from './saved-places.ts';

import {
  findNearbyColonias,
  siteApi
} from './api.ts';
import { AppPreferenceStore } from './app-preferences.ts';
import { renderAppsScreen } from './apps-screen.ts';
import { readCardLink } from './card-link.ts';
import { renderCard } from './card.ts';
import { CATALOG } from './catalog.ts';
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
  getExportFileName,
  MAX_IMPORT_BYTES,
  SavedPlaceStore
} from './saved-places.ts';
import {
  SHARE_CACHE,
  SHARE_KEY
} from './share.ts';
import { readSharedText } from './shared-text.ts';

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
  private readonly appPreferences = new AppPreferenceStore(getLocalStorage());
  private readonly appsScreen = findRequired('#apps', HTMLElement);
  private readonly cancelLocationButton = findRequired('#cancel-location', HTMLButtonElement);
  private readonly cardScreen = findRequired('#card', HTMLElement);
  private readonly choicesList = findRequired('#choices-list', HTMLElement);
  private readonly choicesScreen = findRequired('#choices', HTMLElement);
  private readonly exportButton = findRequired('#export', HTMLButtonElement);
  private readonly form = findRequired('#place-form', HTMLFormElement);
  private readonly importButton = findRequired('#import', HTMLButtonElement);
  private readonly importFile = findRequired('#import-file', HTMLInputElement);
  private readonly input = findRequired('#place-input', HTMLTextAreaElement);
  private readonly locateButton = findRequired('#locate', HTMLButtonElement);
  private readonly locationMap = findRequired('#location-map', HTMLElement);
  private locationPoint: GeoPoint | null = null;
  private readonly locationScreen = findRequired('#location', HTMLElement);
  private readonly message = findRequired('#start-message', HTMLElement);
  private openedLocationMap: null | OpenedMap = null;
  private readonly savedEmpty = findRequired('#saved-empty', HTMLElement);
  private readonly savedList = findRequired('#saved-list', HTMLElement);
  private readonly savedMessage = findRequired('#saved-message', HTMLElement);
  private readonly startScreen = findRequired('#start', HTMLElement);
  private readonly store = new SavedPlaceStore(getLocalStorage());
  private readonly useLocationButton = findRequired('#use-location', HTMLButtonElement);

  public closeLocationMap(): void {
    this.openedLocationMap?.close();
    this.openedLocationMap = null;
  }

  public exportPlaces(): void {
    const now = new Date();
    const blob = new Blob([this.store.exportFile(now)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = getExportFileName(now);
    link.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    });
    this.setSavedMessage(`Exported ${countPlaces(this.store.list().length)} to ${link.download}. Keep the file somewhere safe.`);
  }

  public async findPlace(text: string): Promise<void> {
    this.setMessage('Looking it up...');
    this.show(await resolve(readInput(text), siteApi));
  }

  public async importPlaces(): Promise<void> {
    const file = this.importFile.files?.item(0) ?? null;
    this.importFile.value = '';

    if (!file) {
      return;
    }

    if (file.size > MAX_IMPORT_BYTES) {
      this.setSavedMessage('This file is too large to be a Place Card export. Nothing was imported.');
      return;
    }

    const result = this.store.importFile(await file.text());
    this.setSavedMessage(describeImport(result));
    this.showSavedPlaces();
  }

  public listen(): void {
    setAnnouncer(findRequired('#announcer', HTMLElement));

    this.exportButton.addEventListener('click', () => {
      this.exportPlaces();
    });

    this.importButton.addEventListener('click', () => {
      this.importFile.click();
    });

    this.importFile.addEventListener('change', () => {
      this.run(this.importPlaces());
    });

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

    findRequired('#choices-back', HTMLButtonElement).addEventListener('click', () => {
      this.showScreen(this.startScreen);
    });
  }

  /**
   * Opens the card a card link carries, as scanned from a QR code on a PC.
   *
   * @returns `true` when the link held a card.
   */
  public readCardLink(): boolean {
    const card = readCardLink(location.hash);

    if (card === null) {
      return false;
    }

    history.replaceState(null, '', '/');

    if (card === 'unreadable') {
      this.setMessage('The card link could not be read. Scan the code again, or paste the place here.');
      return false;
    }

    this.showCard(cardFromSnapshot(card), null, card);
    return true;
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

  /**
   * Opens the place a shared-text link carries, as the iPhone Shortcut opens it.
   *
   * @returns `true` when the link held a shared text.
   */
  public readSharedTextLink(): boolean {
    const shared = readSharedText(location.hash);

    if (shared === null) {
      return false;
    }

    history.replaceState(null, '', '/');

    if (shared === 'unreadable') {
      this.setMessage('The shared place could not be read. Copy the link in the maps app and paste it here.');
      return true;
    }

    this.input.value = shared.text;

    if (shared.text.trim()) {
      this.run(this.findPlace(shared.text));
    }

    return true;
  }

  public run(promise: Promise<void>): void {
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

  public setSavedMessage(text: string): void {
    this.savedMessage.textContent = text;
    this.savedMessage.hidden = !text;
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

  public showApps(handOff: HandOff): void {
    this.showScreen(this.appsScreen);
    renderAppsScreen({
      apps: CATALOG,
      container: this.appsScreen,
      handOff,
      onBack: () => {
        this.showScreen(this.cardScreen);
        this.cardScreen.querySelector<HTMLElement>('h2')?.focus();
      },
      preferences: this.appPreferences
    });
  }

  public showCard(place: CardPlace, saved: null | SavedPlace = null, snapshot: CardSnapshot | null = null): void {
    this.setMessage('');
    this.setSavedMessage('');
    this.showScreen(this.cardScreen);
    renderCard({
      container: this.cardScreen,
      findColonias: findNearbyColonias,
      onForget: (id) => {
        const isForgotten = this.store.remove(id);
        this.showSavedPlaces();
        return isForgotten;
      },
      onPointMoved: async (point, name) => await resolvePoint(point, name, siteApi),
      onSave: (savedPlace) => {
        const isSaved = this.store.save(savedPlace);

        if (isSaved) {
          keepStorage();
          this.showSavedPlaces();
        }

        return isSaved;
      },
      onStartOver: () => {
        this.showScreen(this.startScreen);
        this.input.select();
      },
      onUseInApp: (handOff) => {
        this.showApps(handOff);
      },
      place,
      saved,
      snapshot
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

  public showSavedPlaces(): void {
    const places = this.store.list();
    this.savedList.replaceChildren();

    for (const saved of places) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'choice';
      const title = document.createElement('strong');
      title.textContent = saved.name;
      const detail = document.createElement('span');
      detail.className = 'label';
      detail.textContent = [saved.values.street, saved.values.neighbourhood, saved.values.city].filter(Boolean).join(', ');
      button.append(title, detail);
      button.addEventListener('click', () => {
        this.showCard(cardFromSaved(saved), saved);
      });
      item.append(button);
      this.savedList.append(item);
    }

    this.savedEmpty.hidden = places.length > 0;
    this.exportButton.disabled = places.length === 0;

    if (this.store.isAvailable) {
      return;
    }

    this.savedEmpty.textContent = 'This browser does not let the page keep places, so none can be saved here.';
    this.importButton.disabled = true;
  }

  public showScreen(screen: HTMLElement): void {
    for (const candidate of [this.startScreen, this.locationScreen, this.choicesScreen, this.cardScreen, this.appsScreen]) {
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

function cardFromSaved(saved: SavedPlace): CardPlace {
  return cardFromSnapshot(saved);
}

function cardFromSnapshot(card: CardSnapshot): CardPlace {
  return { address: null, name: card.name, point: card.point, problem: null, sharedAddress: null };
}

function countPlaces(count: number): string {
  return count === 1 ? '1 place' : `${String(count)} places`;
}

function describeImport(result: ImportResult): string {
  if (result.kind === 'refused') {
    return result.message;
  }

  const parts = [`${countPlaces(result.added)} added`, `${String(result.updated)} updated`];

  if (result.unchanged > 0) {
    parts.push(`${String(result.unchanged)} already up to date`);
  }

  if (result.skipped > 0) {
    parts.push(`${String(result.skipped)} could not be read and were left out`);
  }

  return `Imported: ${parts.join(', ')}.`;
}

function findRequired<T extends Element>(selector: string, type: abstract new () => T): T {
  const found = document.querySelector(selector);

  if (!(found instanceof type)) {
    throw new TypeError(`The page has no ${type.name} ${selector}.`);
  }

  return found;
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

function getLocalStorage(): KeyValueStorage | null {
  try {
    // Reading the property throws where the browser blocks storage.
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function keepStorage(): void {
  // Asks the browser not to clear saved places under storage pressure. The answer changes nothing here.

  navigator.storage.persist().catch(console.error);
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
page.showSavedPlaces();
if (!page.readCardLink() && !page.readSharedTextLink()) {
  page.run(page.readShare());
}
await registerServiceWorker();
