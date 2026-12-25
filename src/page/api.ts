/**
 * @file
 *
 * Calls the Worker's helper. Every call is a POST, so a place never sits in a web address a server logs
 * (`docs/design.md` section 7).
 */

import type {
  ColoniaChoice,
  ColoniasAnswer,
  GeoPoint,
  LookupAnswer
} from '../shared/place.ts';
import type {
  Api,
  LookupOutcome
} from './resolve.ts';

interface ErrorAnswer {
  readonly error?: string;
}

interface ExpandAnswer extends ErrorAnswer {
  readonly url?: string;
}

/**
 * The helper on this site.
 */
export const siteApi: Api = {
  async expand(link: string): Promise<null | string> {
    try {
      const answer = await postJson<ExpandAnswer>('/api/expand', JSON.stringify({ url: link }));
      return answer.url ?? null;
    } catch {
      return null;
    }
  },
  async lookUp(request): Promise<LookupOutcome> {
    try {
      const answer = await postJson<ErrorAnswer & Partial<LookupAnswer>>('/api/lookup', JSON.stringify(request));
      return answer.places ? { kind: 'found', places: answer.places } : { kind: 'failed', message: answer.error ?? 'The lookup failed.' };
    } catch {
      return { kind: 'failed', message: 'The address service could not be reached. Check the connection.' };
    }
  }
};

/**
 * Asks for the colonias businesses near a point give, for an empty colonia line (`docs/design.md` section 6).
 *
 * @param point - The card's point.
 * @returns The colonias, nearest first; none when the helper is not set up, fails or finds no business.
 */
export async function findNearbyColonias(point: GeoPoint): Promise<readonly ColoniaChoice[]> {
  try {
    const answer = await postJson<ErrorAnswer & Partial<ColoniasAnswer>>('/api/colonias', JSON.stringify({ point }));
    return Array.isArray(answer.choices) ? answer.choices : [];
  } catch {
    return [];
  }
}

async function postJson<T>(path: string, body: string): Promise<T> {
  const response = await fetch(path, {
    body,
    headers: { 'content-type': 'application/json' },
    method: 'POST'
  });
  return await response.json() as T;
}
