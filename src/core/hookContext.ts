/**
 * Obituario – Hook Context Serialiser
 * Produces the compact JSON string (≤ 512 chars) consumed by IDE PostFileSave hooks.
 */

import type { Finding } from './models.js';

export interface HookContextEntry {
  p: string;  // product
  c: string;  // cycle
  f: string;  // "file:line" of first location
}

export interface HookContextPayload {
  dead: number;
  critical: number;
  top: HookContextEntry[];
}

const MAX_HOOK_CONTEXT_BYTES = 512;
const TOP_N = 3;

/**
 * Serialises the top dead/critical findings into a compact JSON string.
 * Truncates `top` entries until the result fits within 512 chars.
 */
export function buildHookContext(findings: Finding[]): string {
  const deadFindings = findings.filter(f => f.status === 'dead');
  const criticalFindings = findings.filter(f => f.status === 'critical');

  const urgentFindings = [...deadFindings, ...criticalFindings].slice(0, TOP_N);

  const top: HookContextEntry[] = urgentFindings.map(f => {
    const loc = f.artifact.locations[0];
    return {
      p: f.artifact.product,
      c: f.artifact.cycle,
      f: loc ? `${loc.file}:${loc.line}` : 'unknown',
    };
  });

  const payload: HookContextPayload = {
    dead: deadFindings.length,
    critical: criticalFindings.length,
    top,
  };

  let json = JSON.stringify(payload);

  // Trim top entries until it fits
  while (json.length > MAX_HOOK_CONTEXT_BYTES && payload.top.length > 0) {
    payload.top.pop();
    json = JSON.stringify(payload);
  }

  // Last resort: empty top
  if (json.length > MAX_HOOK_CONTEXT_BYTES) {
    return JSON.stringify({ dead: payload.dead, critical: payload.critical, top: [] });
  }

  return json;
}
