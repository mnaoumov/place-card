/**
 * @file
 *
 * The "Use in an app" screen (`docs/design.md` section 8): taxi and delivery apps in separate groups, the support
 * level in words under each name, pinned apps on top and then the place's country's, any app hideable, and "Did not
 * open?" when an app does not take the link. On a PC it also shows a QR code that opens the same card on a phone.
 */

import type { AppPreferenceStore } from './app-preferences.ts';
import type {
  AppUse,
  CatalogApp,
  PlaceForApp
} from './catalog.ts';

import { orderApps } from './app-preferences.ts';
import {
  buildAppLink,
  LEVEL_WORDS
} from './catalog.ts';
import {
  announce,
  COPIED_MS,
  makeCopyButton
} from './copy.ts';
import {
  drawSwitch,
  element
} from './dom.ts';
import { drawQr } from './qr.ts';

/**
 * What the card hands over.
 */
export interface HandOff {
  /**
   * The link that opens the same card on another device.
   */
  readonly cardLink: string;
  /**
   * The place's country, or `null` when it is not known.
   */
  readonly countryCode: null | string;
  /**
   * The place.
   */
  readonly place: PlaceForApp;
}

/**
 * Parameters for {@link renderAppsScreen}.
 */
export interface RenderAppsScreenParams {
  /**
   * The catalog.
   */
  readonly apps: readonly CatalogApp[];
  /**
   * The element the screen replaces the content of.
   */
  readonly container: HTMLElement;
  /**
   * The place and its card.
   */
  readonly handOff: HandOff;
  /**
   * Called by the Back button.
   */
  readonly onBack: () => void;
  /**
   * The pinned and hidden apps.
   */
  readonly preferences: AppPreferenceStore;
}

interface DrawAppRowParams {
  readonly app: CatalogApp;
  readonly isForCountry: boolean;
  readonly isPinned: boolean;
}

/**
 * How long the page waits for an app to take over before it offers "Did not open?", in milliseconds.
 */
export const OPEN_WAIT_MS = 2500;

const GROUP_HEADINGS: Readonly<Record<AppUse, string>> = {
  delivery: 'Deliver here',
  taxi: 'Go there by taxi'
};
const USES: readonly AppUse[] = ['taxi', 'delivery'];

/**
 * The screen on display.
 */
class AppsScreen {
  private isEditing = false;

  public constructor(private readonly params: RenderAppsScreenParams) {}

  public draw(shouldFocusHeading: boolean): void {
    const { apps, container, handOff, onBack, preferences } = this.params;
    const ordered = orderApps(apps, preferences.current, handOff.countryCode);
    const screen = element('div', '', 'apps');
    container.replaceChildren(screen);

    const heading = element('h1', handOff.place.name);
    heading.tabIndex = -1;
    screen.append(heading, element('p', handOff.place.address || 'The card has no address yet.', 'muted'));

    if (isPc()) {
      screen.append(drawPhoneCode(handOff.cardLink));
    }

    for (const use of USES) {
      screen.append(element('h2', GROUP_HEADINGS[use], 'group'));
      const list = element('ul', '', 'app-list');

      for (const item of ordered.shown[use]) {
        list.append(this.drawAppRow(item));
      }

      if (ordered.shown[use].length === 0) {
        list.append(element('li', 'Every app here is hidden.', 'muted'));
      }

      screen.append(list);
    }

    if (handOff.place.point && !isPc()) {
      screen.append(element('h2', 'Anything else', 'group'), this.drawGeoRow());
    }

    screen.append(element('p', this.describeOrder(), 'muted'));

    if (ordered.hidden.length > 0) {
      screen.append(element('h2', 'Hidden apps', 'group'));
      const hiddenList = element('ul', '', 'app-list');

      for (const app of ordered.hidden) {
        const row = element('li', '', 'row app');
        const show = element('button', 'Show', 'copy');
        show.type = 'button';
        show.setAttribute('aria-label', `Show ${app.name}`);
        show.addEventListener('click', () => {
          preferences.show(app.id);
          this.redraw(`${app.name} is shown again.`, this.isEditing ? `Pin ${app.name}` : `${getOpenCaption(app)}: ${app.name}`);
        });
        row.append(element('span', app.name, 'field'), show);
        hiddenList.append(row);
      }

      screen.append(hiddenList);
    }

    screen.append(drawSwitch('Pin or hide apps', this.isEditing, (isOn) => {
      this.isEditing = isOn;
      this.redraw(isOn ? 'Each app now has Pin and Hide buttons.' : 'Done changing the list.', null);
    }));

    const back = element('button', 'Back to the card', 'wide');
    back.type = 'button';
    back.addEventListener('click', onBack);
    screen.append(back);

    if (shouldFocusHeading) {
      heading.focus();
    }
  }

  private describeOrder(): string {
    const { countryCode } = this.params.handOff;
    const country = countryCode ? getCountryName(countryCode) : null;
    const first = country ? `Apps for ${country} come first, after the ones you pinned.` : 'Pinned apps come first.';
    return `${first} A web page cannot tell which apps are installed, so hide the ones you do not use.`;
  }

  private drawAppRow(params: DrawAppRowParams): HTMLElement {
    const { app, isForCountry, isPinned } = params;
    const { countryCode } = this.params.handOff;
    const row = element('li', '', 'app-item');
    const line = element('div', '', 'row app');
    const field = element('div', '', 'field');
    const notes = [LEVEL_WORDS[app.level]];

    if (isPinned) {
      notes.push('Pinned');
    }

    if (!isForCountry && countryCode) {
      notes.push(`Not listed for ${getCountryName(countryCode)}`);
    }

    field.append(element('strong', app.name), element('span', notes.join('. '), 'label'));
    line.append(field);
    const fallback = this.drawFallback(app);

    if (this.isEditing) {
      line.append(...this.drawEditButtons(app, isPinned));
    } else {
      line.append(this.drawOpenButton(app, fallback));
    }

    row.append(line, fallback);
    return row;
  }

  private drawEditButtons(app: CatalogApp, isPinned: boolean): HTMLButtonElement[] {
    const { preferences } = this.params;
    const pin = element('button', isPinned ? 'Unpin' : 'Pin', 'copy');
    pin.type = 'button';
    pin.setAttribute('aria-label', `${isPinned ? 'Unpin' : 'Pin'} ${app.name}`);
    pin.addEventListener('click', () => {
      if (isPinned) {
        preferences.unpin(app.id);
      } else {
        preferences.pin(app.id);
      }

      this.redraw(isPinned ? `${app.name} is no longer pinned.` : `${app.name} is pinned on top.`, `${isPinned ? 'Pin' : 'Unpin'} ${app.name}`);
    });

    const hide = element('button', 'Hide', 'copy');
    hide.type = 'button';
    hide.setAttribute('aria-label', `Hide ${app.name}`);
    hide.addEventListener('click', () => {
      preferences.hide(app.id);
      this.redraw(`${app.name} is hidden. It is listed under Hidden apps.`, `Show ${app.name}`);
    });

    return [pin, hide];
  }

  private drawFallback(app: CatalogApp): HTMLElement {
    const { place } = this.params.handOff;
    const fallback = element('div', '', 'did-not-open');
    fallback.hidden = true;
    fallback.setAttribute('role', 'status');
    const website = element('a', `Open the ${app.name} website`);
    website.href = app.website;
    website.target = '_blank';
    website.relList.add('noopener', 'noreferrer');
    fallback.append(
      element('p', 'Did not open? Copy the address or open the website.'),
      makeCopyButton({ caption: 'Copy the address', getText: () => place.address, what: 'address' }),
      website
    );
    return fallback;
  }

  private drawGeoRow(): HTMLElement {
    const { place } = this.params.handOff;
    const row = element('div', '', 'row app');
    const field = element('div', '', 'field');
    field.append(element('strong', 'Maps and other apps'), element('span', 'Android shows the apps that can open a place', 'label'));
    const choose = element('button', 'Choose', 'copy');
    choose.type = 'button';
    choose.setAttribute('aria-label', 'Choose another app for the place');
    choose.addEventListener('click', () => {
      const { point } = place;

      if (point) {
        location.assign(`geo:${String(point.lat)},${String(point.lon)}?q=${String(point.lat)},${String(point.lon)}(${encodeURIComponent(place.name)})`);
      }
    });
    row.append(field, choose);
    return row;
  }

  private drawOpenButton(app: CatalogApp, fallback: HTMLElement): HTMLButtonElement {
    const { place } = this.params.handOff;
    const caption = getOpenCaption(app);
    const button = element('button', caption, app.level === 'filled-in' ? 'copy primary' : 'copy');
    button.type = 'button';
    button.setAttribute('aria-label', `${caption}: ${app.name}`);

    button.addEventListener('click', () => {
      fallback.hidden = true;

      if (app.level !== 'filled-in') {
        didCopyAddress(place.address, app.name).then((isCopied) => {
          if (!isCopied) {
            fallback.hidden = false;
            return;
          }

          button.textContent = 'Copied ✓';
          setTimeout(() => {
            button.textContent = caption;
          }, COPIED_MS);
        }).catch(console.error);
      }

      if (app.level !== 'copy-only') {
        openLink(buildAppLink(app, place), fallback);
      }
    });

    return button;
  }

  /**
   * Draws the screen again, and keeps the keyboard focus on the control that moved.
   *
   * @param message - What changed, for screen readers.
   * @param focusLabel - The accessible name of the button to focus, or `null` for the "Pin or hide apps" switch.
   */
  private redraw(message: string, focusLabel: null | string): void {
    this.draw(false);
    const { container } = this.params;
    const target: HTMLElement | null = Array.from(container.querySelectorAll('button'), (button) => button).find((button) => focusLabel !== null && button.getAttribute('aria-label') === focusLabel)
      ?? container.querySelector(':scope .switch input');
    // After the event that caused the redraw has finished, which would otherwise take the focus with the old control.
    setTimeout(() => {
      target?.focus();
    });
    announce(message);
  }
}

/**
 * Shows the screen.
 *
 * @param params - The place, the catalog and what to call.
 */
export function renderAppsScreen(params: RenderAppsScreenParams): void {
  new AppsScreen(params).draw(true);
}

async function didCopyAddress(address: string, appName: string): Promise<boolean> {
  if (!address.trim()) {
    announce('The card has no address to copy.');
    return false;
  }

  try {
    await navigator.clipboard.writeText(address);
  } catch {
    announce('The browser did not allow copying. Use the Copy button under the app.');
    return false;
  }

  announce(`Copied the address. Paste it in ${appName}.`);
  return true;
}

function drawPhoneCode(cardLink: string): HTMLElement {
  const section = element('section', '', 'phone-code');
  section.append(element('h2', 'Open this card on your phone', 'group'));

  try {
    section.append(drawQr(cardLink, 'QR code that opens this card on a phone'));
  } catch {
    section.append(element('p', 'This card is too long for a QR code. Shorten the notes, or save it and export it.', 'warn'));
    return section;
  }

  section.append(element('p', 'Scan it with the phone\'s camera. The card travels in the link itself, after the #, which the phone never sends to a server.', 'muted'));
  return section;
}

function getCountryName(countryCode: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(countryCode) ?? countryCode;
  } catch {
    return countryCode;
  }
}

function getOpenCaption(app: CatalogApp): string {
  if (app.level === 'filled-in') {
    return 'Open';
  }

  return app.level === 'copy-only' ? 'Copy' : 'Copy and open';
}

function isPc(): boolean {
  return matchMedia('(hover: hover) and (pointer: fine)').matches;
}

function openLink(link: string, fallback: HTMLElement): void {
  let hasLeft = false;
  function markLeft(): void {
    hasLeft = true;
  }
  document.addEventListener('visibilitychange', markLeft, { once: true });
  globalThis.addEventListener('pagehide', markLeft, { once: true });
  globalThis.addEventListener('blur', markLeft, { once: true });

  if (link.startsWith('https://')) {
    // A new tab keeps the card here. An installed app that claims the link takes it from there.
    globalThis.open(link, '_blank', 'noopener,noreferrer');
  } else {
    location.assign(link);
  }

  setTimeout(() => {
    document.removeEventListener('visibilitychange', markLeft);
    globalThis.removeEventListener('pagehide', markLeft);
    globalThis.removeEventListener('blur', markLeft);

    if (!hasLeft && document.visibilityState === 'visible') {
      fallback.hidden = false;
    }
  }, OPEN_WAIT_MS);
}
