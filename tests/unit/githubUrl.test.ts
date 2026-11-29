/**
 * Obituario – parseGitHubUrl (FR-01): strict acceptance, safe rejection,
 * and no echo of the input in error messages.
 */

import { describe, it, expect } from 'vitest';
import { InvalidGitHubUrlError, parseGitHubUrl } from '../../src/core/githubUrl.js';

describe('parseGitHubUrl – accepted forms', () => {
  const accepted: Array<[string, { owner: string; repo: string; ref: string | null }]> = [
    ['https://github.com/octo/hello', { owner: 'octo', repo: 'hello', ref: null }],
    ['https://github.com/octo/hello/', { owner: 'octo', repo: 'hello', ref: null }],
    ['https://github.com/octo/hello.git', { owner: 'octo', repo: 'hello', ref: null }],
    ['github.com/octo/hello', { owner: 'octo', repo: 'hello', ref: null }],
    ['  https://github.com/octo/hello  ', { owner: 'octo', repo: 'hello', ref: null }],
    ['https://www.github.com/octo/hello', { owner: 'octo', repo: 'hello', ref: null }],
    ['HTTPS://GITHUB.COM/octo/hello', { owner: 'octo', repo: 'hello', ref: null }],
    ['https://github.com/octo/hello?tab=readme#top', { owner: 'octo', repo: 'hello', ref: null }],
    ['https://github.com/octo/.github', { owner: 'octo', repo: '.github', ref: null }],
    ['https://github.com/octo/hello/tree/main', { owner: 'octo', repo: 'hello', ref: 'main' }],
    ['https://github.com/octo/hello/tree/feature/x-y', { owner: 'octo', repo: 'hello', ref: 'feature/x-y' }],
    ['https://github.com/octo/hello/tree/v1.2.3', { owner: 'octo', repo: 'hello', ref: 'v1.2.3' }],
    ['https://github.com/octo/hello/tree/a..b', { owner: 'octo', repo: 'hello', ref: 'a..b' }],
  ];

  it.each(accepted)('parses %s', (input, expected) => {
    expect(parseGitHubUrl(input)).toEqual(expected);
  });
});

describe('parseGitHubUrl – rejected forms', () => {
  const rejected = [
    '',
    '   ',
    'http://github.com/octo/hello',
    'ssh://git@github.com/octo/hello.git',
    'git@github.com:octo/hello.git',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'https://gitlab.com/octo/hello',
    'https://github.com.evil.example/octo/hello',
    'https://evil.example/github.com/octo/hello',
    'https://github.com:8443/octo/hello',
    'https://github.com/octo',
    'https://github.com/',
    'https://github.com/octo/hello/issues/1',
    'https://github.com/octo/hello/blob/main/README.md',
    'https://github.com/octo/hello/tree',
    'https://github.com/-bad/hello',
    `https://github.com/${'a'.repeat(40)}/hello`,
    'https://github.com/octo/hello world',
    'https://github.com/octo/hello/tree/a%5Cb',
    'https://github.com/octo/hello/tree/main%3Fx',
    'https://github.com/octo/hello/tree/topic.lock',
    `https://github.com/octo/hello/tree/${'a'.repeat(250)}`,
    `https://github.com/octo/${'r'.repeat(400)}`,
  ];

  it.each(rejected)('rejects %j', input => {
    expect(() => parseGitHubUrl(input)).toThrow(InvalidGitHubUrlError);
  });

  it('rejects embedded credentials without echoing them', () => {
    const inputs = [
      'https://ghp_abc123SECRET@github.com/octo/hello',
      'https://user:ghp_abc123SECRET@github.com/octo/hello',
    ];
    for (const input of inputs) {
      let message = '';
      try {
        parseGitHubUrl(input);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message.length, 'must throw').toBeGreaterThan(0);
      expect(message).not.toContain('ghp_abc123SECRET');
      expect(message).not.toContain('github.com/octo');
    }
  });

  it('uses a typed error with a stable name', () => {
    try {
      parseGitHubUrl('nope://x');
      expect.unreachable('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidGitHubUrlError);
      expect((error as Error).name).toBe('InvalidGitHubUrlError');
    }
  });
});
