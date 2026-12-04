// @vitest-environment jsdom
/**
 * Obituario – npm lifecycle results on the printed edition: Vite in the main
 * tally and as a card, support-unconfirmed packages as a compact list, and
 * the unknown Node.js runtime. The scan is real (scanRepo over the Patitas Vet
 * fixture) with the recorded Vite release list; nothing touches the network.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { App } from '../../src/app/App.js';
import { runDemo } from '../../src/app/demo/demoRepo.js';
import type { ScanOutcome, ScanServices } from '../../src/app/types.js';
import { NodeFileReader } from '../../src/adapters/NodeFileReader.js';
import { scanRepo } from '../../src/core/orchestrator.js';
import type { Clock, HttpClient } from '../../src/core/ports.js';

const clock: Clock = { now: () => new Date('2026-12-04T12:00:00Z') };
const SHA = 'ac8c8eed5e720c8382ced57438585c0ca5cc5ce8';
const VERSIONS = (JSON.parse(readFileSync(resolve('tests/fixtures/npm/vite-versions.recorded.json'), 'utf8')) as { versions: string[] }).versions;
// jsdom gives no file: URL for this module, so fixtures resolve from the project root.
const PATITAS = resolve('tests/fixtures/npm/patitas-vet');

const registry = (ok = true): HttpClient => ({
  async get(url) {
    if (ok && url === 'https://registry.npmjs.org/vite') {
      return { ok: true, status: 200, json: async () => ({ versions: Object.fromEntries(VERSIONS.map(v => [v, {}])) }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  },
});

async function patitas(ok = true): Promise<ScanOutcome> {
  const result = await scanRepo({ fileReader: new NodeFileReader(PATITAS), httpClient: registry(ok), clock });
  return { result, source: { kind: 'github', owner: 'Dictadoor', repo: 'veterinaria-patitas-vet', ref: null, commitSha: SHA, files: 6 } };
}

function services(github: () => Promise<ScanOutcome>): ScanServices {
  return { github: vi.fn(github), zip: vi.fn(github), folder: vi.fn(github), demo: vi.fn(async () => runDemo(clock)) };
}

async function scan(github: () => Promise<ScanOutcome>, languages: readonly string[] = ['en-US']) {
  render(<App services={services(github)} now={() => new Date('2026-12-04T12:00:00Z')} languages={languages} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'https://github.com/Dictadoor/veterinaria-patitas-vet' } });
  fireEvent.click(screen.getByRole('button', { name: languages[0] === 'es' ? 'Imprimir edición' : 'Print edition' }));
  await screen.findByRole('heading', { name: languages[0] === 'es' ? 'Esquelas' : 'Notices' });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('npm lifecycle on the printed edition', () => {
  it('shows Vite 7.3.1 as an Alive card with its policy tier, source link and no countdown', async () => {
    await scan(() => patitas());
    const tally = screen.getByRole('list', { name: 'Notices by status' });
    expect(within(tally).getAllByRole('listitem').map(li => li.textContent)).toEqual(['✝0Deceased', '⌛0Critical', '☾0Endangered', '?0Unknown', '✦1Alive']);
    expect(screen.getByText('1 declaration examined')).toBeTruthy();

    const card = screen.getByRole('article', { name: 'vite 7.3.1 npm package' });
    expect(within(card).getByText('Alive', { exact: false })).toBeTruthy();
    expect(within(card).getByText('Supported: important fixes and security patches')).toBeTruthy();
    expect(within(card).getByText(/^Classified by Vite's supported-versions policy for the 7\.3 release line/)).toBeTruthy();
    expect(within(card).queryByText(/days remain|Died|End of life/)).toBeNull();
    expect(within(card).getByText('Release line').nextElementSibling?.textContent).toBe('7.3');
    expect(within(card).getByRole('link', { name: 'vite.dev' }).getAttribute('href')).toBe('https://vite.dev/releases');
    expect(within(card).getByRole('link', { name: 'package-lock.json:334' }).getAttribute('href')).toBe(
      `https://github.com/Dictadoor/veterinaria-patitas-vet/blob/${SHA}/package-lock.json#L334`,
    );
    expect(within(card).getByText('· Resolved in lockfile', { exact: false })).toBeTruthy();
    expect(within(card).getByRole('link', { name: 'package.json:29' })).toBeTruthy();
    expect(within(card).getByText('· Version requirement', { exact: false })).toBeTruthy();
    // Not counting down, so it is never the lead story.
    expect(document.querySelector('.notice--lead')).toBeNull();
  });

  it('lists React and the other packages compactly as support unconfirmed, and the Node.js runtime as unknown', async () => {
    await scan(() => patitas());
    const section = screen.getByRole('region', { name: 'Support unconfirmed' });
    expect(within(section).getByText(/^No reliable lifecycle data is available for these packages/)).toBeTruthy();
    const items = within(section).getAllByRole('listitem');
    expect(items).toHaveLength(14);
    const react = items.find(li => li.querySelector('.unconfirmed__name')?.textContent === 'react 19.2.4') as HTMLElement;
    expect(react).toBeTruthy();
    expect(within(react).getByRole('link', { name: 'package.json:13' })).toBeTruthy();
    expect(within(react).getByText('"react": "^19.2.0"')).toBeTruthy();
    // Compact: no status, countdown or plan for these.
    expect(within(section).queryByRole('button')).toBeNull();
    expect(within(section).queryByRole('article')).toBeNull();
    expect(within(section).getByText('Node.js runtime: the installed version is unknown. No scanned file declares the Node.js version this project runs on.')).toBeTruthy();
    expect(screen.queryByRole('article', { name: /react/ })).toBeNull();
    expect(screen.getByText('Scan complete. No version with lifecycle data is past its end of life or reaches it within a year.')).toBeTruthy();
    expect(screen.getByText('Support is unconfirmed for 14 npm packages: no reliable lifecycle data.')).toBeTruthy();
  });

  it('says the same in Spanish', async () => {
    await scan(() => patitas(), ['es']);
    const card = screen.getByRole('article', { name: 'vite 7.3.1 Paquete npm' });
    expect(within(card).getByText('Con soporte: correcciones importantes y parches de seguridad')).toBeTruthy();
    expect(within(card).getByText('Línea de versiones')).toBeTruthy();
    expect(within(card).getByText('· Versión resuelta en el lockfile', { exact: false })).toBeTruthy();
    const section = screen.getByRole('region', { name: 'Soporte sin confirmar' });
    expect(within(section).getAllByRole('listitem')).toHaveLength(14);
    expect(within(section).getByText(/^Entorno Node\.js: la versión instalada es desconocida\./)).toBeTruthy();
    expect(screen.getByText('El soporte de 14 paquetes npm no está confirmado: no hay datos fiables de ciclo de vida.')).toBeTruthy();
  });

  it('keeps Vite in the main report as Unknown when the registry cannot be read', async () => {
    await scan(() => patitas(false));
    const card = screen.getByRole('article', { name: 'vite 7.3.1 npm package' });
    expect(within(card).getByText('No lifecycle data found')).toBeTruthy();
    expect(screen.getByText('Support status could not be confirmed')).toBeTruthy();
  });
});
