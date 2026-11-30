/**
 * .NET version scanner.
 * Detects: *.csproj TargetFramework(s), global.json sdk.version,
 *          Directory.Build.props TargetFramework(s).
 */

import type { FileEntry } from '../ports.js';
import type { Artifact, Location } from '../models.js';
import { dotnetCycle } from '../dotnetCycle.js';

const DECODER = new TextDecoder();

/**
 * Maps a TFM to an endoflife.date cycle: "net8.0" and "net8.0-windows" → "8",
 * "netcoreapp3.1" → "3.1". netstandard is a spec, not a runtime, so it keeps its
 * own product and is reported as unknown.
 */
function tfmToCycle(tfm: string): { product: string; cycle: string } | null {
  const net = tfm.match(/^net(\d+\.\d+)(?:-[a-z0-9.]+)?$/i);
  if (net && net[1]) {
    const cycle = dotnetCycle(net[1]);
    return cycle === null ? null : { product: 'dotnet', cycle };
  }

  const core = tfm.match(/^netcoreapp(\d+\.\d+)$/i);
  if (core && core[1]) {
    const cycle = dotnetCycle(core[1]);
    return cycle === null ? null : { product: 'dotnet', cycle };
  }

  const std = tfm.match(/^netstandard(\d+\.\d+)$/i);
  if (std && std[1]) return { product: 'dotnet-standard', cycle: std[1] };

  return null;
}

export async function dotnetScanner(files: FileEntry[]): Promise<Artifact[]> {
  const artifacts: Artifact[] = [];

  for (const file of files) {
    const name = file.path.split('/').pop() ?? '';
    const text = DECODER.decode(await file.read());

    // *.csproj and Directory.Build.props: XML with <TargetFramework> or <TargetFrameworks>
    if (name.endsWith('.csproj') || name === 'Directory.Build.props') {
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        // <TargetFramework>net8.0</TargetFramework>
        const single = line.match(/<TargetFramework[^s]?>([^<]+)<\/TargetFramework>/i);
        if (single && single[1]) {
          const parsed = tfmToCycle(single[1].trim());
          if (parsed) {
            artifacts.push({
              ecosystem: 'dotnet',
              product: parsed.product,
              cycle: parsed.cycle,
              locations: [{ file: file.path, line: i + 1, raw: line.trim() }],
            });
          }
        }
        // <TargetFrameworks>net8.0;net7.0</TargetFrameworks>
        const multi = line.match(/<TargetFrameworks>([^<]+)<\/TargetFrameworks>/i);
        if (multi && multi[1]) {
          for (const tfm of multi[1].split(';')) {
            const parsed = tfmToCycle(tfm.trim());
            if (parsed) {
              artifacts.push({
                ecosystem: 'dotnet',
                product: parsed.product,
                cycle: parsed.cycle,
                locations: [{ file: file.path, line: i + 1, raw: line.trim() }],
              });
            }
          }
        }
      }
      continue;
    }

    // global.json: { "sdk": { "version": "8.0.100" } }
    if (name === 'global.json') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        continue;
      }
      if (typeof parsed === 'object' && parsed !== null) {
        const sdk = (parsed as Record<string, unknown>)['sdk'];
        if (typeof sdk === 'object' && sdk !== null) {
          const version = (sdk as Record<string, unknown>)['version'];
          if (typeof version === 'string') {
            // "8.0.100" → cycle "8"; "3.1.426" → cycle "3.1"
            const cycle = dotnetCycle(version);
            if (cycle !== null) {
              const lines = text.split('\n');
              const lineIdx = lines.findIndex(l => l.includes('"version"'));
              const loc: Location = {
                file: file.path,
                line: lineIdx >= 0 ? lineIdx + 1 : 1,
                raw: version,
              };
              artifacts.push({ ecosystem: 'dotnet', product: 'dotnet', cycle, locations: [loc] });
            }
          }
        }
      }
    }
  }

  return artifacts;
}
