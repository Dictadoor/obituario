/**
 * Default HttpClient implementation: wraps the global fetch API.
 */

import type { HttpClient, HttpResponse } from '../core/ports.js';

export class FetchHttpClient implements HttpClient {
  async get(url: string, options: { accept?: string } = {}): Promise<HttpResponse> {
    // Accept is a CORS-safelisted header, so browsers send it without a preflight.
    const res = await fetch(url, options.accept === undefined ? undefined : { headers: { Accept: options.accept } });
    return {
      ok: res.ok,
      status: res.status,
      json: () => res.json() as Promise<unknown>,
    };
  }
}
