/**
 * @file
 *
 * Calls the Worker's helper. Every call is a POST, so a place never sits in a web address a server logs
 * (`docs/design.md` section 7).
 */

import type { LookupAnswer } from '../shared/place.ts';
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

async function postJson<T>(path: string, body: string): Promise<T> {
  const response = await fetch(path, {
    body,
    headers: { 'content-type': 'application/json' },
    method: 'POST'
  });
  return await response.json() as T;
}
