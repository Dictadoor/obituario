// @vitest-environment jsdom
/**
 * Obituario – the candlelit broadsheet UI, rendered in jsdom.
 * Services are fakes; the demo outcome is the real pipeline at a fixed date.
 */

import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App.js';
import { runDemo } from '../../src/app/demo/demoRepo.js';
import { repoFromSearch } from '../../src/app/deepLink.js';
import { AmbiguousZipRootError, type LocalFile, type Phase, type ScanOutcome, type ScanServices, type ZipRootChoice } from '../../src/app/types.js';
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
    expect(screen.getByRole('button', { name: 'Imprimir edición' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('es');
    expect(screen.getByText('Edición vespertina · 29 de noviembre de 2026')).toBeTruthy();
  });

  it('a stored choice wins over the browser preference', () => {
    const { storage } = memoryStorage({ 'obituario.locale': 'en' });
    renderApp(services(), ['es-ES'], storage);
    expect(screen.getByRole('button', { name: 'Print edition' })).toBeTruthy();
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

  it('puts each hidden file input right before its own label, so focus shows on the right label', () => {
    renderApp();
    for (const name of ['ZIP archive', 'Folder']) {
      const input = screen.getByLabelText(name);
      const next = input.nextElementSibling as HTMLLabelElement | null;
      expect(next?.tagName, name).toBe('LABEL');
      expect(next?.htmlFor, name).toBe(input.id);
    }
  });

  it('shows an inked, waiting press before any scan, with the controls before the sheet', () => {
    renderApp();
    expect(screen.getByText('The press is inked and waiting')).toBeTruthy();
    const main = screen.getByRole('main');
    const controls = main.querySelector('.cabinet');
    const sheet = main.querySelector('.stage');
    expect(controls && sheet && controls.compareDocumentPosition(sheet) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Demo, then ZIP and folder, all inside the controls.
    const print = screen.getByRole('button', { name: 'Print edition' });
    const demo = screen.getByRole('button', { name: 'Read the demo edition' });
    const zip = screen.getByLabelText('ZIP archive');
    for (const control of [print, demo, zip, screen.getByLabelText('Folder')]) expect(controls?.contains(control)).toBe(true);
    expect(print.compareDocumentPosition(demo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(demo.compareDocumentPosition(zip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps every illustration decorative and replaceable: empty alt, hidden, served from the decor folder', () => {
    renderApp();
    const images = Array.from(document.querySelectorAll('img'));
    expect(images.length).toBeGreaterThanOrEqual(7);
    for (const img of images) {
      expect(img.getAttribute('alt')).toBe('');
      expect(img.getAttribute('aria-hidden')).toBe('true');
      expect(img.getAttribute('src')).toMatch(/^\/decor\/[a-z-]+\.(svg|png|webp|jpe?g)$/);
    }
    expect(screen.queryAllByRole('img')).toHaveLength(0);
  });

  it('hides an illustration whose file is missing', () => {
    renderApp();
    const candle = document.querySelector('img.decor--candle') as HTMLImageElement;
    fireEvent.error(candle);
    expect(candle.hidden).toBe(true);
  });

  it('sets the press to work while a scan runs, then prints a fresh sheet', async () => {
    let resume: (outcome: ScanOutcome) => void = () => undefined;
    const demo = vi.fn(() => new Promise<ScanOutcome>(resolve => { resume = resolve; }));
    renderApp(services({ demo }));
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    const stage = document.querySelector('.stage__content') as HTMLElement;
    expect(stage.getAttribute('aria-busy')).toBe('true');
    // The live status is announced from outside the busy region, still on the sheet.
    const status = screen.getByRole('status');
    expect(status.closest('[aria-busy]')).toBeNull();
    expect(status.closest('.stage')).toBe(document.querySelector('.stage'));
    expect(document.querySelectorAll('[aria-busy]')).toHaveLength(1);
    expect(document.querySelector('.roller--turning')).toBeTruthy();
    expect(document.querySelector('.typeset')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByText('The press is inked and waiting')).toBeNull();

    await act(async () => resume(await runDemo(clock)));
    await screen.findByRole('heading', { name: 'Notices' });
    expect(stage.getAttribute('aria-busy')).toBe('false');
    expect(document.querySelector('.roller--turning')).toBeNull();
    expect(document.querySelector('.typeset')).toBeNull();
    const firstSheet = document.querySelector('.printed');
    expect(firstSheet).toBeTruthy();

    // A second scan prints a new sheet, so the reveal plays again.
    demo.mockImplementationOnce(async () => runDemo(clock));
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    await screen.findByRole('heading', { name: 'Notices' });
    expect(document.querySelector('.printed')).not.toBe(firstSheet);
  });

  it('labels the scan button "Imprimir edición" in Spanish', () => {
    renderApp(services(), ['es']);
    expect(screen.getByRole('button', { name: 'Imprimir edición' })).toBeTruthy();
    expect(screen.getByText('La imprenta está entintada y espera')).toBeTruthy();
  });

  it('disables submitting an empty URL', () => {
    renderApp();
    expect((screen.getByRole('button', { name: 'Print edition' }) as HTMLButtonElement).disabled).toBe(true);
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

    // CHANGED: only notice headings; the requirements section has its own level-3 heading.
    const titles = screen.getAllByRole('article').map(a => within(a).getByRole('heading', { level: 3 }).textContent);
    expect(titles).toHaveLength(13);
    // CHANGED (press redesign): the soonest upcoming end of life now leads the
    // edition, ahead of the status order. The rest keep the old order, which
    // started with openai text-davinci-003.
    expect(titles[0]).toBe('ubuntu 22.04');
    expect(titles[1]).toBe('openai text-davinci-003');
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
    // CHANGED: engines ">=18" at package.json:5 is a minimum, so it is listed under the
    // requirements, with its evidence, instead of on the Node.js 18 notice.
    expect(within(node).queryByText('package.json:5')).toBeNull();
    const requirements = screen.getByRole('region', { name: 'Requirements on record' });
    expect(within(requirements).getByRole('heading', { name: 'Node.js 18 or later' })).toBeTruthy();
    expect(within(requirements).getByText('package.json:5')).toBeTruthy();
    expect(within(requirements).getByText('· Version requirement', { exact: false })).toBeTruthy();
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

  it('leads with the soonest upcoming end of life, its countdown set as the headline before the name', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    await screen.findByRole('heading', { name: 'Notices' });
    const [first] = screen.getAllByRole('article');
    expect(first).toBe(screen.getByRole('article', { name: 'ubuntu 22.04 Container base image' }));
    expect(first?.classList.contains('notice--lead')).toBe(true);
    const lines = Array.from(first?.children ?? []).map(el => el.className);
    expect(lines.slice(0, 4)).toEqual(['notice__kicker', 'notice__status', 'notice__countdown notice__countdown--headline', 'notice__title']);
    expect(within(first as HTMLElement).getByText('Next end of life')).toBeTruthy();
    expect(within(first as HTMLElement).getByText('184 days remain')).toBeTruthy();
    expect(within(first as HTMLElement).getByText('Dockerfile:6')).toBeTruthy();
    expect(within(first as HTMLElement).getByRole('button', { name: 'Read the migration plan for ubuntu 22.04, Container base image' })).toBeTruthy();
    expect(document.querySelectorAll('.notice--lead')).toHaveLength(1);
  });

  it('stamps only expired versions, and keeps their countdown after the name', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    await screen.findByRole('heading', { name: 'Notices' });
    for (const article of screen.getAllByRole('article')) {
      const dead = article.classList.contains('status--dead');
      const headline = article.querySelector('.notice__countdown--headline');
      if (dead) expect(headline, article.getAttribute('aria-labelledby') ?? '').toBeNull();
      const order = Array.from(article.children).map(el => el.className.split(' ')[0]);
      if (dead) expect(order.indexOf('notice__title')).toBeLessThan(order.indexOf('notice__countdown'));
    }
    const node = screen.getByRole('article', { name: 'nodejs 18 Node.js runtime' });
    expect(node.classList.contains('status--dead')).toBe(true);
    expect(within(node).getByText('Died 578 days ago')).toBeTruthy();
  });

  it('separates Ubuntu standard security maintenance from Expanded Security Maintenance, citing the countdown source', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    await screen.findByRole('heading', { name: 'Notices' });
    const ubuntu = screen.getByRole('article', { name: 'ubuntu 22.04 Container base image' });
    const facts = Array.from(ubuntu.querySelectorAll('.notice__fact')).map(f => f.textContent);
    expect(facts).toEqual([
      'Declared atDockerfile:6',
      'Standard security maintenance endsJune 1, 2027',
      'Hardware and maintenance updates endedSeptember 30, 2024',
      'Expanded Security Maintenance (Ubuntu Pro) untilApril 21, 2032',
      'Sourceendoflife.date',
    ]);
    expect(within(ubuntu).getByText('184 days remain')).toBeTruthy();
    expect(within(ubuntu).getByText(/^The countdown runs to the end of standard security maintenance, as listed by endoflife\.date\./)).toBeTruthy();
    // Other products keep the generic labels.
    const python = screen.getByRole('article', { name: 'python 3.11 Python runtime' });
    expect(within(python).getByText('End of life')).toBeTruthy();
    expect(within(python).queryByText(/standard security maintenance/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Español' }));
    const es = screen.getByRole('article', { name: 'ubuntu 22.04 Imagen base de contenedor' });
    expect(within(es).getByText('Fin del mantenimiento de seguridad estándar')).toBeTruthy();
    expect(within(es).getByText('Mantenimiento de seguridad ampliado (Ubuntu Pro) hasta')).toBeTruthy();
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
    fireEvent.click(screen.getByRole('button', { name: 'Print edition' }));

    expect(github).toHaveBeenCalledWith('https://github.com/octo/hello', expect.any(Function));
    expect(screen.getByRole('status').textContent).toBe('Fetching the repository from GitHub…');
    // The phase is announced from a live region that no aria-busy ancestor holds back.
    expect(screen.getByRole('status').closest('[aria-busy="true"]')).toBeNull();
    expect(document.querySelector('[aria-busy="true"]')?.contains(screen.getByRole('status'))).toBe(false);
    expect((screen.getByRole('button', { name: 'Read the demo edition' }) as HTMLButtonElement).disabled).toBe(true);

    const demo = await runDemo(clock);
    await act(async () => {
      resume({ result: demo.result, source: { kind: 'github', owner: 'octo', repo: 'hello', ref: null, commitSha: SHA, files: 12 } });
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
    fireEvent.click(screen.getByRole('button', { name: 'Print edition' }));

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

describe('?repo= deep link', () => {
  const githubOutcome = async (): Promise<ScanOutcome> => ({
    result: (await runDemo(clock)).result,
    source: { kind: 'github', owner: 'Dictadoor', repo: 'obituario', ref: null, commitSha: SHA, files: 90 },
  });

  it('keeps an explicit commit SHA in the link, so a reload scans the same commit (audit regression)', async () => {
    const linked = `https://github.com/Dictadoor/obituario/tree/${SHA}`;
    const github = vi.fn(async (): Promise<ScanOutcome> => ({
      result: (await runDemo(clock)).result,
      source: { kind: 'github', owner: 'Dictadoor', repo: 'obituario', ref: SHA, commitSha: SHA, files: 90 },
    }));
    const replaceSearch = vi.fn();
    const first = render(<App services={services({ github })} now={() => NOW} languages={['en']} initialRepo={linked} replaceSearch={replaceSearch} />);
    await screen.findByText(/at commit/);
    expect(replaceSearch).toHaveBeenCalledWith(`?repo=Dictadoor/obituario/tree/${SHA}`);

    // "Reload": feed the rewritten query string back through the deep-link parser.
    first.unmount();
    const reloaded = repoFromSearch(replaceSearch.mock.calls[0]?.[0] as string);
    expect(reloaded).toBe(linked);
    render(<App services={services({ github })} now={() => NOW} languages={['en']} initialRepo={reloaded} replaceSearch={replaceSearch} />);
    await screen.findByText(/at commit/);
    expect(github.mock.calls.map(call => (call as unknown as [string])[0])).toEqual([linked, linked]);
  });

  it('keeps a branch name with slashes in the link', async () => {
    const github = vi.fn(async (): Promise<ScanOutcome> => ({
      result: (await runDemo(clock)).result,
      source: { kind: 'github', owner: 'octo', repo: 'hello', ref: 'feature/dark-mode', commitSha: SHA, files: 3 },
    }));
    const replaceSearch = vi.fn();
    render(<App services={services({ github })} now={() => NOW} languages={['en']} initialRepo="https://github.com/octo/hello/tree/feature/dark-mode" replaceSearch={replaceSearch} />);
    await screen.findByText(/at commit/);
    expect(replaceSearch).toHaveBeenCalledWith('?repo=octo/hello/tree/feature/dark-mode');
  });

  it('scans the linked repository on load, once even under StrictMode, and keeps the link', async () => {
    const github = vi.fn(async () => githubOutcome());
    const replaceSearch = vi.fn();
    render(
      <StrictMode>
        <App services={services({ github })} now={() => NOW} languages={['en']} initialRepo="https://github.com/Dictadoor/obituario" replaceSearch={replaceSearch} />
      </StrictMode>,
    );
    expect(await screen.findByText(`github.com/Dictadoor/obituario at commit ${SHA.slice(0, 7)}, 90 files read`)).toBeTruthy();
    expect(github).toHaveBeenCalledTimes(1);
    expect(github).toHaveBeenCalledWith('https://github.com/Dictadoor/obituario', expect.any(Function));
    expect((screen.getByLabelText('Public GitHub repository') as HTMLInputElement).value).toBe('https://github.com/Dictadoor/obituario');
    expect(replaceSearch).toHaveBeenCalledWith('?repo=Dictadoor/obituario');
  });

  it('does not scan anything without a deep link', () => {
    const github = vi.fn(async () => githubOutcome());
    renderApp(services({ github }));
    expect(github).not.toHaveBeenCalled();
  });

  it('shows the normal error for a deep link the URL parser rejects', async () => {
    const github = vi.fn(async () => { throw new InvalidGitHubUrlError(); });
    render(<App services={services({ github })} now={() => NOW} languages={['en']} initialRepo="javascript:alert(1)" />);
    expect((await screen.findByRole('alert')).textContent).toContain('not a public GitHub repository URL');
  });

  it('updates the link after a scan from the form too, but not for local sources', async () => {
    const replaceSearch = vi.fn();
    render(<App services={services({ github: vi.fn(async () => githubOutcome()) })} now={() => NOW} languages={['en']} replaceSearch={replaceSearch} />);
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    await screen.findByRole('heading', { name: 'Notices' });
    expect(replaceSearch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Public GitHub repository'), { target: { value: 'https://github.com/Dictadoor/obituario' } });
    fireEvent.click(screen.getByRole('button', { name: 'Print edition' }));
    await screen.findByText(/at commit/);
    expect(replaceSearch).toHaveBeenCalledWith('?repo=Dictadoor/obituario');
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

  it.each([
    ['Part of my repository: keep it', 'keep'],
    ['GitHub download folder: remove it', 'strip'],
  ] as const)('asks about an ambiguous top-level folder and rescans the same ZIP with "%s"', async (answer, choice) => {
    const zip = vi.fn(async (_file: LocalFile, _onPhase: (p: Phase) => void, root?: ZipRootChoice) => {
      if (root === undefined) throw new AmbiguousZipRootError('infra-prod');
      return runDemo(clock);
    });
    renderApp(services({ zip }));
    const file = new File(['PK'], 'infra.zip', { type: 'application/zip' });
    fireEvent.change(screen.getByLabelText('ZIP archive'), { target: { files: [file] } });

    const question = await screen.findByRole('region', { name: 'Is this folder part of your repository?' });
    expect(question.textContent).toContain('“infra-prod/”');
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(question));

    fireEvent.click(within(question).getByRole('button', { name: answer }));
    await screen.findByRole('heading', { name: 'Notices' });
    expect(zip).toHaveBeenCalledTimes(2);
    const second = zip.mock.calls[1] as unknown as [LocalFile, unknown, ZipRootChoice];
    expect(second[0].name).toBe('infra.zip');
    expect(second[2]).toBe(choice);
    expect(screen.queryByRole('region', { name: 'Is this folder part of your repository?' })).toBeNull();
  });

  it('asks the folder question in Spanish too', async () => {
    const zip = vi.fn(async () => { throw new AmbiguousZipRootError('infra-prod'); });
    renderApp(services({ zip }), ['es']);
    fireEvent.change(screen.getByLabelText('Archivo ZIP'), { target: { files: [new File(['PK'], 'a.zip')] } });
    const question = await screen.findByRole('region', { name: '¿Esta carpeta es parte de tu repositorio?' });
    expect(within(question).getByRole('button', { name: 'Parte de mi repositorio: conservarla' })).toBeTruthy();
    expect(question.textContent).toContain('«infra-prod/»');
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
      // CHANGED: no requirements either; requirements alone have their own state.
      result: { ...demoOutcome.result, findings: [], requirements: [], summary: { ...demoOutcome.result.summary, totalArtifacts: 0, byStatus: { dead: 0, critical: 0, endangered: 0, alive: 0, unknown: 0 } } },
    };
    renderApp(services({ demo: vi.fn(async () => empty) }));
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    // CHANGED (copy review): the empty state now says no evaluable versions were
    // found in the scanned files, and explains what Obituario reads.
    expect(await screen.findByText('We found no versions Obituario can evaluate in the scanned files.')).toBeTruthy();
    expect(screen.getByText(/^Obituario reads version declarations such as \.nvmrc/)).toBeTruthy();
    expect(screen.getByText('0 declarations examined')).toBeTruthy();
  });

  it('says so in Spanish too', async () => {
    const demoOutcome = await runDemo(clock);
    const empty: ScanOutcome = {
      source: { kind: 'folder', name: 'blank' },
      // CHANGED: no requirements either; requirements alone have their own state.
      result: { ...demoOutcome.result, findings: [], requirements: [], summary: { ...demoOutcome.result.summary, totalArtifacts: 0, byStatus: { dead: 0, critical: 0, endangered: 0, alive: 0, unknown: 0 } } },
    };
    renderApp(services({ demo: vi.fn(async () => empty) }), ['es']);
    fireEvent.click(screen.getByRole('button', { name: 'Leer la edición de demostración' }));
    expect(await screen.findByText('No encontramos versiones que Obituario pueda evaluar en los archivos analizados.')).toBeTruthy();
    expect(screen.getByText(/^Obituario lee declaraciones de versión como \.nvmrc/)).toBeTruthy();
  });

  /** A GitHub scan whose only evidence is a README minimum and a composer.json range. */
  async function requirementsOnly(): Promise<ScanOutcome> {
    const demoOutcome = await runDemo(clock);
    return {
      source: { kind: 'github', owner: 'octo', repo: 'clinic', ref: null, commitSha: 'a'.repeat(40), files: 2 },
      result: {
        ...demoOutcome.result,
        findings: [],
        summary: { ...demoOutcome.result.summary, totalArtifacts: 0, byStatus: { dead: 0, critical: 0, endangered: 0, alive: 0, unknown: 0 } },
        requirements: [
          {
            ecosystem: 'php', product: 'php', constraint: '>=8.0',
            locations: [
              { file: 'composer.json', line: 3, raw: '"php": ">=8.0"', evidence: 'requirement' },
              { file: 'README.md', line: 34, raw: 'PHP 8.0 o superior', evidence: 'documented' },
            ],
          },
          { ecosystem: 'database', product: 'mysql', constraint: '>=5.7', locations: [{ file: 'README.md', line: 35, raw: 'MySQL 5.7+', evidence: 'documented' }] },
        ],
      },
    };
  }

  it('says when only requirements were found, and lists each with its evidence, never as a notice', async () => {
    renderApp(services({ demo: vi.fn(requirementsOnly) }));
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    expect(await screen.findByText('Only version requirements were found')).toBeTruthy();
    expect(screen.queryByText('We found no versions Obituario can evaluate in the scanned files.')).toBeNull();
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    expect(screen.getByText('0 declarations examined · 2 requirements on record')).toBeTruthy();
    const section = screen.getByRole('region', { name: 'Requirements on record' });
    const php = within(section).getByRole('heading', { name: 'PHP 8.0 or later' }).closest('li') as HTMLElement;
    expect(within(php).getByText('PHP runtime')).toBeTruthy();
    expect(within(php).getByRole('link', { name: 'composer.json:3' }).getAttribute('href')).toBe(
      `https://github.com/octo/clinic/blob/${'a'.repeat(40)}/composer.json#L3`,
    );
    expect(within(php).getByText('· Version requirement', { exact: false })).toBeTruthy();
    expect(within(php).getByText('· Documented requirement', { exact: false })).toBeTruthy();
    expect(within(php).getByText('PHP 8.0 o superior')).toBeTruthy();
    expect(within(section).getByRole('heading', { name: 'MySQL 5.7 or later' })).toBeTruthy();
    expect(within(section).getByText('Database server')).toBeTruthy();
    // Requirements carry no status, countdown or plan.
    expect(within(section).queryByRole('button')).toBeNull();
    expect(within(section).queryByText(/Deceased|days remain|Died/)).toBeNull();
  });

  it('says the same in Spanish', async () => {
    renderApp(services({ demo: vi.fn(requirementsOnly) }), ['es']);
    fireEvent.click(screen.getByRole('button', { name: 'Leer la edición de demostración' }));
    expect(await screen.findByText('Solo encontramos requisitos de versión')).toBeTruthy();
    expect(screen.getByText('0 declaraciones examinadas · 2 requisitos registrados')).toBeTruthy();
    const section = screen.getByRole('region', { name: 'Requisitos registrados' });
    expect(within(section).getByRole('heading', { name: 'PHP 8.0 o posterior' })).toBeTruthy();
    expect(within(section).getByText('Servidor de base de datos')).toBeTruthy();
    expect(within(section).getAllByText('· Requisito documentado', { exact: false })).toHaveLength(2);
    expect(within(section).getByText('· Requisito de versión', { exact: false })).toBeTruthy();
  });

  it('says a completed scan found nothing past or near its end of life, in both languages', async () => {
    const demoOutcome = await runDemo(clock);
    const alive = demoOutcome.result.findings.filter(f => f.status === 'alive' || f.status === 'unknown');
    const platform = { ...alive[0]!, artifact: { ...alive[0]!.artifact, locations: [{ file: 'composer.json', line: 9, raw: '"php": "8.4.1"', evidence: 'platform' as const }] } };
    const calm: ScanOutcome = {
      source: { kind: 'folder', name: 'calm' },
      result: {
        ...demoOutcome.result,
        findings: [platform, ...alive.slice(1)],
        requirements: [],
        summary: { ...demoOutcome.result.summary, totalArtifacts: alive.length, byStatus: { dead: 0, critical: 0, endangered: 0, alive: 1, unknown: 1 } },
      },
    };
    const { unmount } = renderApp(services({ demo: vi.fn(async () => calm) }));
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    // CHANGED: one of these two findings is Unknown, so the all-clear is limited to the versions
    // with lifecycle data and the unknown one is disclosed. It never reads as supported.
    expect(await screen.findByText('Scan complete. No version with lifecycle data is past its end of life or reaches it within a year.')).toBeTruthy();
    expect(screen.getByText('Support status could not be confirmed for 1 version: no lifecycle data was found. It is marked Unknown.')).toBeTruthy();
    expect(screen.queryByText('Scan complete. No version checked is past its end of life or reaches it within a year.')).toBeNull();
    expect(screen.getByText('· Composer platform target', { exact: false })).toBeTruthy();
    expect(screen.queryByText('Only version requirements were found')).toBeNull();
    unmount();
    renderApp(services({ demo: vi.fn(async () => calm) }), ['es']);
    fireEvent.click(screen.getByRole('button', { name: 'Leer la edición de demostración' }));
    expect(await screen.findByText('Análisis completo. Ninguna versión con datos de ciclo de vida ha pasado su fin de vida ni lo alcanza en el próximo año.')).toBeTruthy();
    expect(screen.getByText('No se pudo confirmar el estado de soporte de 1 versión: no se encontraron datos de ciclo de vida. Está marcada como Desconocido.')).toBeTruthy();
    expect(screen.getByText('· Plataforma objetivo de Composer', { exact: false })).toBeTruthy();
  });

  it('gives the plain all-clear only when every version has lifecycle data', async () => {
    const demoOutcome = await runDemo(clock);
    const alive = demoOutcome.result.findings.filter(f => f.status === 'alive');
    const clear: ScanOutcome = {
      source: { kind: 'folder', name: 'clear' },
      result: { ...demoOutcome.result, findings: alive, requirements: [], summary: { ...demoOutcome.result.summary, totalArtifacts: alive.length, byStatus: { dead: 0, critical: 0, endangered: 0, alive: alive.length, unknown: 0 } } },
    };
    renderApp(services({ demo: vi.fn(async () => clear) }));
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    expect(await screen.findByText('Scan complete. No version checked is past its end of life or reaches it within a year.')).toBeTruthy();
    expect(screen.queryByText(/could not be confirmed/)).toBeNull();
  });

  it('says support could not be confirmed when every finding is Unknown, in both languages', async () => {
    const demoOutcome = await runDemo(clock);
    const unknown = demoOutcome.result.findings.filter(f => f.status === 'unknown');
    const blind: ScanOutcome = {
      source: { kind: 'folder', name: 'blind' },
      result: { ...demoOutcome.result, findings: unknown, requirements: [], summary: { ...demoOutcome.result.summary, totalArtifacts: unknown.length, byStatus: { dead: 0, critical: 0, endangered: 0, alive: 0, unknown: unknown.length } } },
    };
    const { unmount } = renderApp(services({ demo: vi.fn(async () => blind) }));
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    expect(await screen.findByText('Support status could not be confirmed')).toBeTruthy();
    expect(screen.getByText(/^No lifecycle data was found for any version checked, so none is reported as supported or as out of support\./)).toBeTruthy();
    expect(screen.queryByText(/^Scan complete\./)).toBeNull();
    // The unknown notices are still listed, with their file and line.
    expect(screen.getAllByRole('article')).toHaveLength(unknown.length);
    unmount();
    renderApp(services({ demo: vi.fn(async () => blind) }), ['es']);
    fireEvent.click(screen.getByRole('button', { name: 'Leer la edición de demostración' }));
    expect(await screen.findByText('No se pudo confirmar el estado de soporte')).toBeTruthy();
    expect(screen.getByText(/^No se encontraron datos de ciclo de vida para ninguna versión revisada/)).toBeTruthy();
  });

  it('keeps confirmed end-of-support notices and discloses the unknowns beside them', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Read the demo edition' }));
    await screen.findByRole('heading', { name: 'Notices' });
    // The demo has 7 deceased, 4 endangered, 1 alive and 1 unknown (actions/checkout 3).
    expect(screen.getByText('Support status could not be confirmed for 1 version: no lifecycle data was found. It is marked Unknown.')).toBeTruthy();
    expect(screen.queryByText(/^Scan complete\./)).toBeNull();
    expect(screen.getByRole('article', { name: 'nodejs 18 Node.js runtime' }).textContent).toContain('Deceased');
    expect(screen.getByRole('article', { name: 'actions/checkout 3 GitHub Actions' }).textContent).toContain('Unknown');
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
    // CHANGED (copy review): the plan now also asks to test on the successor, so it is named more than once.
    expect(within(dialog).getAllByText('nodejs24.x', { selector: 'strong' }).length).toBeGreaterThan(0);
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

  it('downloads the same Markdown as a .md file named after the finding', async () => {
    const blobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => { blobs.push(blob); return 'blob:obituario-test'; });
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    const clicked: Array<{ href: string; download: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.href, download: this.download });
    });

    const dialog = await openPlan('go 1.21', 'Go toolchain');
    const plan = screen.getByRole('dialog').querySelector('.plan__body')?.textContent ?? '';
    fireEvent.click(within(dialog).getByRole('button', { name: 'Download Markdown' }));

    expect(clicked).toEqual([{ href: 'blob:obituario-test', download: 'obituario-go-1.21.md' }]);
    expect(blobs[0]?.type).toBe('text/markdown;charset=utf-8');
    // jsdom's Blob has no .text(); its FileReader reads the same bytes.
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blobs[0] as Blob);
    });
    expect(text).toContain('### ⚰️ `go 1.21` is end-of-life');
    expect(text).toContain('**go 1.27**');
    expect(plan).toContain('go 1.27');
    expect(within(dialog).getByText('Downloaded as obituario-go-1.21.md')).toBeTruthy();
    // The link is removed again, and the object URL is released later.
    expect(document.querySelector('a[download]')).toBeNull();
    // Copy is still offered next to Download.
    expect(within(dialog).getByRole('button', { name: 'Copy as Markdown' })).toBeTruthy();
  });

  it('reports a failed download', async () => {
    Object.defineProperty(URL, 'createObjectURL', { value: () => { throw new Error('blocked'); }, configurable: true });
    const dialog = await openPlan('go 1.21', 'Go toolchain');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Download Markdown' }));
    expect(within(dialog).getByText('Download failed; use Copy as Markdown instead')).toBeTruthy();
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
