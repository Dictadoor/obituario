// @vitest-environment jsdom
/**
 * Obituario – the candlelit broadsheet UI, rendered in jsdom.
 * Services are fakes; the demo outcome is the real pipeline at a fixed date.
 */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App.js';
import { runDemo } from '../../src/app/demo/demoRepo.js';
import type { LocalFile, Phase, ScanOutcome, ScanServices } from '../../src/app/types.js';
import { ArchiveError } from '../../src/core/archiveLimits.js';
import { InvalidGitHubUrlError } from '../../src/core/githubUrl.js';

const NOW = new Date('2026-11-29T12:00:00Z');
const clock = { now: () => NOW };
const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';

function memoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    storage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } as Storage,
  };
}

function services(overrides: Partial<ScanServices> = {}): ScanServices {
  return {
    github: vi.fn(async () => runDemo(clock)),
    zip: vi.fn(async () => runDemo(clock)),
    folder: vi.fn(async () => runDemo(clock)),
    demo: vi.fn(async () => runDemo(clock)),
    ...overrides,
  };
}

function renderApp(svc: ScanServices = services(), languages: readonly string[] = ['en-US'], storage?: Storage) {
  return render(<App services={svc} now={() => NOW} languages={languages} storage={storage} />);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('language', () => {
  it('starts in Spanish when the browser prefers Spanish', () => {
    renderApp(services(), ['es-MX', 'en']);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Obituario');
    expect(screen.getByRole('button', { name: 'Leer los presagios' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('es');
    expect(screen.getByText('Edición vespertina · 29 de noviembre de 2026')).toBeTruthy();
  });

  it('a stored choice wins over the browser preference', () => {
    const { storage } = memoryStorage({ 'obituario.locale': 'en' });
    renderApp(services(), ['es-ES'], storage);
    expect(screen.getByRole('button', { name: 'Read the omens' })).toBeTruthy();
  });

  it('the toggle switches language, marks the pressed button and stores the choice', () => {
    const { storage, store } = memoryStorage();
    renderApp(services(), ['en-US'], storage);
    const spanish = screen.getByRole('button', { name: 'Español' });
    expect(spanish.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(spanish);
    expect(screen.getByRole('button', { name: 'Español' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('group', { name: 'Idioma' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('es');
    expect(store.get('obituario.locale')).toBe('es');
  });
});

describe('structure and accessibility basics', () => {
  it('has a skip link, landmarks, labelled controls and a polite status region', () => {
    renderApp();
    expect(screen.getByRole('link', { name: 'Skip to the notices' }).getAttribute('href')).toBe('#main');
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByRole('contentinfo')).toBeTruthy();
    expect(screen.getByLabelText('Public GitHub repository')).toBeTruthy();
    expect(screen.getByLabelText('ZIP archive')).toBeTruthy();
    expect(screen.getByLabelText('Folder').hasAttribute('webkitdirectory')).toBe(true);
    expect(screen.getByRole('status').getAttribute('aria-live')).toBe('polite');
  });

  it('disables submitting an empty URL', () => {
    renderApp();
    expect((screen.getByRole('button', { name: 'Read the omens' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('reading the demo edition', () => {
  it('renders the tally, sorted notices and moves focus to the results', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    const heading = await screen.findByRole('heading', { name: 'Notices' });
    await waitFor(() => expect(document.activeElement).toBe(heading));

    const tally = screen.getByRole('list', { name: 'Notices by status' });
    expect(within(tally).getAllByRole('listitem').map(li => li.textContent)).toEqual([
      '✝7Deceased', '⌛0Critical', '☾4Endangered', '?1Unknown', '✦1Alive',
    ]);

    const titles = screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent);
    expect(titles).toHaveLength(13);
    expect(titles[0]).toBe('openai text-davinci-003');
    expect(titles[11]).toBe('actions/checkout 3');
    expect(titles[12]).toBe('aws-lambda python3.12');
    expect(screen.getByText('Demo edition: haunted-storefront. Lifecycle data recorded on November 29, 2026.')).toBeTruthy();
  });

  it('shows countdowns, dates, support state, sources and file:line on each notice', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    await screen.findByRole('heading', { name: 'Notices' });

    const davinci = screen.getByRole('article', { name: 'openai text-davinci-003 AI model' });
    expect(within(davinci).getByText('Died 1060 days ago')).toBeTruthy();
    expect(within(davinci).getByText('src/oracle.ts:2')).toBeTruthy();
    expect(within(davinci).getByRole('link', { name: 'platform.openai.com' })).toBeTruthy();

    const lambda = screen.getByRole('article', { name: 'aws-lambda nodejs18.x AWS Lambda runtime' });
    expect(within(lambda).getByText('275 days remain')).toBeTruthy();
    expect(within(lambda).getByText('Active support ended')).toBeTruthy();
    expect(within(lambda).getByText('September 1, 2025')).toBeTruthy();
    expect(within(lambda).getByRole('link', { name: 'docs.aws.amazon.com' }).getAttribute('href')).toBe(
      'https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html',
    );

    const checkout = screen.getByRole('article', { name: 'actions/checkout 3 GitHub Actions' });
    expect(within(checkout).getByText('No lifecycle data found')).toBeTruthy();
    expect(within(checkout).queryByText('End of life')).toBeNull();

    const node = screen.getByRole('article', { name: 'nodejs 18 Node.js runtime' });
    expect(within(node).getByText('.nvmrc:1')).toBeTruthy();
    expect(within(node).getByText('package.json:5')).toBeTruthy();
    // Local and demo sources have no links to lines.
    expect(within(node).queryByRole('link', { name: '.nvmrc:1' })).toBeNull();
  });

  it('gives each notice and plan button a unique accessible name, even for the same runtime', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    await screen.findByRole('heading', { name: 'Notices' });
    // "nodejs 18" is declared both as the Node.js runtime and as a container base image.
    expect(screen.getByRole('article', { name: 'nodejs 18 Container base image' })).toBeTruthy();
    const names = (role: string) => screen.getAllByRole(role).map(el => el.getAttribute('aria-label') ?? el.textContent);
    const plans = screen.getAllByRole('button', { name: /^Read the migration plan for / }).map(b => b.getAttribute('aria-label'));
    expect(new Set(plans).size).toBe(plans.length);
    expect(plans).toHaveLength(13);
    expect(names('article')).toHaveLength(13);
  });

  it('every status label is text plus a glyph, never colour alone', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    await screen.findByRole('heading', { name: 'Notices' });
    for (const article of screen.getAllByRole('article')) {
      const status = article.querySelector('.notice__status')?.textContent ?? '';
      expect(status).toMatch(/^[✝⌛☾?✦] (Deceased|Critical|Endangered|Unknown|Alive)$/);
    }
  });

  it('the notices translate to Spanish in place', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    await screen.findByRole('heading', { name: 'Notices' });
    fireEvent.click(screen.getByRole('button', { name: 'Español' }));
    expect(screen.getByRole('heading', { name: 'Esquelas' })).toBeTruthy();
    const dotnet = screen.getByRole('article', { name: 'dotnet 8 Entorno .NET' });
    expect(within(dotnet).getByText('Falleció hace 19 días')).toBeTruthy();
    expect(within(dotnet).getByText('10 de noviembre de 2026')).toBeTruthy();
  });

  it('"Read another repository" returns to the empty form', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    await screen.findByRole('heading', { name: 'Notices' });
    fireEvent.click(screen.getByRole('button', { name: 'Read another repository' }));
    expect(screen.queryByRole('heading', { name: 'Notices' })).toBeNull();
  });
});

describe('reading a GitHub repository', () => {
  it('passes the URL, shows the live phase, then links each line to GitHub at the commit', async () => {
    let resume: (outcome: ScanOutcome) => void = () => undefined;
    const github = vi.fn((_url: string, onPhase: (p: Phase) => void) => {
      onPhase('fetching');
      return new Promise<ScanOutcome>(resolve => { resume = resolve; });
    });
    renderApp(services({ github }));

    fireEvent.change(screen.getByLabelText('Public GitHub repository'), { target: { value: '  https://github.com/octo/hello  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Read the omens' }));

    expect(github).toHaveBeenCalledWith('https://github.com/octo/hello', expect.any(Function));
    expect(screen.getByRole('status').textContent).toBe('Fetching the repository from GitHub…');
    expect((screen.getByRole('button', { name: 'Read the demo edition' }) as HTMLButtonElement).disabled).toBe(true);

    const demo = await runDemo(clock);
    await act(async () => {
      resume({ result: demo.result, source: { kind: 'github', owner: 'octo', repo: 'hello', commitSha: SHA, files: 12 } });
    });

    await screen.findByRole('heading', { name: 'Notices' });
    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.getByText(`github.com/octo/hello at commit ${SHA.slice(0, 7)}, 12 files read`)).toBeTruthy();
    const link = screen.getByRole('link', { name: '.nvmrc:1' });
    expect(link.getAttribute('href')).toBe(`https://github.com/octo/hello/blob/${SHA}/.nvmrc#L1`);
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('shows a translated message, focuses it, and never shows the raw error text', async () => {
    const github = vi.fn(async () => {
      throw new ArchiveError('rate-limited', 'raw text with ghp_SECRET', { resetAt: '2026-11-29T21:00:00.000Z' });
    });
    renderApp(services({ github }));
    fireEvent.change(screen.getByLabelText('Public GitHub repository'), { target: { value: 'https://github.com/octo/hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Read the omens' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('hourly limit');
    expect(alert.textContent).not.toContain('ghp_SECRET');
    await waitFor(() => expect(document.activeElement).toBe(alert));

    fireEvent.click(screen.getByRole('button', { name: 'Español' }));
    expect(screen.getByRole('alert').textContent).toContain('límite horario');
  });

  it('explains an invalid URL', async () => {
    const github = vi.fn(async () => { throw new InvalidGitHubUrlError(); });
    renderApp(services({ github }));
    fireEvent.change(screen.getByLabelText('Public GitHub repository'), { target: { value: 'https://gitlab.com/o/r' } });
    fireEvent.submit(screen.getByLabelText('Public GitHub repository').closest('form') as HTMLFormElement);
    expect((await screen.findByRole('alert')).textContent).toContain('not a public GitHub repository URL');
  });

});

describe('local files', () => {
  it('passes a picked ZIP to the zip service', async () => {
    const zip = vi.fn(async () => runDemo(clock));
    renderApp(services({ zip }));
    const file = new File(['PK'], 'repo.zip', { type: 'application/zip' });
    fireEvent.change(screen.getByLabelText('ZIP archive'), { target: { files: [file] } });
    await screen.findByRole('heading', { name: 'Notices' });
    expect((zip.mock.calls[0] as unknown as [LocalFile])[0].name).toBe('repo.zip');
  });

  it('passes every picked folder file to the folder service', async () => {
    const folder = vi.fn(async () => runDemo(clock));
    renderApp(services({ folder }));
    const files = [new File(['18'], '.nvmrc'), new File(['go 1.21'], 'go.mod')];
    fireEvent.change(screen.getByLabelText('Folder'), { target: { files } });
    await screen.findByRole('heading', { name: 'Notices' });
    expect((folder.mock.calls[0] as unknown as [LocalFile[]])[0]).toHaveLength(2);
  });

  it('ignores an empty pick', () => {
    const zip = vi.fn(async () => runDemo(clock));
    const folder = vi.fn(async () => runDemo(clock));
    renderApp(services({ zip, folder }));
    fireEvent.change(screen.getByLabelText('ZIP archive'), { target: { files: [] } });
    fireEvent.change(screen.getByLabelText('Folder'), { target: { files: [] } });
    expect(zip).not.toHaveBeenCalled();
    expect(folder).not.toHaveBeenCalled();
  });

  it('says so when a repository has no declarations', async () => {
    const demoOutcome = await runDemo(clock);
    const empty: ScanOutcome = {
      source: { kind: 'folder', name: 'blank' },
      result: { ...demoOutcome.result, findings: [], summary: { ...demoOutcome.result.summary, totalArtifacts: 0, byStatus: { dead: 0, critical: 0, endangered: 0, alive: 0, unknown: 0 } } },
    };
    renderApp(services({ demo: vi.fn(async () => empty) }));
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    expect(await screen.findByText('No runtime, image, workflow or model declarations were found.')).toBeTruthy();
    expect(screen.getByText('0 declarations examined')).toBeTruthy();
  });
});

describe('migration dialog', () => {
  async function openPlan(name: string, kind: string) {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    await screen.findByRole('heading', { name: 'Notices' });
    fireEvent.click(screen.getByRole('button', { name: `Read the migration plan for ${name}, ${kind}` }));
    return screen.getByRole('dialog', { name: `Migration plan: ${name}` });
  }

  it('opens with the EARS plan, naming the supported successor and citing the source', async () => {
    const dialog = await openPlan('aws-lambda nodejs18.x', 'AWS Lambda runtime');
    expect(within(dialog).getByText('nodejs24.x', { selector: 'strong' })).toBeTruthy();
    expect(dialog.textContent).toContain('SHALL');
    expect(within(dialog).getByRole('link', { name: 'https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html' })).toBeTruthy();
    expect(within(dialog).getByText('Requirements in EARS notation, written in English.')).toBeTruthy();
    expect(dialog.querySelector('.plan__body')?.getAttribute('lang')).toBe('en');
  });

  it('never offers the newest patch of the retired cycle', async () => {
    const dialog = await openPlan('nodejs 18', 'Node.js runtime');
    expect(dialog.textContent).toContain('nodejs 26');
    expect(dialog.textContent).not.toContain('18.20.8');
  });

  it('copies the Markdown and reports success', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const dialog = await openPlan('go 1.21', 'Go toolchain');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy as Markdown' }));
    expect(await within(dialog).findByText('Copied to the clipboard')).toBeTruthy();
    expect((writeText.mock.calls[0] as unknown as [string])[0]).toContain('### ⚰️ `go 1.21` is end-of-life');
  });

  it('reports a failed copy', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('denied'); } }, configurable: true });
    const dialog = await openPlan('go 1.21', 'Go toolchain');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy as Markdown' }));
    expect(await within(dialog).findByText('Copy failed; select the text instead')).toBeTruthy();
  });

  it('closes with the Close button', async () => {
    const dialog = await openPlan('go 1.21', 'Go toolchain');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('closes when the browser closes it (Escape fires "close")', async () => {
    const dialog = await openPlan('go 1.21', 'Go toolchain');
    act(() => {
      dialog.dispatchEvent(new Event('close'));
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
