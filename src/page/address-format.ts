/**
 * @file
 *
 * The card's lines, in the order and with the checks of Google's open address data, the data behind
 * `libaddressinput` (`docs/design.md` section 6). The entries are copied from
 * `https://chromium-i18n.appspot.com/ssl-address/data/<code>` (fetched 2026-12-04); `ZZ` is the data's default
 * for a country it has no entry for.
 */

import type { AddressParts } from '../shared/place.ts';

/**
 * One entry of Google's address data. Only the fields the card reads are kept.
 */
export interface AddressFormat {
  /**
   * The line pattern: `%A` street, `%D` neighbourhood, `%C` city, `%S` state, `%Z` postal code, `%n` a new line.
   */
  readonly fmt: string;
  /**
   * The country's name in its own language, for the country line.
   */
  readonly localName: null | string;
  /**
   * The letters of the required lines.
   */
  readonly require: string;
  /**
   * What the neighbourhood line is called, from `sublocality_name_type`.
   */
  readonly sublocalityNameType: null | string;
  /**
   * The postal code pattern, matched whole.
   */
  readonly zip: null | string;
}

/**
 * The parts a card line can hold.
 */
export type CardField = 'apartment' | 'city' | 'country' | 'neighbourhood' | 'postalCode' | 'state' | 'street';

/**
 * One line of the card.
 */
export interface CardLine {
  /**
   * Which part of the address it holds.
   */
  readonly field: CardField;
  /**
   * The line's label.
   */
  readonly label: string;
  /**
   * `true` when the country's address data requires this line.
   */
  readonly required: boolean;
  /**
   * `true` for a line only the user can know, such as the apartment; it is never looked up.
   */
  readonly typedByUser: boolean;
}

/**
 * The text of every line, by field.
 */
export type CardValues = Readonly<Record<CardField, string>>;

/**
 * Parameters for {@link formatOneLine}.
 */
export interface FormatOneLineParams {
  /**
   * The country's address data.
   */
  readonly format: AddressFormat;
  /**
   * `true` to put the apartment and the notes in.
   */
  readonly includeTypedLines: boolean;
  /**
   * Courier notes, typed by the user.
   */
  readonly notes: string;
  /**
   * The lines' text.
   */
  readonly values: CardValues;
}

/**
 * The country the card uses when the place does not say.
 */
export const DEFAULT_COUNTRY_CODE = 'MX';

// The data's `ZZ` entry, for a country it has no entry for.
const DEFAULT_FORMAT: AddressFormat = {
  fmt: '%N%n%O%n%A%n%C',
  localName: null,
  require: 'AC',
  sublocalityNameType: null,
  zip: null
};

const ADDRESS_FORMATS: Readonly<Record<string, AddressFormat>> = {
  MX: {
    fmt: '%N%n%O%n%A%n%D%n%Z %C, %S',
    localName: 'México',
    require: 'ACSZ',
    sublocalityNameType: 'neighborhood',
    zip: String.raw`\d{5}`
  }
};

const FIELD_BY_TOKEN: Readonly<Record<string, CardField>> = {
  A: 'street',
  C: 'city',
  D: 'neighbourhood',
  S: 'state',
  Z: 'postalCode'
};

const TOKEN_PATTERN = /%(?<token>[A-Zn])/gv;
const SEPARATOR_PATTERN = /^[\s,]+|[\s,]+$/gv;
const REPEATED_SEPARATOR_PATTERN = /\s*,(?:\s*,)+\s*/gv;
const MARK_PATTERN = /\p{M}/gv;

const FIELD_LABELS: Readonly<Record<Exclude<CardField, 'neighbourhood'>, string>> = {
  apartment: 'Apartment, floor, entrance',
  city: 'City',
  country: 'Country',
  postalCode: 'Postal code',
  state: 'State',
  street: 'Street and number'
};

// Keyed by the data's `sublocality_name_type` values.
const NEIGHBOURHOOD_LABELS: ReadonlyMap<string, string> = new Map([
  ['district', 'District'],
  ['neighborhood', 'Neighbourhood (colonia)'],
  ['suburb', 'Suburb'],
  ['village_township', 'Village or township']
]);

/**
 * Builds the one-line form of the address, in the country's order.
 *
 * @param params - The lines and the country's data.
 * @returns The address on one line.
 */
export function formatOneLine(params: FormatOneLineParams): string {
  const { format, includeTypedLines, notes, values } = params;
  const lines = format.fmt.split('%n').map((line) =>
    line.replaceAll(TOKEN_PATTERN, (match) => {
      const field = FIELD_BY_TOKEN[match.slice(1)];

      if (!field) {
        return '';
      }

      const value = values[field].trim();
      return field === 'street' && includeTypedLines && values.apartment.trim() ? `${value}, ${values.apartment.trim()}` : value;
    })
  ).map((line) => tidy(line)).filter(Boolean);

  const country = values.country.trim();

  if (country) {
    lines.push(country);
  }

  const address = lines.join(', ');
  const trimmedNotes = notes.trim();
  return includeTypedLines && trimmedNotes ? `${address}. ${trimmedNotes}` : address;
}

/**
 * Gives the address data for a country, or the default entry when there is none.
 *
 * @param countryCode - The ISO code, any case.
 * @returns The data.
 */
export function getAddressFormat(countryCode: null | string): AddressFormat {
  return ADDRESS_FORMATS[(countryCode ?? DEFAULT_COUNTRY_CODE).toUpperCase()] ?? DEFAULT_FORMAT;
}

/**
 * Gives the card's lines for a country: the data's order, the apartment after the street, the country last.
 *
 * @param format - The country's address data.
 * @returns The lines.
 */
export function getCardLines(format: AddressFormat): readonly CardLine[] {
  const lines: CardLine[] = [];

  for (const match of format.fmt.matchAll(TOKEN_PATTERN)) {
    const token = match.groups?.['token'] ?? '';
    const field = FIELD_BY_TOKEN[token];

    if (!field) {
      continue;
    }

    lines.push({ field, label: labelFor(field, format), required: format.require.includes(token), typedByUser: false });

    if (field === 'street') {
      lines.push({ field: 'apartment', label: FIELD_LABELS.apartment, required: false, typedByUser: true });
    }
  }

  lines.push({ field: 'country', label: FIELD_LABELS.country, required: false, typedByUser: false });
  return lines;
}

/**
 * Fills the card's lines from a looked-up address. A part that was not found stays empty.
 *
 * @param address - The address.
 * @param format - The country's address data.
 * @returns The lines' text; the apartment is always empty, since only the user knows it.
 */
export function getCardValues(address: AddressParts, format: AddressFormat): CardValues {
  return {
    apartment: '',
    city: address.city ?? '',
    country: address.country ?? format.localName ?? '',
    neighbourhood: address.neighbourhood ?? '',
    postalCode: address.postalCode ?? '',
    state: address.state ?? '',
    street: [address.street, address.houseNumber].filter(Boolean).join(' ')
  };
}

/**
 * Tells whether a postal code fits the country's pattern.
 *
 * @param postalCode - The code.
 * @param format - The country's address data.
 * @returns `true` when it fits, or when the country has no pattern or the code is empty.
 */
export function isPostalCodeValid(postalCode: string, format: AddressFormat): boolean {
  const code = postalCode.trim();
  return !code || !format.zip || new RegExp(`^(?:${format.zip})$`, 'v').test(code);
}

/**
 * Writes a text in plain Latin letters, for a foreign shop's form: `Querétaro` becomes `Queretaro`.
 *
 * @param text - The text.
 * @returns The text without accents.
 */
export function toPlainLatin(text: string): string {
  return text.normalize('NFD').replaceAll(MARK_PATTERN, '').normalize('NFC');
}

function labelFor(field: CardField, format: AddressFormat): string {
  return field === 'neighbourhood'
    ? NEIGHBOURHOOD_LABELS.get(format.sublocalityNameType ?? '') ?? 'Neighbourhood'
    : FIELD_LABELS[field];
}
function tidy(line: string): string {
  return line.replaceAll(/\s+,/gv, ',').replaceAll(REPEATED_SEPARATOR_PATTERN, ', ').replaceAll(SEPARATOR_PATTERN, '').replaceAll(/\s{2,}/gv, ' ');
}
