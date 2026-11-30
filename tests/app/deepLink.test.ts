/**
 * Obituario – ?repo= deep link parsing, and plan file names.
 */

import { describe, expect, it } from 'vitest';
import { repoFromSearch, searchForRepo } from '../../src/app/deepLink.js';
import { planFileName } from '../../src/app/format.js';
import type { Finding } from '../../src/core/models.js';
import { parseGitHubUrl } from '../../src/core/githubUrl.js';

describe('repoFromSearch', () => {
  it.each([
    ['?repo=Dictadoor/obituario', 'https://github.com/Dictadoor/obituario'],
    ['?repo=Dictadoor%2Fobituario', 'https://github.com/Dictadoor/obituario'],
    ['repo=octo/hello.js', 'https://github.com/octo/hello.js'],
    ['?repo=octo/hello/tree/feature/x', 'https://github.com/octo/hello/tree/feature/x'],
    ['?repo=https://github.com/octo/hello', 'https://github.com/octo/hello'],
    ['?lang=es&repo=%20octo/hello%20', 'https://github.com/octo/hello'],
  ])('%s → %s', (search, expected) => {
    expect(repoFromSearch(search)).toBe(expected);
    // Every accepted short form becomes a URL the strict parser accepts.
    expect(() => parseGitHubUrl(expected)).not.toThrow();
  });

  it.each(['', '?', '?lang=es', '?repo=', '?repo=%20%20', `?repo=${'a'.repeat(301)}`])('returns null for %j', search => {
    expect(repoFromSearch(search)).toBeNull();
  });

  it('passes anything else through unchanged, for the strict parser to reject', () => {
    for (const value of ['javascript:alert(1)', 'https://evil.example/o/r', 'only-owner', 'https://ghp_SECRET@github.com/o/r']) {
      const out = repoFromSearch(`?repo=${encodeURIComponent(value)}`);
      expect(out).toBe(value);
      expect(() => parseGitHubUrl(out ?? '')).toThrow();
    }
  });

  it('round-trips with searchForRepo', () => {
    expect(searchForRepo('Dictadoor', 'obituario')).toBe('?repo=Dictadoor/obituario');
    expect(repoFromSearch(searchForRepo('octo', 'hello.js'))).toBe('https://github.com/octo/hello.js');
  });
});

describe('planFileName', () => {
  const named = (product: string, cycle: string) =>
    ({ artifact: { ecosystem: 'nodejs', product, cycle, locations: [] } }) as unknown as Finding;

  it.each([
    ['nodejs', '18', 'obituario-nodejs-18.md'],
    ['actions/checkout', '3', 'obituario-actions-checkout-3.md'],
    ['aws-lambda', 'nodejs18.x', 'obituario-aws-lambda-nodejs18.x.md'],
    ['amazon-bedrock', 'anthropic.claude-3-sonnet-20240229-v1:0', 'obituario-amazon-bedrock-anthropic.claude-3-sonnet-20240229-v1-0.md'],
    ['../..', '\\..', 'obituario-plan.md'],
  ])('%s %s → %s', (product, cycle, expected) => {
    expect(planFileName(named(product, cycle))).toBe(expected);
  });
});
