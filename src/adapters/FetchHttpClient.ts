/**
 * Default HttpClient implementation: wraps the global fetch API.
 */

import type { HttpClient, HttpResponse } from '../core/ports.js';

export class FetchHttpClient implements HttpClient {
  async get(url: string): Promise<HttpResponse> {
    const res = await fetch(url);
    return {
      ok: res.ok,
      status: res.status,
      json: () => res.json() as Promise<unknown>,
    };
  }
}
