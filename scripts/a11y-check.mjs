/**
 * Obituario – accessibility check in a real browser (Phase E, 17.3).
 *
 *   node scripts/a11y-check.mjs <app-url>
 *
 * Runs axe-core (WCAG 2.0/2.1/2.2 A and AA rules plus best practices) on the
 * main screen, the scan results and the migration dialog, at 1280 px and
 * 320 px. Then drives the page with the keyboard only: skip link, tab order,
 * visible focus, the demo, focus on results, the dialog's focus trap, Escape,
 * and focus returning to the opener. Writes docs/evidence/a11y.json and exits
 * non-zero if any check fails.
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { chromium } from 'playwright-core';

/**
 * A ZIP shaped like a local `git archive` of a repository whose only folder is
 * infra-prod/: the commit SHA as the ZIP comment. The app asks about the folder.
 */
function ambiguousZip() {
  const zip = zipSync({ 'infra-prod/Dockerfile': strToU8('FROM node:18-alpine\n') });
  const comment = strToU8('e445536022e2147dcaeee0b5d8317bbfe839d1af');
  const out = new Uint8Array(zip.length + comment.length);
  out.set(zip);
  new DataView(out.buffer).setUint16(zip.length - 2, comment.length, true);
  out.set(comment, zip.length);
  const path = join(tmpdir(), `obituario-a11y-${process.pid}.zip`);
  writeFileSync(path, out);
  return path;
}
const QUESTION = 'Is this folder part of your repository?';

const appUrl = process.argv[2];
if (!appUrl) {
  console.error('Usage: node scripts/a11y-check.mjs <app-url>');
  process.exit(2);
}
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const executablePath = [
  process.env.BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean).find(path => existsSync(path));
if (!executablePath) {
  console.error('No Chrome or Edge executable found. Set BROWSER_PATH.');
  process.exit(2);
}

const report = { appUrl, startedAt: new Date().toISOString(), checks: [] };
// Details go under their own key: focus records carry a `name` field of their own.
const check = (name, ok, detail = {}) => report.checks.push({ name, ok: Boolean(ok), detail });

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function axe(page, label) {
  await page.addScriptTag({ path: axePath });
  const result = await page.evaluate(async tags => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] });
    return {
      passes: r.passes.length,
      violations: r.violations.map(v => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.slice(0, 5).map(n => ({ target: n.target.join(' '), summary: n.failureSummary })),
      })),
    };
  }, AXE_TAGS);
  check(`axe: ${label} has no violations`, result.violations.length === 0, result);
}

/** What has focus, and whether a visible focus indicator is drawn on it or on the label it styles. */
async function focused(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { tag: 'body' };
    const ring = node => {
      const s = getComputedStyle(node);
      return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2;
    };
    // A ring on a clipped 1 px element (a visually hidden input) cannot be seen.
    const box = el.getBoundingClientRect();
    const visible = box.width > 2 && box.height > 2;
    let indicator = visible && ring(el);
    // A visually hidden file input shows its focus on its visible <label>.
    let shownOn = null;
    if (!indicator && el.id) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (label && ring(label)) {
        indicator = true;
        shownOn = label.textContent.trim();
      }
    }
    const name = el.getAttribute('aria-label') || el.labels?.[0]?.textContent?.trim() || el.textContent.trim().slice(0, 60);
    return { tag: el.tagName.toLowerCase(), type: el.getAttribute('type'), name, indicator, shownOn, inDialog: Boolean(el.closest('dialog')) };
  });
}

const zipPath = ambiguousZip();
const browser = await chromium.launch({ executablePath, headless: true });
try {
  report.browserVersion = browser.version();

  for (const width of [1280, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, locale: 'en-US' });
    await page.goto(appUrl, { waitUntil: 'networkidle' });
    await axe(page, `main screen at ${width} px`);
    // The question shown for a ZIP whose single top-level folder may be GitHub's wrapper.
    await page.locator('input[type="file"][accept*=".zip"]').setInputFiles(zipPath);
    await page.getByRole('region', { name: QUESTION }).waitFor({ timeout: 15000 });
    await axe(page, `ZIP folder question at ${width} px`);
    if (width === 320) {
      const w = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      check('no horizontal scrolling with the ZIP folder question at 320 px', w.scroll <= w.client, w);
    }
    await page.getByRole('button', { name: 'Read the demo edition' }).click();
    await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 15000 });
    await axe(page, `scan results at ${width} px`);
    const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    if (width === 320) check('no horizontal scrolling with results at 320 px', widths.scroll <= widths.client, widths);
    await page.getByRole('button', { name: 'Read the migration plan for nodejs 18, Node.js runtime' }).click();
    await page.getByRole('dialog').waitFor();
    await axe(page, `migration dialog at ${width} px`);
    if (width === 320) {
      const fits = await page.evaluate(() => {
        const box = document.querySelector('dialog').getBoundingClientRect();
        return { left: box.left, right: box.right, viewport: window.innerWidth };
      });
      check('migration dialog fits inside 320 px', fits.left >= 0 && fits.right <= fits.viewport, fits);
    }
    await page.close();
  }

  // ── First screen at 1280 × 800 ────────────────────────────────
  // The demo action must be reachable without scrolling on a common laptop
  // screen, and the live scan status must sit outside the aria-busy region so
  // screen readers announce it while the press runs.
  for (const locale of ['en-US', 'es-ES']) {
    const fold = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale });
    await fold.goto(appUrl, { waitUntil: 'networkidle' });
    const layout = await fold.evaluate(() => {
      const demo = document.querySelector('.intake__demo .button')?.getBoundingClientRect();
      const status = document.querySelector('.status-line[role="status"]');
      return {
        demoBottom: demo ? Math.round(demo.bottom) : null,
        viewportHeight: window.innerHeight,
        statusFound: Boolean(status),
        statusInsideBusy: Boolean(status?.closest('[aria-busy]')),
        statusInsideStage: Boolean(status?.closest('.stage')),
      };
    });
    check(`demo action visible without scrolling at 1280 × 800 (${locale})`,
      layout.demoBottom !== null && layout.demoBottom <= layout.viewportHeight, layout);
    if (locale === 'en-US') {
      check('live scan status sits outside every aria-busy region',
        layout.statusFound && !layout.statusInsideBusy && layout.statusInsideStage, layout);
    }
    await fold.close();
  }

  // ── Keyboard only ─────────────────────────────────────────────
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
  await page.goto(appUrl, { waitUntil: 'networkidle' });

  await page.keyboard.press('Tab');
  const first = await focused(page);
  check('first Tab focuses the skip link, with a visible focus ring', first.name === 'Skip to the notices' && first.indicator, first);
  await page.keyboard.press('Enter');
  const afterSkip = await page.evaluate(() => document.activeElement?.id);
  check('skip link moves focus to the main content', afterSkip === 'main', { afterSkip });

  // Walk the whole page once and record each stop.
  await page.goto(appUrl, { waitUntil: 'networkidle' });
  const stops = [];
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Tab');
    const f = await focused(page);
    if (f.tag === 'body') break;
    stops.push(f);
    if (stops.length > 1 && f.name === stops[0].name) break;
  }
  const names = stops.map(s => s.name);
  // The press layout: nameplate language toggle, then the type case from top to bottom
  // (repository, Print edition, demo, then ZIP and folder). Print edition is disabled while
  // the field is empty, so it is not a tab stop here.
  const expectedOrder = ['Skip to the notices', 'English', 'Español', 'Public GitHub repository', 'Read the demo edition', 'ZIP archive', 'Folder'];
  const positions = expectedOrder.map(n => names.indexOf(n));
  check('tab order follows the visual order', positions.every(p => p >= 0) && positions.every((p, i) => i === 0 || p > positions[i - 1]), { names });
  const withoutRing = stops.filter(s => !s.indicator).map(s => s.name);
  check('every focus stop shows a visible focus indicator', withoutRing.length === 0, { withoutRing });
  const zip = stops.find(s => s.name === 'ZIP archive');
  const folder = stops.find(s => s.name === 'Folder');
  check('the hidden file inputs show focus on their own label', zip?.shownOn === 'ZIP archive' && folder?.shownOn === 'Folder', { zip, folder });

  // Run the demo with the keyboard.
  await page.getByRole('button', { name: 'Read the demo edition' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(100);
  const onResults = await page.evaluate(() => document.activeElement?.textContent?.trim());
  check('after a scan, focus moves to the Notices heading', onResults === 'Notices', { onResults });

  // Open a plan with the keyboard.
  const opener = page.getByRole('button', { name: 'Read the migration plan for nodejs 18, Node.js runtime' });
  await opener.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').waitFor();
  const inDialog = await focused(page);
  check('opening the plan moves focus into the dialog', inDialog.inDialog, inDialog);

  const trapped = [];
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press('Tab');
    trapped.push(await focused(page));
  }
  for (let i = 0; i < 3; i += 1) {
    await page.keyboard.press('Shift+Tab');
    trapped.push(await focused(page));
  }
  // Chrome's native modal dialog lets Tab leave the last control for the browser's
  // own toolbar (document.activeElement becomes <body>), then wraps back into the
  // dialog. That is allowed; focus on any page element outside the dialog is not.
  const escaped = trapped.filter(f => f.tag !== 'body' && !f.inDialog).map(f => f.name);
  const pageStops = trapped.filter(f => f.tag !== 'body');
  check('Tab and Shift+Tab never reach page content behind the dialog', escaped.length === 0 && pageStops.length > 0, {
    stops: trapped.map(f => (f.tag === 'body' ? '(browser toolbar)' : f.name)),
    escaped,
  });
  const dialogNoRing = trapped.filter(f => f.inDialog && !f.indicator).map(f => f.name);
  check('every focus stop in the dialog shows a visible focus indicator', dialogNoRing.length === 0, { dialogNoRing });
  const background = await page.evaluate(() => {
    const main = document.querySelector('main');
    return { inert: main.closest('[inert]') !== null || !document.querySelector('dialog').matches(':modal') ? 'unknown' : 'modal' };
  });
  check('the dialog is modal (background inert)', background.inert === 'modal', background);

  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
  const closed = (await page.getByRole('dialog').count()) === 0;
  const returned = await focused(page);
  check('Escape closes the dialog', closed);
  check('focus returns to the button that opened the dialog', returned.name === 'Read the migration plan for nodejs 18, Node.js runtime', returned);

  // Close with the keyboard via the Close button as well.
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
  const afterClose = await focused(page);
  check('the Close button closes the dialog and returns focus', (await page.getByRole('dialog').count()) === 0 && afterClose.name === returned.name, afterClose);

  // The ZIP folder question with the keyboard: focus lands on it, its buttons
  // are reachable with Tab and show focus, and Enter answers it.
  await page.goto(appUrl, { waitUntil: 'networkidle' });
  await page.locator('input[type="file"][accept*=".zip"]').setInputFiles(zipPath);
  await page.getByRole('region', { name: QUESTION }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(100);
  const onQuestion = await page.evaluate(() => document.activeElement?.getAttribute('aria-labelledby') === 'zip-root-heading');
  check('the ZIP folder question receives focus when it appears', onQuestion, { onQuestion });
  const answers = [];
  for (let i = 0; i < 2; i += 1) {
    await page.keyboard.press('Tab');
    answers.push(await focused(page));
  }
  check('Tab reaches both answers in order, each with a visible focus ring',
    answers[0]?.name === 'GitHub download folder: remove it' && answers[1]?.name === 'Part of my repository: keep it' && answers.every(a => a.indicator), { answers });
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 15000 });
  const answered = await page.locator('.notice__locations').allInnerTexts();
  check('Enter on "keep it" scans with infra-prod/ kept', answered.length === 1 && answered[0] === 'infra-prod/Dockerfile:1', { answered });

  // Language toggle with the keyboard.
  await page.getByRole('button', { name: 'Español' }).focus();
  await page.keyboard.press('Space');
  const lang = await page.evaluate(() => document.documentElement.lang);
  check('the language toggle works from the keyboard and sets <html lang>', lang === 'es', { lang });
  await page.close();
} finally {
  await browser.close();
  rmSync(zipPath, { force: true });
}

report.finishedAt = new Date().toISOString();
report.passed = report.checks.every(c => c.ok);
mkdirSync('docs/evidence', { recursive: true });
writeFileSync('docs/evidence/a11y.json', `${JSON.stringify(report, null, 2)}\n`);
for (const c of report.checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`);
process.exit(report.passed ? 0 : 1);
