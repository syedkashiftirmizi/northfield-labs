#!/usr/bin/env node
// Deterministic frame renderer for self-contained HTML scenes.
//
// A scene is a single offline HTML file exposing:
//   window.__SCENE_READY__ === true   when the scene is built
//   window.SCENE_META                 { title, duration_s, fps }
//   window.renderAtTime(tSeconds)     draws exactly the frame for time t
//
// Rendering is a pure function of frame number: t = frame / fps.
// Same input file + same frame range => identical frames, any machine,
// any order. That is what makes parallel chunk rendering safe.
//
// Usage:
//   node render_frames.mjs <scene.html> --frames-dir <dir>
//     [--fps 30] [--duration S] [--start-frame N] [--end-frame N]
//     [--width 1280] [--height 720]
//   node render_frames.mjs <scene.html> --determinism --times 2,10,18
//
// Chromium: uses puppeteer's bundled Chrome by default. Set
// CHROME_PATH to use a system Chromium instead.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer';

const args = process.argv.slice(2);
const htmlPath = resolve(args.find((a) => !a.startsWith('--')) || '');
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const has = (name) => args.includes(`--${name}`);
const width = parseInt(opt('width', '1280'), 10);
const height = parseInt(opt('height', '720'), 10);
const times = (opt('times', '') || '').split(',').filter(Boolean).map(Number);

const launchOpts = {
  headless: true,
  protocolTimeout: 900000,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader', // software WebGL on GPU-less CI runners
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
  ],
};
if (process.env.CHROME_PATH) launchOpts.executablePath = process.env.CHROME_PATH;

const browser = await puppeteer.launch(launchOpts);
const page = await browser.newPage();
await page.setViewport({ width, height });
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') pageErrors.push(`console: ${m.text()}`); });
await page.goto(`file://${htmlPath}?render=1`, { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction('window.__SCENE_READY__ === true', { timeout: 60000 });
const meta = await page.evaluate('window.SCENE_META');
console.log(`scene: ${meta.title} | duration ${meta.duration_s}s | fps ${meta.fps} | ${width}x${height}`);

async function shotAt(t, type = 'png') {
  await page.evaluate((tt) => window.renderAtTime(tt), t);
  return page.screenshot(type === 'jpeg' ? { type: 'jpeg', quality: 88 } : { type: 'png' });
}
const sha = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);

let exitCode = 0;
if (has('determinism')) {
  const first = new Map();
  for (const t of times) first.set(t, sha(await shotAt(t)));
  for (const t of [...times].reverse()) {
    const h = sha(await shotAt(t));
    const ok = h === first.get(t);
    console.log(`t=${t}s first=${first.get(t)} repeat-out-of-order=${h} ${ok ? 'MATCH' : 'MISMATCH'}`);
    if (!ok) exitCode = 1;
  }
  console.log(exitCode ? 'FAIL determinism' : 'PASS determinism: identical pixels, order-independent');
} else if (has('frames-dir')) {
  const dir = resolve(opt('frames-dir'));
  mkdirSync(dir, { recursive: true });
  const fps = parseInt(opt('fps', '30'), 10);
  const duration = parseFloat(opt('duration', String(meta.duration_s)));
  const total = Math.round(duration * fps);
  const startFrame = parseInt(opt('start-frame', '0'), 10);
  const endFrame = Math.min(total, parseInt(opt('end-frame', String(total)), 10));
  const t0 = Date.now();
  for (let frame = startFrame; frame < endFrame; frame++) {
    const buf = await shotAt(frame / fps, 'jpeg');
    writeFileSync(`${dir}/frame-${String(frame).padStart(5, '0')}.jpg`, buf);
    if (frame % 60 === 0 || frame === endFrame - 1)
      console.log(`frame ${frame + 1}/${total} (${((Date.now() - t0) / 1000).toFixed(1)}s elapsed)`);
  }
  console.log(`rendered frames ${startFrame}-${endFrame - 1} of ${total} at ${fps}fps -> ${dir} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
} else {
  console.error('choose a mode: --determinism | --frames-dir');
  exitCode = 2;
}

await browser.close();
if (pageErrors.length) {
  console.log(`FAIL: ${pageErrors.length} page/console error(s)`);
  for (const e of pageErrors.slice(0, 10)) console.log(`  - ${e}`);
  exitCode = 1;
} else {
  console.log('zero page/console errors');
}
process.exit(exitCode);
