/**
 * Obituario – real-browser smoke check (Phase B item B6, Phase C UI).
 *
 * Drives an installed Chrome or Edge with playwright-core (no browser download)
 * against a served production build, so the browser enforces CORS exactly as
 * it would on GitHub Pages. It never uses credentials.
 *
 *   node scripts/browser-smoke.mjs <app-url> [github-repo-url]
 *
 * Writes docs/evidence/browser-smoke.json and screenshots, and exits non-zero
 * if any check fails.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { chromium } from 'playwright-core';

const appUrl = process.argv[2];
const repoUrl = process.argv[3] ?? 'https://github.com/Dictadoor/obituario';
if (!appUrl) {
  console.error('Usage: node scripts/browser-smoke.mjs <app-url> [github-repo-url]');
  process.exit(2);
}

const candidates = [
  process.env.BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const executablePath = candidates.find(path => existsSync(path));
if (!executablePath) {
  console.error('No Chrome or Edge executable found. Set BROWSER_PATH.');
  process.exit(2);
}

/** Sets the ZIP file comment, as `git archive` does with the commit ID. fflate writes an empty one. */
function withZipComment(zip, comment) {
  const bytes = strToU8(comment);
  const out = new Uint8Array(zip.length + bytes.length);
  out.set(zip);
  new DataView(out.buffer).setUint16(zip.length - 22 + 20, bytes.length, true);
  out.set(bytes, zip.length);
  return out;
}

mkdirSync('docs/evidence', { recursive: true });
const report = { appUrl, repoUrl, browser: executablePath, startedAt: new Date().toISOString(), checks: [] };
const check = (name, ok, detail = {}) => report.checks.push({ name, ok: Boolean(ok), ...detail });

const browser = await chromium.launch({ executablePath, headless: true });
try {
  report.browserVersion = browser.version();

  // ── Demo edition, desktop width ─────────────────────────────
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('response', response => {
      if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${new URL(response.url()).pathname}`);
    });
    await page.goto(appUrl, { waitUntil: 'networkidle' });
    check('page title', (await page.title()).startsWith('Obituario'), { title: await page.title() });
    await page.getByRole('button', { name: 'Read the demo edition' }).click();
    await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 15000 });
    const notices = await page.getByRole('article').count();
    check('demo renders 13 notices', notices === 13, { notices });
    await page.getByRole('button', { name: 'Read the migration plan for nodejs 18, Node.js runtime' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    const planText = await dialog.innerText();
    check('plan names a supported successor, not the last patch', planText.includes('nodejs 26') && !planText.includes('18.20.8'));
    await page.screenshot({ path: 'docs/evidence/demo-dialog-1280.png' });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
    check('Escape closes the dialog', (await page.getByRole('dialog').count()) === 0);
    await page.getByRole('button', { name: 'Español' }).click();
    check('Spanish toggle', (await page.getByRole('heading', { name: 'Esquelas' }).count()) === 1);
    check('no console or page errors (demo)', errors.length === 0, { errors });
    await page.close();
  }

  // ── Demo edition at 320 px ─────────────────────────────────
  {
    const page = await browser.newPage({ viewport: { width: 320, height: 800 }, locale: 'es-ES' });
    await page.goto(appUrl, { waitUntil: 'networkidle' });
    check('Spanish detected from browser locale', (await page.getByRole('button', { name: 'Imprimir edición' }).count()) === 1);
    await page.getByRole('button', { name: 'Leer la edición de demostración' }).click();
    await page.getByRole('heading', { name: 'Esquelas' }).waitFor({ timeout: 15000 });
    const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    check('no horizontal scrolling at 320 px', widths.scroll <= widths.client, widths);
    await page.screenshot({ path: 'docs/evidence/demo-320-es.png', fullPage: false });
    await page.close();
  }

  // ── Migration plan: Copy as Markdown and Download Markdown ──
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', acceptDownloads: true });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(appUrl).origin });
    const page = await context.newPage();
    await page.goto(appUrl, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Read the demo edition' }).click();
    await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Read the migration plan for nodejs 18, Node.js runtime' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();

    await dialog.getByRole('button', { name: 'Copy as Markdown' }).click();
    await dialog.getByText('Copied to the clipboard').waitFor({ timeout: 5000 });
    const copied = await page.evaluate(() => navigator.clipboard.readText());

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      dialog.getByRole('button', { name: 'Download Markdown' }).click(),
    ]);
    const downloadedPath = await download.path();
    const downloaded = downloadedPath ? readFileSync(downloadedPath, 'utf8') : '';
    await dialog.getByText('Downloaded as obituario-nodejs-18.md').waitFor({ timeout: 5000 });

    check('Copy as Markdown puts the plan on the clipboard', copied.startsWith('### ⚰️ `nodejs 18` is end-of-life') && copied.includes('**nodejs 26**'), { copiedChars: copied.length });
    check('Download Markdown saves obituario-nodejs-18.md', download.suggestedFilename() === 'obituario-nodejs-18.md', { suggestedFilename: download.suggestedFilename() });
    // The Windows clipboard returns CRLF line endings on read; the file keeps the plan's LF.
    const clipboardLf = copied.replace(/\r\n/g, '\n');
    check('downloaded file has the same Markdown as the clipboard (line endings normalised)', downloaded === clipboardLf && downloaded.length > 0, {
      downloadedChars: downloaded.length,
      clipboardChars: copied.length,
      clipboardCrlf: copied.includes('\r\n'),
      downloadedCrlf: downloaded.includes('\r\n'),
    });
    await page.screenshot({ path: 'docs/evidence/plan-actions-1280.png' });
    await context.close();
  }

  // ── ZIP upload containing only .github/workflows/ci.yml (regression) ──
  {
    const zipPath = join(tmpdir(), `obituario-workflow-only-${process.pid}.zip`);
    const workflow = 'name: CI\non: push\njobs:\n  test:\n    runs-on: ubuntu-22.04\n    steps:\n      - uses: actions/checkout@v3\n';
    writeFileSync(zipPath, zipSync({ '.github/workflows/ci.yml': strToU8(workflow) }));
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
    await page.goto(appUrl, { waitUntil: 'networkidle' });
    await page.locator('input[type="file"][accept*=".zip"]').setInputFiles(zipPath);
    await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 30000 });
    const source = await page.locator('.notices__source').innerText();
    const ubuntu = page.getByRole('article', { name: 'ubuntu 22.04 GitHub Actions' });
    const ubuntuFound = (await ubuntu.count()) === 1;
    const location = ubuntuFound ? await ubuntu.locator('.notice__locations').innerText() : null;
    const notices = await page.getByRole('article').count();
    check('ZIP with only .github/workflows/ci.yml keeps the workflow path and finds its runner', ubuntuFound && location === '.github/workflows/ci.yml:5' && notices === 2, { source, notices, location });
    await page.screenshot({ path: 'docs/evidence/zip-workflow-only-1280.png' });
    await page.close();
    rmSync(zipPath, { force: true });
  }

  // ── ZIP whose top-level folder is part of the repository (audit regression) ──
  {
    const zipPath = join(tmpdir(), `obituario-infra-only-${process.pid}.zip`);
    writeFileSync(zipPath, zipSync({ 'infra/Dockerfile': strToU8('FROM node:18-alpine\nWORKDIR /app\n') }));
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
    await page.goto(appUrl, { waitUntil: 'networkidle' });
    await page.locator('input[type="file"][accept*=".zip"]').setInputFiles(zipPath);
    await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 30000 });
    const locations = await page.locator('.notice__locations').allInnerTexts();
    check('ZIP with only infra/Dockerfile reports infra/Dockerfile:1', locations.length === 1 && locations[0] === 'infra/Dockerfile:1', { locations });
    await page.close();
    rmSync(zipPath, { force: true });
  }

  // ── A real GitHub-generated archive keeps working (wrapper stripped) ──
  {
    const sha = 'e445536022e2147dcaeee0b5d8317bbfe839d1af';
    const archiveUrl = `${repoUrl}/archive/${sha}.zip`;
    const response = await fetch(archiveUrl, { redirect: 'follow' });
    const bytes = new Uint8Array(await response.arrayBuffer());
    const zipPath = join(tmpdir(), `obituario-github-archive-${process.pid}.zip`);
    writeFileSync(zipPath, bytes);
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
    await page.goto(appUrl, { waitUntil: 'networkidle' });
    await page.locator('input[type="file"][accept*=".zip"]').setInputFiles(zipPath);
    await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 60000 });
    const locations = (await page.locator('.notice__locations').allInnerTexts()).flatMap(t => t.split('\n'));
    const wrapped = locations.filter(l => /^obituario-/.test(l));
    check('real GitHub archive: wrapper stripped, repository paths kept', response.ok && wrapped.length === 0 &&
      // At e445536, actions/checkout@v4 is on line 20 of .github/workflows/ci.yml (git show e445536:.github/workflows/ci.yml).
      locations.includes('tests/fixtures/sample-repo/.nvmrc:1') && locations.includes('.github/workflows/ci.yml:20'), {
      archiveUrl, status: response.status, bytes: bytes.length, notices: await page.getByRole('article').count(), wrapped, sample: locations.slice(0, 4),
    });
    await page.close();
    rmSync(zipPath, { force: true });
  }

  // ── QA audit, finding 4: a local git archive keeps infra-prod/ after the user answers ──
  {
    // What `git archive --format=zip HEAD` writes for a repository whose only
    // top-level folder is infra-prod/: no prefix, and the commit SHA as the ZIP comment.
    const zipPath = join(tmpdir(), `obituario-infra-prod-${process.pid}.zip`);
    writeFileSync(zipPath, withZipComment(zipSync({ 'infra-prod/Dockerfile': strToU8('FROM node:18-alpine\n') }), 'e445536022e2147dcaeee0b5d8317bbfe839d1af'));
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
    await page.goto(appUrl, { waitUntil: 'networkidle' });
    await page.locator('input[type="file"][accept*=".zip"]').setInputFiles(zipPath);
    const question = page.getByRole('region', { name: 'Is this folder part of your repository?' });
    await question.waitFor({ timeout: 30000 });
    const asked = await question.innerText();
    await question.getByRole('button', { name: 'Part of my repository: keep it' }).click();
    await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 30000 });
    const locations = await page.locator('.notice__locations').allInnerTexts();
    check('local git archive ZIP: asks about infra-prod/, and "keep" reports infra-prod/Dockerfile:1',
      asked.includes('“infra-prod/”') && locations.length === 1 && locations[0] === 'infra-prod/Dockerfile:1', { asked, locations });
    await page.close();
    rmSync(zipPath, { force: true });
  }

  // ── QA audit, finding 4: a real GitHub branch download is unwrapped after the user answers ──
  {
    const archiveUrl = `${repoUrl}/archive/refs/heads/main.zip`;
    const response = await fetch(archiveUrl, { redirect: 'follow' });
    const bytes = new Uint8Array(await response.arrayBuffer());
    const zipPath = join(tmpdir(), `obituario-branch-archive-${process.pid}.zip`);
    writeFileSync(zipPath, bytes);
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
    await page.goto(appUrl, { waitUntil: 'networkidle' });
    await page.locator('input[type="file"][accept*=".zip"]').setInputFiles(zipPath);
    const question = page.getByRole('region', { name: 'Is this folder part of your repository?' });
    await question.waitFor({ timeout: 30000 });
    const asked = await question.innerText();
    await question.getByRole('button', { name: 'GitHub download folder: remove it' }).click();
    await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 60000 });
    const locations = (await page.locator('.notice__locations').allInnerTexts()).flatMap(t => t.split('\n'));
    const wrapped = locations.filter(l => /^obituario-main\//.test(l));
    check('real GitHub branch download: asks about obituario-main/, and "remove" keeps repository paths',
      response.ok && asked.includes('“obituario-main/”') && wrapped.length === 0 && locations.includes('tests/fixtures/sample-repo/.nvmrc:1'), {
        archiveUrl, status: response.status, bytes: bytes.length, asked, wrapped, sample: locations.slice(0, 4),
      });
    await page.close();
    rmSync(zipPath, { force: true });
  }

  // ── QA audit, finding 1: the public Docker tutorial reports Node.js 18 at Dockerfile:8 ──
  {
    const sha = '2fc666a7bcdcf7b80624926413bdc2013849e728';
    const link = `${appUrl}?repo=docker/getting-started/tree/${sha}`;
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
    await page.goto(link, { waitUntil: 'domcontentloaded' });
    const outcome = await Promise.race([
      page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 120000 }).then(() => 'notices'),
      page.getByRole('alert').waitFor({ timeout: 120000 }).then(() => 'alert'),
    ]);
    const source = outcome === 'notices' ? await page.locator('.notices__source').innerText() : await page.getByRole('alert').innerText();
    const node = page.getByRole('article', { name: 'nodejs 18 Container base image' });
    const found = outcome === 'notices' && (await node.count()) === 1;
    const location = found ? await node.locator('.notice__locations').innerText() : null;
    const href = found ? await node.locator('.notice__locations a').first().getAttribute('href') : null;
    const status = found ? await node.locator('.notice__status').innerText() : null;
    const countdown = found ? await node.locator('.notice__countdown').innerText() : null;
    // Its GitHub Actions pins have no lifecycle data: they must be disclosed, never read as supported.
    const verdicts = outcome === 'notices' ? await page.locator('.notices__verdict').allInnerTexts() : [];
    const unknown = outcome === 'notices' ? await page.locator('article.status--unknown').count() : null;
    await page.screenshot({ path: 'docs/evidence/docker-tutorial-1280.png' });
    check('docker/getting-started@2fc666a: Node.js 18 at Dockerfile:8, linked to that line at that commit, unknowns disclosed',
      found && location === 'Dockerfile:8' && href === `https://github.com/docker/getting-started/blob/${sha}/Dockerfile#L8` && source.includes('at commit 2fc666a') &&
      status?.includes('DECEASED') && unknown !== null && unknown > 0 &&
      JSON.stringify(verdicts) === JSON.stringify([`Support status could not be confirmed for ${unknown} versions: no lifecycle data was found. They are marked Unknown.`]), {
        link, source, location, href, status, countdown, unknown, verdicts, notices: await page.getByRole('article').count(),
      });
    await page.close();
  }

  // ── Requirements: evilnapsis/bookmedik states PHP and its database only in its README ──
  {
    // At this commit composer.json has no require.php; README.md lines 34–35, under
    // "## 🛠 Requisitos e Instalación", say "PHP 8.0 o superior" and
    // "MySQL 5.7+ / MariaDB 10.2+". Both are minimums: requirements, never notices.
    const sha = '715799d6226d6083b4b66a6bcd938c6cf8460345';
    const results = {};
    for (const locale of ['en-US', 'es-ES']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale });
      await page.goto(`${appUrl}?repo=evilnapsis/bookmedik/tree/${sha}`, { waitUntil: 'domcontentloaded' });
      const outcome = await Promise.race([
        page.locator('.notices').waitFor({ timeout: 120000 }).then(() => 'notices'),
        page.getByRole('alert').waitFor({ timeout: 120000 }).then(() => 'alert'),
      ]);
      if (outcome !== 'notices') {
        results[locale] = { alert: await page.getByRole('alert').innerText() };
        await page.close();
        continue;
      }
      results[locale] = {
        verdict: await page.locator('.notices__empty-title').allInnerTexts(),
        source: await page.locator('.notices__source').innerText(),
        count: await page.locator('.notices__count').innerText(),
        notices: await page.getByRole('article').count(),
        requirements: await page.locator('.requirement').evaluateAll(items => items.map(item => ({
          name: item.querySelector('.requirement__name')?.textContent ?? '',
          kind: item.querySelector('.requirement__kind')?.textContent ?? '',
          evidence: [...item.querySelectorAll('.requirement__evidence > li')].map(li => ({
            at: li.querySelector('code')?.textContent ?? '',
            href: li.querySelector('a')?.getAttribute('href') ?? null,
            label: (li.querySelector('.evidence')?.textContent ?? '').replace(/^\s*·\s*/, ''),
            raw: li.querySelector('q')?.textContent ?? '',
          })),
        }))),
      };
      if (locale === 'en-US') await page.screenshot({ path: 'docs/evidence/bookmedik-requirements-1280.png', fullPage: true });
      await page.close();
    }
    const en = results['en-US'];
    const es = results['es-ES'];
    const line = n => `https://github.com/evilnapsis/bookmedik/blob/${sha}/README.md#L${n}`;
    const shape = r => r?.requirements?.map(q => [q.name, q.evidence.map(e => `${e.at} ${e.label} ${e.href}`).join(' ; ')]);
    check('evilnapsis/bookmedik@715799d: PHP 8.0+, MySQL 5.7+ and MariaDB 10.2+ as documented README requirements, never notices',
      en?.notices === 0 &&
      JSON.stringify(en?.verdict) === JSON.stringify(['Only version requirements were found']) &&
      JSON.stringify(shape(en)) === JSON.stringify([
        ['MariaDB 10.2 or later', `README.md:35 Documented requirement ${line(35)}`],
        ['MySQL 5.7 or later', `README.md:35 Documented requirement ${line(35)}`],
        ['PHP 8.0 or later', `README.md:34 Documented requirement ${line(34)}`],
      ]) &&
      en.requirements[2].evidence[0].raw.includes('PHP 8.0 o superior') &&
      en.source.includes('at commit 715799d') &&
      JSON.stringify(es?.verdict) === JSON.stringify(['Solo encontramos requisitos de versión']) &&
      JSON.stringify(es?.requirements?.map(q => q.name)) === JSON.stringify(['MariaDB 10.2 o posterior', 'MySQL 5.7 o posterior', 'PHP 8.0 o posterior']),
      results);
  }

  // ── npm lifecycle: Patitas Vet resolves Vite 7.3.1 in package-lock.json ──
  {
    // CHANGED: this used to check the "no evaluable versions" empty state. Patitas Vet's
    // package-lock.json resolves vite to 7.3.1 (line 3679), declared as "^7.3.1" at
    // package.json:29, so Vite's supported-versions policy now classifies it. React and the
    // other direct dependencies have no reliable lifecycle data, and nothing declares Node.js.
    const sha = 'ac8c8eed5e720c8382ced57438585c0ca5cc5ce8';
    const results = {};
    for (const locale of ['en-US', 'es-ES']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale });
      await page.goto(`${appUrl}?repo=Dictadoor/veterinaria-patitas-vet/tree/${sha}`, { waitUntil: 'domcontentloaded' });
      await page.locator('.notices').waitFor({ timeout: 120000 });
      const vite = page.locator('article.notice', { has: page.locator('.notice__title', { hasText: /^vite 7\.3\.1$/ }) });
      const found = (await vite.count()) === 1;
      results[locale] = {
        source: await page.locator('.notices__source').innerText(),
        tally: await page.locator('.tally__item').allInnerTexts(),
        articles: await page.locator('article.notice .notice__title').allInnerTexts(),
        vite: found ? {
          status: await vite.locator('.notice__status').innerText(),
          support: await vite.locator('.notice__countdown').innerText(),
          locations: await vite.locator('.notice__locations li').allInnerTexts(),
          hrefs: await vite.locator('.notice__locations a').evaluateAll(a => a.map(x => x.getAttribute('href'))),
          source: await vite.locator('a[href="https://vite.dev/releases"]').count(),
        } : null,
        unconfirmed: await page.locator('.unconfirmed__name').allInnerTexts(),
        node: await page.locator('.unconfirmed__node').allInnerTexts(),
      };
      if (locale === 'en-US') await page.screenshot({ path: 'docs/evidence/patitas-vet-npm-1280.png', fullPage: true });
      await page.close();
    }
    const en = results['en-US'];
    const es = results['es-ES'];
    const blob = (path, line) => `https://github.com/Dictadoor/veterinaria-patitas-vet/blob/${sha}/${path}#L${line}`;
    check('Patitas Vet: Vite 7.3.1 in the main report, supported under its policy, from package-lock.json:3679 and package.json:29',
      en.vite !== null && JSON.stringify(en.articles) === JSON.stringify(['vite 7.3.1']) &&
      en.vite.status === '✦ Alive' && en.vite.support === 'Supported: important fixes and security patches' &&
      JSON.stringify(en.vite.hrefs) === JSON.stringify([blob('package-lock.json', 3679), blob('package.json', 29)]) &&
      en.vite.locations[0]?.includes('Resolved in lockfile') && en.vite.locations[1]?.includes('Version requirement') &&
      en.vite.source === 1 && en.tally.some(t => /^✦\s*1\s*Alive$/.test(t.replace(/\n/g, ' '))) &&
      en.source.includes(`at commit ${sha.slice(0, 7)}`) &&
      es.vite?.support === 'Con soporte: correcciones importantes y parches de seguridad', results);
    check('Patitas Vet: React support stays unconfirmed and the installed Node.js version stays unknown, in English and Spanish',
      en.unconfirmed.includes('react 19.2.4') && en.unconfirmed.length === 14 && !en.unconfirmed.some(n => n.startsWith('vite ')) &&
      !en.articles.some(t => t.startsWith('react') || t.startsWith('nodejs')) &&
      JSON.stringify(en.node) === JSON.stringify(['Node.js runtime: the installed version is unknown. No scanned file declares the Node.js version this project runs on.']) &&
      es.unconfirmed.includes('react 19.2.4') && es.node[0]?.startsWith('Entorno Node.js: la versión instalada es desconocida.'),
      { en: { unconfirmed: en.unconfirmed, node: en.node }, es: { node: es.node } });
  }

  // ── Copy review: the Ubuntu plan names its real deadline and keeps ESM apart ──
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
    await page.goto(appUrl, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Read the demo edition' }).click();
    await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 15000 });
    const notice = page.getByRole('article', { name: 'ubuntu 22.04 Container base image' });
    const countdown = await notice.locator('.notice__countdown').innerText();
    const basis = await notice.locator('.notice__basis').innerText();
    await notice.getByRole('button', { name: /^Read the migration plan/ }).click();
    const plan = await page.getByRole('dialog').locator('.plan__body').innerText();
    const days = /^(\d+) days remain$/.exec(countdown)?.[1];
    check('Ubuntu 22.04 plan: migrate before 2027-06-01, same day count as the countdown, ESM kept separate',
      days !== undefined && plan.includes(`(${days} days remain)`) && plan.includes('before 2027-06-01') &&
      !/within (the next )?365 days/.test(plan) && plan.includes('Expanded Security Maintenance (ESM)') &&
      basis.includes('as listed by endoflife.date'), { countdown, basis, plan });
    await page.screenshot({ path: 'docs/evidence/ubuntu-plan-1280.png' });
    await page.close();
  }

  // ── A commit-SHA deep link survives a reload (audit regression) ──
  {
    const sha = 'e445536022e2147dcaeee0b5d8317bbfe839d1af';
    const slug = repoUrl.replace(/^https:\/\/github\.com\//, '');
    const link = `${appUrl}?repo=${slug}/tree/${sha}`;
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
    const readSource = async () => {
      await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 120000 });
      return page.locator('.notices__source').innerText();
    };
    await page.goto(link, { waitUntil: 'domcontentloaded' });
    const first = await readSource();
    const urlAfterScan = page.url();
    await page.reload({ waitUntil: 'domcontentloaded' });
    const second = await readSource();
    const urlAfterReload = page.url();
    const pinned = (text) => text.includes(`at commit ${sha.slice(0, 7)}`);
    check('SHA deep link scans that commit, keeps /tree/<sha> in the URL, and a reload scans the same commit',
      pinned(first) && pinned(second) && urlAfterScan.endsWith(`/tree/${sha}`) && urlAfterReload.endsWith(`/tree/${sha}`), {
        link, first, second, urlAfterScan, urlAfterReload,
      });
    await page.close();
  }

  // ── ?repo= deep link scans on load, with no clicks ──
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
    const deepLink = `${appUrl}?repo=${repoUrl.replace(/^https:\/\/github\.com\//, '')}`;
    const started = Date.now();
    await page.goto(deepLink, { waitUntil: 'domcontentloaded' });
    const outcome = await Promise.race([
      page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 120000 }).then(() => 'notices'),
      page.getByRole('alert').waitFor({ timeout: 120000 }).then(() => 'alert'),
    ]);
    const source = outcome === 'notices' ? await page.locator('.notices__source').innerText() : await page.getByRole('alert').innerText();
    const field = await page.getByLabel('Public GitHub repository').inputValue();
    const url = page.url();
    check('?repo= deep link scans the repository without any click', outcome === 'notices' && /^github\.com\/.+ at commit [0-9a-f]{7}/.test(source), {
      deepLink, elapsedMs: Date.now() - started, source, field, url,
    });
    await page.close();
  }

  // ── Live public GitHub repository through the tree transport ──
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
    const hosts = new Map();
    const failed = [];
    const errors = [];
    page.on('request', request => {
      const host = new URL(request.url()).host;
      hosts.set(host, (hosts.get(host) ?? 0) + 1);
      const auth = request.headers()['authorization'];
      if (auth) failed.push({ url: 'redacted', reason: 'authorization header sent' });
    });
    page.on('requestfailed', request => failed.push({ host: new URL(request.url()).host, reason: request.failure()?.errorText }));
    page.on('pageerror', error => errors.push(String(error)));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    // endoflife.date answers 404 for products or cycles it does not track; that is how
    // the app learns a finding is "unknown", and Chrome logs each one to the console.
    const notFound = [];
    page.on('response', response => {
      if (response.status() >= 400) {
        const url = new URL(response.url());
        notFound.push({ status: response.status(), host: url.host, path: url.pathname });
      }
    });

    await page.goto(appUrl, { waitUntil: 'networkidle' });
    await page.getByLabel('Public GitHub repository').fill(repoUrl);
    const started = Date.now();
    await page.getByRole('button', { name: 'Print edition' }).click();
    const outcome = await Promise.race([
      page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 120000 }).then(() => 'notices'),
      page.getByRole('alert').waitFor({ timeout: 120000 }).then(() => 'alert'),
    ]);
    const elapsedMs = Date.now() - started;
    const alertText = outcome === 'alert' ? await page.getByRole('alert').innerText() : null;
    const sourceText = outcome === 'notices' ? await page.locator('.notices__source').innerText() : null;
    const notices = outcome === 'notices' ? await page.getByRole('article').count() : 0;
    const firstLineLink = outcome === 'notices'
      ? await page.locator('.notice__locations a').first().getAttribute('href')
      : null;
    await page.screenshot({ path: 'docs/evidence/github-scan-1280.png' });

    const hostCounts = Object.fromEntries([...hosts.entries()].sort());
    check('GitHub scan completed in the browser', outcome === 'notices', { elapsedMs, alertText, sourceText, notices });
    check('line links are pinned to a commit SHA', /\/blob\/[0-9a-f]{40}\//.test(firstLineLink ?? ''), { firstLineLink });
    check('contacted api.github.com, raw.githubusercontent.com and endoflife.date', ['api.github.com', 'raw.githubusercontent.com', 'endoflife.date'].every(h => hosts.has(h)), { hostCounts });
    check('never contacted codeload.github.com', !hosts.has('codeload.github.com'));
    check('no failed requests and no Authorization header', failed.length === 0, { failed });
    const expected404 = notFound.filter(r => r.status === 404 && r.host === 'endoflife.date');
    const unexpectedStatus = notFound.filter(r => !(r.status === 404 && r.host === 'endoflife.date'));
    const resourceLogs = errors.filter(e => /Failed to load resource: .*status of 404/.test(e));
    const otherErrors = errors.filter(e => !/Failed to load resource: .*status of 404/.test(e));
    check('every HTTP error is an endoflife.date 404 for an untracked product', unexpectedStatus.length === 0, {
      expected404: expected404.map(r => r.path),
      unexpectedStatus,
    });
    check('no console or page errors beyond those 404 logs (GitHub)', otherErrors.length === 0 && resourceLogs.length <= expected404.length, {
      resourceLogs: resourceLogs.length,
      otherErrors,
    });
    await page.close();
  }
} finally {
  await browser.close();
}

report.finishedAt = new Date().toISOString();
report.passed = report.checks.every(c => c.ok);
writeFileSync('docs/evidence/browser-smoke.json', `${JSON.stringify(report, null, 2)}\n`);
for (const c of report.checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`);
process.exit(report.passed ? 0 : 1);
