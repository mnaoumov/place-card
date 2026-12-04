/**
 * @file
 *
 * The address card: one row per line in the country's order, each editable and with its own copy button
 * (`docs/design.md` sections 6 and 8). A line that was not found stays empty and is marked, never guessed.
 */

import type { GeoPoint } from '../shared/place.ts';
import type {
  AddressFormat,
  CardField,
  CardLine,
  CardValues
} from './address-format.ts';
import type { OpenedMap } from './map.ts';
import type { CardPlace } from './resolve.ts';

import {
  formatOneLine,
  getAddressFormat,
  getCardLines,
  getCardValues,
  isPostalCodeValid,
  toPlainLatin
} from './address-format.ts';
import { makeCopyButton } from './copy.ts';
import { openMap } from './map.ts';

/**
 * Parameters for {@link renderCard}.
 */
export interface RenderCardParams {
  /**
   * The element the card replaces the content of.
   */
  readonly container: HTMLElement;
  /**
   * Called when the pin is dragged, to look the new point up.
   */
  readonly onPointMoved: (point: GeoPoint, name: null | string) => Promise<CardPlace>;
  /**
   * Called by the "Another place" button.
   */
  readonly onStartOver: () => void;
  /**
   * The place.
   */
  readonly place: CardPlace;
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
  private includeTypedLines = false;
  private map: null | OpenedMap = null;
  private notes = '';
  private plainLatin = false;
  private values: Record<CardField, string> = { ...EMPTY_VALUES };

  public constructor(private readonly params: RenderCardParams) {}

  public closeMap(): void {
    this.map?.close();
    this.map = null;
  }

  public draw(place: CardPlace): void {
    const countryCode = place.address?.countryCode ?? null;
    const format = getAddressFormat(countryCode);
    const lookedUp = place.address ? getCardValues(place.address, format) : { ...EMPTY_VALUES, country: format.localName ?? '' };
    this.values = { ...lookedUp, apartment: this.values.apartment };

    this.closeMap();
    // A fresh element per draw, so a redraw drops the old listeners with the old rows.
    const card = element('div', '', 'card');
    this.params.container.replaceChildren(card);

    const heading = element('h2', place.name ?? (this.values.street || 'Address card'));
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
      this.drawStartOverButton()
    );

    heading.focus();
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
      // eslint-disable-next-line unicorn/prefer-await -- A click listener cannot be awaited, so the promise is ended here.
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

    return {
      row,
      update: (): void => {
        this.values[line.field] = input.value;
        const problem = checkLine(line, input.value, countryCode);
        note.textContent = problem ?? '';
        note.hidden = !problem;
        row.classList.toggle('missing', Boolean(problem));
        input.setAttribute('aria-invalid', String(Boolean(problem) && line.required));
      }
    };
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
          // eslint-disable-next-line unicorn/prefer-await -- A drag listener cannot be awaited, so the promise is ended here.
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
}

/**
 * Shows the card.
 *
 * @param params - The place and what to call.
 */
export function renderCard(params: RenderCardParams): void {
  new AddressCard(params).draw(params.place);
}

function checkLine(line: CardLine, value: string, countryCode: null | string): null | string {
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

function drawSwitch(text: string, isOn: boolean, onChange: (isOn: boolean) => void): HTMLElement {
  const label = element('label', '', 'switch');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = isOn;
  checkbox.addEventListener('change', () => {
    onChange(checkbox.checked);
  });
  label.append(checkbox, document.createTextNode(` ${text}`));
  return label;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, className = ''): HTMLElementTagNameMap[K] {
  const created = document.createElement(tag);
  created.textContent = text;

  if (className) {
    created.className = className;
  }

  return created;
}

function runAll(callbacks: readonly (() => void)[]): void {
  for (const callback of callbacks) {
    callback();
  }
}
