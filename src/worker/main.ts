/**
 * @file
 *
 * The Worker's entry point, named by `main` in `wrangler.jsonc`.
 */

import type { Env } from './handler.ts';

import {
  createGeocoder,
  fetchWithoutRedirect,
  handleRequest
} from './handler.ts';

/**
 * The Worker.
 */
const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    return await handleRequest({ env, fetchLink: fetchWithoutRedirect, geocoder: createGeocoder(env), request });
  }
};

// eslint-disable-next-line import-x/no-default-export -- The Workers runtime reads the handler from the default export.
export default worker;
