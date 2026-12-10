// The stand-in for Obsidian on a phone, for test/mobile-phone-pass.test.js. The plug-in is built as the harness builds it
// (packages/obsidian/harness). It is drawn in a headless Chrome 390 by 844, with Obsidian saying it is mobile.
// Test code only: nothing here ships. The Chrome is stopped by `stop`, which the test calls in a hook that runs whether its
// cases pass, fail or run out of time. Each case has a time limit of its own (`within`).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, startChrome } from '../../scripts/chrome.mjs';
import { open, serve } from '../../scripts/wiki-screens.mjs';
import { ROOT } from './repo.js';

export const WIDTH = 390;
export const HEIGHT = 844;

/** Builds the harness page once and serves it; `close` removes both. */
export async function standIn() {
  const built = mkdtempSync(join(tmpdir(), 'phone-pass-'));
  let server;
  try {
    execFileSync(process.execPath, [join(ROOT, 'packages/obsidian/harness/build.mjs'), built], { stdio: 'ignore' });
    server = await serve(built);
  } catch (e) {
    rmSync(built, { recursive: true, force: true });
    throw e;
  }
  return {
    url: `http://127.0.0.1:${server.address().port}/index.html?mobile`,
    close: () => {
      server.close();
      rmSync(built, { recursive: true, force: true });
    },
  };
}

/**
 * A phone-sized, touched Chrome. One Chrome serves every case of a file, as the machine lends only a few at once. Call
 * `visit` for each case to load the page afresh, and `stop` when all are done.
 */
export async function startPhone(chrome) {
  const browser = await startChrome({ chrome, width: WIDTH, height: HEIGHT, scale: 3 });
  try {
    const requests = [];
    browser.on('Network.requestWillBeSent', (e) => requests.push(e.request.url));
    await browser.send('Network.enable');
    await browser.send('Emulation.setDeviceMetricsOverride', {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 3,
      mobile: true,
    });
    await browser.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    // reading view (read-only) when the page asks for it; otherwise Live Preview, where a card can be written
    await browser.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `document.addEventListener('DOMContentLoaded', () => { if (location.search.includes('reading')) document.getElementById('note').classList.add('markdown-preview-view'); })`,
    });
    let id = 0;
    /** Waits until the page has drawn two frames, so what a touch or key did has been handled and painted. */
    const frames = () =>
      run(browser.send, 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
    /** Real fingers: each is a list of [x, y] steps, all moving together, then lifted. */
    const touch = async (fingers) => {
      const first = id;
      id += fingers.length;
      const at = (i) =>
        fingers.map((f, n) => ({
          id: first + n,
          x: f[Math.min(i, f.length - 1)][0],
          y: f[Math.min(i, f.length - 1)][1],
        }));
      await browser.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
      for (let i = 1; i < Math.max(...fingers.map((f) => f.length)); i++) {
        await browser.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) });
        await frames();
      }
      await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const phone = {
      run: (expression) => run(browser.send, expression),
      requests,
      touch,
      frames,
      /** Loads the page afresh, in reading view or not, and waits until it is drawn. */
      visit: async (stand, { reading = false } = {}) => {
        requests.length = 0;
        await open(browser.send, `${stand.url}${reading ? '&reading' : ''}`);
      },
      tap: async (p) => {
        await touch([[p]]);
        await frames();
      },
      /** Two quick taps, inside the double tap time. */
      doubleTap: async (p) => {
        await touch([[p]]);
        await touch([[p]]);
        await frames();
      },
      /** Waits until `expression` is truthy in the page, a frame at a time, and fails once `limit` ms have passed. */
      until: async (expression, limit = 10_000) => {
        const end = Date.now() + limit;
        let value = await run(browser.send, expression);
        while (!value && Date.now() < end) {
          await frames();
          value = await run(browser.send, expression);
        }
        if (!value) throw new Error(`the page never showed: ${expression}`);
        return value;
      },
      key: async (key, code, windowsVirtualKeyCode) => {
        await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode });
        await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
        await frames();
      },
      box: (selector) =>
        phone.run(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`),
      stop: () => browser.stop(),
    };
    return phone;
  } catch (e) {
    await browser.stop();
    throw e;
  }
}

/** Runs `check`, and fails it if it runs past `limit` milliseconds, so a stuck page never holds the run. */
export async function within(limit, check) {
  let timer;
  try {
    return await Promise.race([
      check(),
      new Promise((_, fail) => {
        timer = setTimeout(() => fail(new Error(`the phone check ran past ${limit} ms`)), limit);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
