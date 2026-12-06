/**
 * @file
 *
 * Turns what the user gave into a card: opens a short link through the helper, then looks the place up for the
 * part it lacks (`docs/design.md` section 2 point 1): an address with no point is searched for, a point with no
 * address is named.
 */

import type {
  AddressParts,
  GeoPoint,
  LookupPlace,
  LookupRequest
} from '../shared/place.ts';
import type {
  InputReading,
  PlaceHint
} from './read-input.ts';

import { readMapsLink } from './read-input.ts';

/**
 * The helper's answers, as the page needs them.
 */
export interface Api {
  /**
   * Follows a short link. Resolves to the full link, or `null` when it could not be followed.
   */
  readonly expand: (link: string) => Promise<null | string>;
  /**
   * Looks a place up.
   */
  readonly lookUp: (request: LookupRequest) => Promise<LookupOutcome>;
}

/**
 * What the card is built from.
 */
export interface CardPlace {
  /**
   * The looked-up address, or `null` when the lookup found nothing or could not be asked.
   */
  readonly address: AddressParts | null;
  /**
   * The place's name, for the card's heading.
   */
  readonly name: null | string;
  /**
   * Where the place is.
   */
  readonly point: GeoPoint | null;
  /**
   * Why the card is incomplete, or `null` when nothing went wrong.
   */
  readonly problem: null | string;
  /**
   * The address text the place was shared with, shown so it can be compared with the card.
   */
  readonly sharedAddress: null | string;
}

/**
 * Show the card.
 */
export interface CardResolution {
  readonly kind: 'card';
  readonly place: CardPlace;
}

/**
 * Let the user pick one of several places.
 */
export interface ChoicesResolution {
  readonly kind: 'choices';
  readonly places: readonly LookupPlace[];
  readonly query: string;
}

/**
 * The lookup could not be made.
 */
export interface LookupFailed {
  readonly kind: 'failed';
  readonly message: string;
}

/**
 * The lookup was made; `places` may be empty.
 */
export interface LookupFound {
  readonly kind: 'found';
  readonly places: readonly LookupPlace[];
}

/**
 * The outcome of a lookup.
 */
export type LookupOutcome = LookupFailed | LookupFound;

/**
 * Nothing to show; say why.
 */
export interface NothingResolution {
  readonly kind: 'nothing';
  readonly message: string;
  readonly query: string;
}

/**
 * What the page shows next.
 */
export type Resolution = CardResolution | ChoicesResolution | NothingResolution;

/**
 * Builds a card from a place the user picked or the search found.
 *
 * @param place - The place.
 * @returns The card's data.
 */
export function cardFromLookup(place: LookupPlace): CardPlace {
  return { address: place.address, name: place.name, point: place.point, problem: null, sharedAddress: null };
}

/**
 * Turns a reading into the next screen.
 *
 * @param reading - What the input was read as.
 * @param api - The helper.
 * @returns The card, a list to choose from, or why nothing was found.
 */
export async function resolve(reading: InputReading, api: Api): Promise<Resolution> {
  switch (reading.kind) {
    case 'empty': {
      return { kind: 'nothing', message: 'Paste a maps link, an address or a place name.', query: '' };
    }
    case 'place': {
      return await resolveHint(reading.hint, api);
    }
    case 'search': {
      return await resolveSearch(reading.query, api, reading.unreadableLink ? 'That link could not be read, so its text was searched for.' : null);
    }
    default: {
      return await resolveShortLink(reading.link, reading.textBeside, api);
    }
  }
}

/**
 * Names a point: the card for current location, and for a pin that was dragged.
 *
 * @param point - The point.
 * @param name - The place's name, kept from before.
 * @param api - The helper.
 * @returns The card's data.
 */
export async function resolvePoint(point: GeoPoint, name: null | string, api: Api): Promise<CardPlace> {
  const outcome = await api.lookUp({ point });

  if (outcome.kind === 'failed') {
    return { address: null, name, point, problem: outcome.message, sharedAddress: null };
  }

  const [found] = outcome.places;
  return {
    address: found?.address ?? null,
    name: name ?? found?.name ?? null,
    point,
    problem: found ? null : 'No address was found at this point. Type it in.',
    sharedAddress: null
  };
}

async function resolveHint(hint: PlaceHint, api: Api): Promise<Resolution> {
  if (hint.point) {
    return { kind: 'card', place: { ...(await resolvePoint(hint.point, hint.name, api)), sharedAddress: hint.addressText } };
  }

  const text = hint.addressText ?? hint.name ?? '';
  const outcome = await api.lookUp({ query: text });

  if (outcome.kind === 'failed') {
    return { kind: 'card', place: { address: null, name: hint.name, point: null, problem: outcome.message, sharedAddress: hint.addressText } };
  }

  const [found] = outcome.places;

  if (!found) {
    return {
      kind: 'card',
      place: { address: null, name: hint.name, point: null, problem: 'This address was not found. Type the lines in.', sharedAddress: hint.addressText }
    };
  }

  return {
    kind: 'card',
    place: { address: found.address, name: hint.name ?? found.name, point: found.point, problem: null, sharedAddress: hint.addressText }
  };
}

async function resolveSearch(query: string, api: Api, problem: null | string): Promise<Resolution> {
  const outcome = await api.lookUp({ query });

  if (outcome.kind === 'failed') {
    return { kind: 'nothing', message: problem ? `${problem} ${outcome.message}` : outcome.message, query };
  }

  if (outcome.places.length === 0) {
    return { kind: 'nothing', message: problem ?? 'Nothing was found. Try other words.', query };
  }

  const [only] = outcome.places;

  return only && outcome.places.length === 1 ? { kind: 'card', place: { ...cardFromLookup(only), problem } } : { kind: 'choices', places: outcome.places, query };
}

async function resolveShortLink(link: string, textBeside: null | string, api: Api): Promise<Resolution> {
  const expanded = await api.expand(link);
  const url = expanded ? URL.parse(expanded) : null;
  const hint = url ? readMapsLink(url) : null;

  if (hint) {
    return await resolveHint({ ...hint, name: hint.name ?? (hint.addressText ? null : textBeside) }, api);
  }

  return textBeside ? (await resolveSearch(textBeside, api, 'The link could not be opened, so the text shared with it was searched for.')) : { kind: 'nothing', message: 'The link could not be opened. Paste the address or the place name instead.', query: link };
}
