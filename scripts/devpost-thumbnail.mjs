/**
 * Obituario – Devpost thumbnail (3:2), in the haunted-press style.
 *
 *   node scripts/devpost-thumbnail.mjs [out.png]
 *
 * Renders a 1500 × 1000 PNG with the decorative illustrations from
 * public/decor/ (inlined, so swapping your own art there changes the
 * thumbnail too). The text uses real demo-edition data: Ubuntu 22.04
 * standard security maintenance ends 2027-06-01 (endoflife.date), declared at
 * Dockerfile:6; Node.js 18 reached end of life on 2025-04-30. The day count
 * is computed from today's date when the script runs.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { chromium } from 'playwright-core';

const out = process.argv[2] ?? 'docs/devpost/obituario-thumbnail.png';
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

// Decor files by slot, read from the same manifest the app uses.
const manifest = readFileSync('src/app/decor/assets.ts', 'utf8');
const fileFor = svgName => {
  const base = svgName.replace(/\.svg$/, '');
  return new RegExp(`'(${base}\\.(?:svg|webp|png|jpe?g))'`).exec(manifest)?.[1] ?? svgName;
};
const MIME = { svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const art = name => {
  const file = fileFor(name);
  return `data:${MIME[file.split('.').pop()]};base64,${readFileSync(`public/decor/${file}`).toString('base64')}`;
};

// Whole days from today (UTC) to the cited date, as the app counts them.
const EOL = '2027-06-01';
const today = new Date();
const startOfToday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
const days = Math.round((Date.parse(`${EOL}T00:00:00Z`) - startOfToday) / 86_400_000);
const headline = days > 1 ? `${days} days remain` : days === 1 ? '1 day remains' : 'Ends today';

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 1500px; height: 1000px; overflow: hidden; }
  body {
    --display: 'Rockwell Extra Bold', 'Rockwell', 'Clarendon', 'Roboto Slab', 'Bookman Old Style', Georgia, serif;
    --serif: 'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif;
    --mono: 'Cascadia Code', Consolas, Menlo, monospace;
    position: relative;
    font-family: var(--serif);
    background-color: #221a14;
    background-image:
      url("${art('paper-grain.svg')}"),
      radial-gradient(ellipse 60% 55% at 16% 52%, rgb(255 180 80 / 0.30), transparent 70%),
      linear-gradient(160deg, rgb(120 70 30 / 0.25), transparent 40%, rgb(90 50 20 / 0.2) 70%, transparent),
      repeating-linear-gradient(90deg, rgb(0 0 0 / 0.08) 0 2px, transparent 2px 7px);
    box-shadow: inset 0 0 0 6px #120c08, inset 0 0 0 9px #6a5240, inset 0 0 6rem rgb(0 0 0 / 0.8);
  }
  .web { position: absolute; top: 0; width: 290px; opacity: 0.85; }
  .web--l { left: 0; } .web--r { right: 0; }
  .pumpkin { width: 150px; filter: drop-shadow(0 0 1.5rem rgb(240 138 36 / 0.6)); }

  .plate {
    position: absolute; left: 120px; right: 120px; top: 46px; height: 220px;
    display: flex; align-items: center; justify-content: center; gap: 26px;
    background-color: #2f251d;
    background-image:
      radial-gradient(circle at 34px 50%, #c9a25a 0 11px, #3d2a12 12px 15px, transparent 16px),
      radial-gradient(circle at calc(100% - 34px) 50%, #c9a25a 0 11px, #3d2a12 12px 15px, transparent 16px),
      url("${art('paper-grain.svg')}"),
      linear-gradient(180deg, rgb(255 255 255 / 0.07), transparent 35%, rgb(0 0 0 / 0.4));
    border: 4px solid #0e0906; border-radius: 16px;
    box-shadow: inset 0 3px 0 rgb(255 230 190 / 0.14), inset 0 -5px 0 rgb(0 0 0 / 0.55), inset 0 0 0 8px rgb(106 82 64 / 0.55), 0 14px 26px rgb(0 0 0 / 0.6);
  }
  .flourish { width: 140px; }
  .flourish--r { transform: scaleX(-1); }
  .title { margin: 0; font-family: var(--display); font-weight: 800; font-size: 138px; line-height: 1; letter-spacing: 0.05em;
    color: #f1e4c3; text-shadow: 0 4px 0 #000, 0 0 2.5rem rgb(240 198 116 / 0.25); filter: url(#rough); }

  .shelf { position: absolute; left: 76px; bottom: 120px; display: flex; align-items: flex-end; gap: 16px; }
  .candle { width: 140px; }
  .cat { width: 128px; transform: rotate(-4deg); box-shadow: 8px 12px 18px rgb(0 0 0 / 0.6); }
  .ledge { position: absolute; left: 56px; bottom: 96px; width: 450px; height: 26px; border-radius: 4px;
    background: linear-gradient(180deg, #4a3220, #2a1c12); box-shadow: 0 12px 18px rgb(0 0 0 / 0.65); }
  .tagline { position: absolute; left: 72px; top: 330px; width: 400px; margin: 0; color: #f1e4c3;
    font-family: var(--display); font-size: 46px; line-height: 1.15; text-shadow: 0 3px 0 #000; }
  .tagline em { color: #f0c674; font-style: normal; }

  .roller { position: absolute; left: 520px; right: 92px; top: 300px; height: 40px; border-radius: 20px; border: 3px solid #0b0705; z-index: 2;
    background-image: linear-gradient(180deg, rgb(255 220 170 / 0.28), transparent 30%, rgb(0 0 0 / 0.55) 75%),
      repeating-linear-gradient(90deg, #4a2f1c 0 26px, #3a2414 26px 29px, #5a3a24 29px 52px);
    box-shadow: 0 10px 16px rgb(0 0 0 / 0.6); }
  .sheet { position: absolute; left: 540px; right: 112px; top: 326px; bottom: 46px; padding: 18px 54px 0; text-align: center; color: #1e1611;
    background-color: #efe2c2;
    background-image: radial-gradient(ellipse at 85% 12%, rgb(150 100 40 / 0.18), transparent 40%), radial-gradient(ellipse at 10% 90%, rgb(140 90 30 / 0.16), transparent 45%);
    border-radius: 0 0 10px 10px; box-shadow: inset 0 30px 26px -26px rgb(0 0 0 / 0.7), inset 0 0 5rem rgb(120 80 30 / 0.4), 0 18px 30px rgb(0 0 0 / 0.6); overflow: hidden; }
  .sheet::before { content: ''; position: absolute; inset: 0; background-image: url("${art('paper-grain.svg')}"); opacity: 0.55; mix-blend-mode: multiply; }
  .sheet > * { position: relative; }
  .engraving { display: block; width: 470px; margin: 0 auto; }
  .kicker { margin: 4px 0 0; font-variant: small-caps; letter-spacing: 0.16em; font-weight: 700; font-size: 30px; color: #4a3d31; }
  .count { margin: 0; font-family: var(--display); font-weight: 800; white-space: nowrap; font-size: 84px; line-height: 1.02; color: #6b5000; filter: url(#rough); }
  .name { margin: 4px 0 0; font-family: var(--display); font-weight: 800; font-size: 58px; line-height: 1.1; }
  .rule { height: 0; border-top: 4px double #1e1611; margin: 18px 0 16px; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 0 12px; }
  .where { font-family: var(--mono); font-weight: 700; font-size: 40px; }
  .stamp { font-family: var(--display); font-size: 44px; letter-spacing: 0.08em; text-transform: uppercase; color: #7a1212;
    border: 6px double #7a1212; border-radius: 8px; padding: 2px 18px 6px; transform: rotate(-6deg); filter: url(#rough); white-space: nowrap; }
  .plan { display: inline-block; margin-top: 30px; padding: 14px 54px; font-family: var(--display); font-weight: 800; font-size: 36px; color: #f1e4c3;
    background-color: #8c1c17; border: 3px solid #2c0907; border-radius: 8px; box-shadow: 0 4px 0 rgb(0 0 0 / 0.45);
    background-image: radial-gradient(circle at 20px 50%, #c9a25a 0 5px, transparent 6px), radial-gradient(circle at calc(100% - 20px) 50%, #c9a25a 0 5px, transparent 6px); }
  .stamp small { display: block; font-size: 26px; letter-spacing: 0.04em; text-transform: none; text-align: center; }
</style></head>
<body>
  <svg width="0" height="0" style="position:absolute"><filter id="rough" x="-5%" y="-10%" width="110%" height="120%">
    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="3" xChannelSelector="R" yChannelSelector="G"/></filter></svg>

  <img class="web web--l" src="${art('cobweb-left.svg')}" alt="">
  <img class="web web--r" src="${art('cobweb-right.svg')}" alt="">

  <div class="plate">
    <img class="flourish" src="${art('flourish.svg')}" alt="">
    <h1 class="title">OBITUARIO</h1>
    <img class="flourish flourish--r" src="${art('flourish.svg')}" alt="">
  </div>

  <p class="tagline">A haunted printing press <em>for your code</em></p>
  <div class="ledge"></div>
  <div class="shelf">
    <img class="candle" src="${art('candle.svg')}" alt="">
    <img class="cat" src="${art('cat-print.svg')}" alt="">
    <img class="pumpkin" src="${art('pumpkin.svg')}" alt="">
  </div>

  <div class="roller"></div>
  <div class="sheet">
    <img class="engraving" src="${art('engraving.svg')}" alt="">
    <p class="kicker">Next end of life</p>
    <p class="count">${headline}</p>
    <p class="name">Ubuntu 22.04</p>
    <div class="rule"></div>
    <div class="row">
      <span class="where">Dockerfile:6</span>
      <span class="stamp">✝ Deceased<small>Node.js 18</small></span>
    </div>
    <span class="plan">Read the migration plan</span>
  </div>

</body></html>`;

const browser = await chromium.launch({ executablePath, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out, type: out.endsWith('.jpg') ? 'jpeg' : 'png', ...(out.endsWith('.jpg') ? { quality: 90 } : {}) });
  const { size } = statSync(out);
  console.log(`${out}: 1500 × 1000, ${(size / 1024 / 1024).toFixed(2)} MB, headline "${headline}"`);
  if (size > 5 * 1024 * 1024) console.warn('Over the 5 MB limit: render a .jpg instead.');
} finally {
  await browser.close();
}
