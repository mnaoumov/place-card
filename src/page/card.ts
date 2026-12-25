/**
 * @file
 *
 * The address card: one row per line in the country's order, each editable and with its own copy button
 * (`docs/design.md` sections 6 and 8). A line that was not found stays empty and is marked, never guessed.
 */

import type {
  ColoniaChoice,
  GeoPoint
} from '../shared/place.ts';
import type {
  AddressFormat,
  CardField,
  CardLine,
  CardValues
} from './address-format.ts';
import type { HandOff } from './apps-screen.ts';
import type { OpenedMap } from './map.ts';
import type { CardPlace } from './resolve.ts';
import type {
  CardSnapshot,
  SavedPlace
} from './saved-places.ts';

import {
  formatOneLine,
  getAddressFormat,
  getCardLines,
  getCardValues,
  isPostalCodeValid,
  toPlainLatin
} from './address-format.ts';
import { makeCardLink } from './card-link.ts';
import { makeCopyButton } from './copy.ts';
import {
  drawSwitch,
  element
} from './dom.ts';
import { openMap } from './map.ts';
import {
  MAX_LINE_LENGTH,
  MAX_NAME_LENGTH,
  MAX_NOTES_LENGTH
} from './saved-places.ts';

/**
 * Parameters for {@link renderCard}.
 */
export interface RenderCardParams {
  /**
   * The element the card replaces the content of.
   */
  readonly container: HTMLElement;
  /**
   * Finds the colonias near a point, offered under an empty colonia line on a Mexican card.
   */
  readonly findColonias: (point: GeoPoint) => Promise<readonly ColoniaChoice[]>;
  /**
   * Called by the Forget button of a saved place.
   */
  readonly onForget: (id: string) => boolean;
  /**
   * Called when the pin is dragged, to look the new point up.
   */
  readonly onPointMoved: (point: GeoPoint, name: null | string) => Promise<CardPlace>;
  /**
   * Called by the Save button.
   */
  readonly onSave: (place: SavedPlace) => boolean;
  /**
   * Called by the "Another place" button.
   */
  readonly onStartOver: () => void;
  /**
   * Called by the "Use in an app" button, with the card as it is now.
   */
  readonly onUseInApp: (handOff: HandOff) => void;
  /**
   * The place.
   */
  readonly place: CardPlace;
  /**
   * The saved place the card was opened from, whose edited lines, notes and switches it shows.
   */
  readonly saved: null | SavedPlace;
  /**
   * A card opened from a card link, whose lines, notes and switches it shows. It is not saved here.
   */
  readonly snapshot?: CardSnapshot | null;
}

interface DrawnRow {
  readonly row: HTMLElement;
  readonly update: () => void;
}

interface DrawRowParams {
  readonly countryCode: null | string;
  readonly line: CardLine;
}

interface ShowMapParams {
  readonly container: HTMLElement;
  readonly place: CardPlace;
  readonly status: HTMLElement;
}

const NOTES_ROWS = 2;
const FORGET_CONFIRM_MS = 5000;
const HOUSE_NUMBER_PATTERN = /\d|\bs\/n\b/iv;
const EMPTY_VALUES: CardValues = {
  apartment: '',
  city: '',
  country: '',
  neighbourhood: '',
  postalCode: '',
  state: '',
  street: ''
};

/**
 * One card on screen. The apartment and the notes the user typed survive a redraw after the pin moves; the
 * looked-up lines are replaced by the new point's.
 */
class AddressCard {
  private countryCode: null | string = null;
  private includeTypedLines: boolean;
  private map: null | OpenedMap = null;
  private nameDraft: null | string;
  private notes: string;
  private place: CardPlace;
  private plainLatin: boolean;
  private restoredValues: CardValues | null;
  private saved: null | SavedPlace;
  private values: Record<CardField, string> = { ...EMPTY_VALUES };

  public constructor(private readonly params: RenderCardParams) {
    const { place, saved } = params;
    const restored = saved ?? params.snapshot ?? null;
    this.place = place;
    this.saved = saved;
    this.includeTypedLines = restored?.includeTypedLines ?? false;
    this.nameDraft = restored?.name ?? null;
    this.notes = restored?.notes ?? '';
    this.plainLatin = restored?.plainLatin ?? false;
    this.restoredValues = restored?.values ?? null;
    this.countryCode = restored?.countryCode ?? null;
  }

  public closeMap(): void {
    this.map?.close();
    this.map = null;
  }

  public draw(place: CardPlace): void {
    this.place = place;

    if (place.address) {
      this.countryCode = place.address.countryCode;
    }

    const { countryCode } = this;
    const format = getAddressFormat(countryCode);

    if (this.restoredValues) {
      this.values = { ...this.restoredValues };
      this.restoredValues = null;
    } else {
      const lookedUp = place.address ? getCardValues(place.address, format) : { ...EMPTY_VALUES, country: format.localName ?? '' };
      this.values = { ...lookedUp, apartment: this.values.apartment };
    }

    this.closeMap();
    // A fresh element per draw, so a redraw drops the old listeners with the old rows.
    const card = element('div', '', 'card');
    this.params.container.replaceChildren(card);

    const heading = element('h2', this.saved?.name ?? place.name ?? (this.values.street || 'Address card'));
    heading.tabIndex = -1;
    card.append(heading);

    if (place.problem) {
      card.append(element('p', place.problem, 'warn'));
    }

    if (place.sharedAddress) {
      card.append(element('p', `Shared as: ${place.sharedAddress}`, 'muted'));
    }

    if (place.point) {
      card.append(this.drawMapToggle(place));
    }

    const houseNumberWarning = element('p', 'No house number found here. Type it before you copy.', 'warn');
    card.append(houseNumberWarning);
    const updates: (() => void)[] = [];

    for (const line of getCardLines(format)) {
      const { row, update } = this.drawRow({ countryCode, line });
      updates.push(update);
      card.append(row);
    }

    updates.push(() => {
      const street = this.values.street.trim();
      houseNumberWarning.hidden = !street || HOUSE_NUMBER_PATTERN.test(street);
    });
    card.addEventListener('input', () => {
      runAll(updates);
    });
    runAll(updates);

    card.append(
      this.drawNotes(),
      drawSwitch('Put the apartment and notes in the whole address', this.includeTypedLines, (isOn) => {
        this.includeTypedLines = isOn;
      }),
      drawSwitch('Plain Latin letters, without accents (for foreign shops)', this.plainLatin, (isOn) => {
        this.plainLatin = isOn;
      }),
      this.drawWholeAddressButton(format),
      this.drawUseInAppButton(format, heading),
      this.drawSaveSection(heading),
      this.drawStartOverButton()
    );

    heading.focus();
  }

  /**
   * Offers the colonias nearby businesses give, as buttons that fill the line only when tapped: the names are not
   * checked and neighbours can disagree (`docs/design.md` section 6).
   *
   * @param input - The colonia line.
   * @param point - The card's point.
   * @returns The element the choices appear in once they arrive.
   */
  public drawColoniaChoices(input: HTMLInputElement, point: GeoPoint): HTMLElement {
    const wrapper = element('div', '', 'colonia-choices');
    wrapper.hidden = true;

    this.params.findColonias(point).then((choices) => {
      if (choices.length === 0) {
        return;
      }

      const intro = element('p', 'Colonias that businesses nearby give (INEGI, DENUE), not checked. Tap one to use it:', 'muted');
      const buttons = element('div', '', 'colonia-buttons');

      for (const choice of choices) {
        const button = element('button', choice.postalCode ? `${choice.name} (${choice.postalCode})` : choice.name, 'colonia-choice');
        button.type = 'button';
        button.addEventListener('click', () => {
          input.value = choice.name;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        buttons.append(button);
      }

      wrapper.append(intro, buttons);
      wrapper.hidden = false;
    }).catch(console.error);

    return wrapper;
  }

  public drawMapToggle(place: CardPlace): HTMLElement {
    const wrapper = element('div', '', 'map-wrapper');
    const open = element('button', 'Show the map to correct the pin', 'wide');
    open.type = 'button';
    const status = element('p', '', 'muted');
    status.setAttribute('role', 'status');
    wrapper.append(open, status);

    open.addEventListener('click', () => {
      open.hidden = true;
      const mapElement = element('div', '', 'map');
      mapElement.setAttribute('aria-label', 'Map. Drag the pin to correct the place.');
      wrapper.prepend(mapElement);
      status.textContent = 'Loading the map...';

      this.showMap({ container: mapElement, place, status }).catch(console.error);
    });

    return wrapper;
  }

  public drawNotes(): HTMLElement {
    const wrapper = element('div', '', 'row');
    const id = 'line-notes';
    const label = element('label', 'Notes for the courier', 'label');
    label.htmlFor = id;
    const textarea = document.createElement('textarea');
    textarea.id = id;
    textarea.rows = NOTES_ROWS;
    textarea.maxLength = MAX_NOTES_LENGTH;
    textarea.value = this.notes;
    textarea.placeholder = 'Gate code, landmark, which door';
    textarea.addEventListener('input', () => {
      this.notes = textarea.value;
    });
    const field = element('div', '', 'field');
    field.append(label, textarea);
    wrapper.append(field, makeCopyButton({ caption: 'Copy', getText: () => this.shown(this.notes), what: 'Notes for the courier' }));
    return wrapper;
  }

  public drawRow(params: DrawRowParams): DrawnRow {
    const { countryCode, line } = params;
    const id = `line-${line.field}`;
    const row = element('div', '', 'row');
    const field = element('div', '', 'field');
    const label = element('label', line.label, 'label');
    label.htmlFor = id;
    const input = document.createElement('input');
    input.id = id;
    input.value = this.values[line.field];
    input.autocomplete = 'off';
    input.maxLength = MAX_LINE_LENGTH;

    if (line.typedByUser) {
      input.placeholder = 'Add';
    }

    if (line.field === 'postalCode') {
      input.inputMode = 'numeric';
    }

    const note = element('p', '', 'line-note');
    note.id = `${id}-note`;
    input.setAttribute('aria-describedby', note.id);
    field.append(label, input, note);
    row.append(field, makeCopyButton({ caption: 'Copy', getText: () => this.shown(input.value), what: line.label }));

    if (line.field === 'neighbourhood' && countryCode?.toUpperCase() === 'MX' && this.place.point && !input.value.trim()) {
      row.append(this.drawColoniaChoices(input, this.place.point));
    }

    return {
      row,
      update: (): void => {
        this.values[line.field] = input.value;
        const problem = findLineProblem(line, input.value, countryCode);
        note.textContent = problem ?? '';
        note.hidden = !problem;
        row.classList.toggle('missing', Boolean(problem));
        input.setAttribute('aria-invalid', String(Boolean(problem) && line.required));
      }
    };
  }

  public drawSaveSection(heading: HTMLElement): HTMLElement {
    const section = element('div', '', 'save');
    const id = 'saved-name';
    const label = element('label', 'Name for this place', 'label');
    label.htmlFor = id;
    const input = document.createElement('input');
    input.id = id;
    input.autocomplete = 'off';
    input.maxLength = MAX_NAME_LENGTH;
    input.value = this.nameDraft ?? this.place.name ?? this.values.street;
    input.placeholder = 'Home, Office, Grandma';
    input.addEventListener('input', () => {
      this.nameDraft = input.value;
    });

    const save = element('button', '', 'wide');
    save.type = 'button';
    const forget = element('button', '', 'wide danger');
    forget.type = 'button';
    const status = element('p', '', 'muted');
    status.setAttribute('role', 'status');
    let forgetArmedUntil = 0;

    const refresh = (): void => {
      save.textContent = this.saved ? 'Save changes on this device' : 'Save on this device';
      forget.textContent = 'Forget this place';
      forget.hidden = !this.saved;
      forgetArmedUntil = 0;
    };

    save.addEventListener('click', () => {
      const name = input.value.trim();

      if (!name) {
        status.textContent = 'Give the place a name first.';
        input.focus();
        return;
      }

      const saved = this.toSavedPlace(name, new Date());

      if (this.params.onSave(saved)) {
        this.saved = saved;
        heading.textContent = name;
        status.textContent = `Saved "${name}" on this device.`;
        refresh();
      } else {
        status.textContent = 'The browser did not let the page keep it. Copy the address instead.';
      }
    });

    forget.addEventListener('click', () => {
      const { saved } = this;

      if (!saved) {
        return;
      }

      if (Date.now() > forgetArmedUntil) {
        forgetArmedUntil = Date.now() + FORGET_CONFIRM_MS;
        forget.textContent = 'Tap again to forget it';
        status.textContent = '';
        return;
      }

      if (this.params.onForget(saved.id)) {
        this.saved = null;
        status.textContent = `Forgot "${saved.name}". The card stays open until you leave it.`;
        refresh();
        save.focus();
      } else {
        status.textContent = 'The browser did not let the page change its saved places.';
      }
    });

    refresh();
    section.append(label, input, save, forget, status);
    return section;
  }

  public drawStartOverButton(): HTMLElement {
    const again = element('button', 'Another place', 'wide');
    again.type = 'button';
    again.addEventListener('click', () => {
      this.closeMap();
      this.params.onStartOver();
    });
    return again;
  }

  public drawUseInAppButton(format: AddressFormat, heading: HTMLElement): HTMLElement {
    const button = element('button', 'Use in an app', 'wide primary');
    button.type = 'button';
    button.addEventListener('click', () => {
      const name = (heading.textContent || this.values.street.trim() || 'Address card').slice(0, MAX_NAME_LENGTH);
      const snapshot: CardSnapshot = {
        countryCode: this.countryCode?.toUpperCase() ?? null,
        includeTypedLines: this.includeTypedLines,
        name,
        notes: this.notes,
        plainLatin: this.plainLatin,
        point: this.place.point,
        values: limitLines(this.values)
      };
      this.params.onUseInApp({
        cardLink: makeCardLink(snapshot, location.origin),
        countryCode: snapshot.countryCode,
        place: {
          address: this.shown(formatOneLine({ format, includeTypedLines: this.includeTypedLines, notes: this.notes, values: this.values })),
          name: this.shown(name),
          point: this.place.point
        }
      });
    });
    return button;
  }

  public drawWholeAddressButton(format: AddressFormat): HTMLElement {
    const whole = makeCopyButton({
      caption: 'Copy the whole address',
      getText: () => this.shown(formatOneLine({ format, includeTypedLines: this.includeTypedLines, notes: this.notes, values: this.values })),
      what: 'whole address'
    });
    whole.classList.add('wide', 'primary');
    return whole;
  }

  public async movePin(point: GeoPoint, place: CardPlace, status: HTMLElement): Promise<void> {
    status.textContent = 'Looking up the new point...';

    try {
      this.draw(await this.params.onPointMoved(point, place.name));
    } catch {
      status.textContent = 'The new point could not be looked up.';
    }
  }

  public async showMap(params: ShowMapParams): Promise<void> {
    const { container, place, status } = params;

    if (!place.point) {
      return;
    }

    try {
      this.map = await openMap({
        container,
        onMove: (moved) => {
          this.movePin(moved, place, status).catch(console.error);
        },
        point: place.point
      });
      status.textContent = 'Drag the pin to correct it.';
    } catch {
      status.textContent = 'The map could not be loaded. Check the connection.';
    }
  }

  public shown(text: string): string {
    return this.plainLatin ? toPlainLatin(text) : text;
  }

  public toSavedPlace(name: string, now: Date): SavedPlace {
    const time = now.toISOString();
    return {
      countryCode: this.countryCode?.toUpperCase() ?? null,
      id: this.saved?.id ?? crypto.randomUUID(),
      includeTypedLines: this.includeTypedLines,
      name,
      notes: this.notes,
      plainLatin: this.plainLatin,
      point: this.place.point,
      savedAt: this.saved?.savedAt ?? time,
      updatedAt: time,
      values: limitLines(this.values)
    };
  }
}

/**
 * Shows the card.
 *
 * @param params - The place and what to call.
 */
export function renderCard(params: RenderCardParams): void {
  new AddressCard(params).draw(params.place);
}

function findLineProblem(line: CardLine, value: string, countryCode: null | string): null | string {
  if (line.typedByUser) {
    return null;
  }

  const trimmed = value.trim();

  if (!trimmed) {
    return line.required ? 'Not found, and needed. Type it in.' : 'Not found. Type it in if you know it.';
  }

  if (line.field === 'postalCode' && !isPostalCodeValid(trimmed, getAddressFormat(countryCode))) {
    return countryCode === 'MX' || countryCode === null ? 'A Mexican postal code has 5 digits.' : 'This postal code does not look right.';
  }

  return null;
}

function limitLines(values: CardValues): CardValues {
  const limited: Record<CardField, string> = { ...values };

  for (const field of Object.keys(limited) as CardField[]) {
    limited[field] = limited[field].slice(0, MAX_LINE_LENGTH);
  }

  return limited;
}

function runAll(callbacks: readonly (() => void)[]): void {
  for (const callback of callbacks) {
    callback();
  }
}
