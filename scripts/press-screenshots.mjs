/**
 * Obituario – screenshots of the haunted press for review.
 *
 *   node scripts/press-screenshots.mjs <app-url> [out-dir]
 *
 * Captures the initial screen and the printed demo edition at desktop
 * (1280 × 900) and mobile (390 × 844, plus 320 × 720) widths, full page.
 * Waits for the reveal to finish so nothing is caught mid-motion.
 * Defaults to docs/evidence/.
 */

import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const appUrl = process.argv[2];
const outDir = process.argv[3] ?? 'docs/evidence';
if (!appUrl) {
  console.error('Usage: node scripts/press-screenshots.mjs <app-url> [out-dir]');
  process.exit(2);
}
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

mkdirSync(outDir, { recursive: true });
const sizes = [
  { name: 'desktop', width: 1280, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
  { name: '320', width: 320, height: 720 },
];

const browser = await chromium.launch({ executablePath, headless: true });
try {
  for (const size of sizes) {
    const page = await browser.newPage({ viewport: { width: size.width, height: size.height }, locale: 'en-US', deviceScaleFactor: 1 });
    await page.goto(appUrl, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    const initial = join(outDir, `press-initial-${size.name}.png`);
    await page.screenshot({ path: initial, fullPage: true });
    await page.getByRole('button', { name: 'Read the demo edition' }).click();
    await page.getByRole('heading', { name: 'Notices' }).waitFor({ timeout: 15000 });
    await page.waitForTimeout(1000);
    const scanned = join(outDir, `press-edition-${size.name}.png`);
    await page.screenshot({ path: scanned, fullPage: true });
    const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    console.log(`${size.name}: ${initial}, ${scanned} (scrollWidth ${widths.scroll}, clientWidth ${widths.client})`);
    await page.close();
  }
} finally {
  await browser.close();
}
