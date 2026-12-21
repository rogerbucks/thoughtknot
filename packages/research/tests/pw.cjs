// Shared setup for the browser scenarios: Playwright's driver (playwright-core, a root dev dependency) on the Chrome
// that THOUGHTKNOT_CHROME or CHROME names, and a scratch folder holding the mock runtime.
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { chromium: driver } = require('playwright-core');
const chrome = process.env.THOUGHTKNOT_CHROME || process.env.CHROME;
if (!chrome) throw new Error('no Chrome: set THOUGHTKNOT_CHROME');
process.env.CHROME = chrome;
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-test-'));
fs.copyFileSync(path.join(__dirname, 'mock.js'), path.join(out, 'mock.js'));
/** Waits until the app has opened its workspace and rewritten the address to name it. Seed records only after this:
 * before it, the app's first load can replace them, and its late address change can undo the scenario's next goto. */
const loaded = (p) =>
  p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#sidebody a'));
/* A fixed wait in a scenario is a floor, not the whole wait. On a busy machine the app's own short timers, debounces
 * and animations can still be running when it ends, and a check then reads a half-done page. So each page counts the
 * app's pending timers of up to 1.5 s and its running finite animations. After the scenario's fixed wait, it also
 * waits until both are zero, for at most 10 s. A loop that never goes quiet costs that cap, never a failure. */
const IDLE = () => {
  if (window.__idle) return;
  const pend = new Set(),
    set = window.setTimeout,
    clear = window.clearTimeout;
  window.setTimeout = function (fn, ms, ...args) {
    if (typeof fn !== 'function' || +ms > 1500) return set(fn, ms, ...args);
    const id = set(
      function () {
        pend.delete(id);
        return fn.apply(this, arguments);
      },
      ms,
      ...args,
    );
    pend.add(id);
    return id;
  };
  window.clearTimeout = function (id) {
    pend.delete(id);
    return clear(id);
  };
  const moving = () =>
    (document.getAnimations ? document.getAnimations() : []).some(
      (a) => a.playState === 'running' && a.effect && a.effect.getTiming().iterations !== Infinity,
    );
  window.__idle = () => pend.size === 0 && !moving();
};
const CAP = 10000;
async function settled(page, fixed, ms) {
  await fixed(ms);
  if (page.isClosed()) return;
  try {
    await page.waitForFunction(() => !window.__idle || window.__idle(), null, { polling: 20, timeout: CAP });
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  } catch (e) {
    // best effort: a page that closed, navigated or never went quiet just goes on, as it did before
  }
}
async function settling(page) {
  if (page.__settling) return page;
  page.__settling = true;
  await page.addInitScript(IDLE);
  const fixed = page.waitForTimeout.bind(page);
  page.waitForTimeout = (ms) => settled(page, fixed, ms);
  return page;
}
function wrapContext(ctx) {
  const make = ctx.newPage.bind(ctx);
  ctx.newPage = async (...a) => settling(await make(...a));
  return ctx;
}
/** Playwright's Chrome, whose pages wait for the app to go quiet after each fixed wait (see IDLE above). */
const chromium = {
  launch: async (opts) => {
    const b = await driver.launch(opts);
    const page = b.newPage.bind(b),
      context = b.newContext.bind(b);
    b.newPage = async (...a) => settling(await page(...a));
    b.newContext = async (...a) => wrapContext(await context(...a));
    return b;
  },
};
module.exports = { chromium, out, loaded, settled };
