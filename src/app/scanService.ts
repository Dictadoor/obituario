/**
 * Obituario – the browser's scan services.
 *
 * GitHub repositories use the tree transport (GitHubTreeLoader), the only one
 * a browser can read: measured on 2026-11-29, api.github.com and
 * raw.githubusercontent.com answer with `Access-Control-Allow-Origin: *`, and
 * codeload.github.com (the zipball target) does not. endoflife.date also
 * answers with `Access-Control-Allow-Origin: *`.
 */

import { loadGitHubTree } from '../adapters/GitHubTreeLoader.js';
import type { FetchLike } from '../adapters/githubHttp.js';
import { FetchHttpClient } from '../adapters/FetchHttpClient.js';
import { SystemClock } from '../adapters/SystemClock.js';
import { parseGitHubUrl } from '../core/githubUrl.js';
import { scanRepo } from '../core/orchestrator.js';
import type { Clock, FileReader, HttpClient } from '../core/ports.js';
import { folderReader, zipReader } from './browserReaders.js';
import { runDemo } from './demo/demoRepo.js';
import type { Phase, ScanOutcome, ScanServices, SourceInfo } from './types.js';

export interface ScanServiceDeps {
  fetch?: FetchLike;
  http?: HttpClient;
  clock?: Clock;
}

export function createScanServices(deps: ScanServiceDeps = {}): ScanServices {
  const http = deps.http ?? new FetchHttpClient();
  const clock = deps.clock ?? new SystemClock();
  const treeOptions = deps.fetch === undefined ? {} : { fetch: deps.fetch };

  const scan = async (fileReader: FileReader, source: SourceInfo, onPhase: (p: Phase) => void): Promise<ScanOutcome> => {
    onPhase('consulting');
    const result = await scanRepo({ fileReader, httpClient: http, clock });
    return { result, source };
  };

  return {
    async github(url, onPhase) {
      // Parse first so an invalid URL fails before any request is made.
      const repo = parseGitHubUrl(url);
      onPhase('fetching');
      const loaded = await loadGitHubTree(repo, treeOptions);
      return scan(
        loaded.reader,
        { kind: 'github', owner: repo.owner, repo: repo.repo, ref: repo.ref, commitSha: loaded.commitSha, files: loaded.files },
        onPhase,
      );
    },
    async zip(file, onPhase, root) {
      onPhase('reading');
      const reader = await zipReader(file, undefined, root);
      return scan(reader, { kind: 'zip', name: file.name }, onPhase);
    },
    async folder(files, onPhase) {
      onPhase('reading');
      const { reader, name } = folderReader(files);
      return scan(reader, { kind: 'folder', name }, onPhase);
    },
    demo() {
      return runDemo(clock);
    },
  };
}
