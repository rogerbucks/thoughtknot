// Shared setup for the browser scenarios: Playwright's driver (playwright-core, a root dev dependency) on the Chrome
// that THOUGHTKNOT_CHROME or CHROME names, and a scratch folder holding the mock runtime.
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { chromium: driver } = require('playwright-core');
const chrome = process.env.THOUGHTKNOT_CHROME || process.env.CHROME;
if (!chrome) throw new Error('no Chrome: set THOUGHTKNOT_CHROME');
process.env.CHROME = chrome;
// A scenario that throws prints one CRASH line with the error and its call log, which the test runner reports. Without
// this, an unhandled error ends with Node's version line, and CI shows nothing useful.
process.on('unhandledRejection', (e) => {
  console.log('CRASH', (e && e.message) || String(e));
  process.exit(1);
});
// The mock store tells of each save the store on a device would refuse (mock.js, deviceRule). They are printed as the
// scenario ends. Only devicerule expects such lines, so any other scenario fails and names the save.
const refusedOnDevice = [];
process.on('exit', () => {
  for (const save of refusedOnDevice) console.log('DEVICE RULE: the store on a device would refuse this save: ' + save);
});
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-test-'));
fs.copyFileSync(path.join(__dirname, 'mock.js'), path.join(out, 'mock.js'));
/** Waits until the app has opened its workspace and rewritten the address to name it. Seed records only after this:
 * before it, the app's first load can replace them, and its late address change can undo the scenario's next goto. */
const loaded = (p) =>
  p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#sidebody a'));
/* Scenarios never wait a fixed time: on a busy machine any fixed time is too short, and on an idle one too long.
 * They wait on a condition: a selector, a store value, or settle(page) below. Each page counts the app's pending
 * short timers and its running finite animations. settle(page) waits until both are zero, then two frames. It skips
 * any timer longer than `upTo`, 1.5 s by default. Toasts and safety time-outs run that long and change nothing a
 * scenario checks. Pass a larger `upTo` to wait for a longer debounce, such as the board's watch (4 s). */
const IDLE = () => {
  if (window.__idle) return;
  const pend = new Map(),
    set = window.setTimeout,
    clear = window.clearTimeout;
  window.setTimeout = function (fn, ms, ...args) {
    if (typeof fn !== 'function' || +ms > 4500) return set(fn, ms, ...args);
    const id = set(
      function () {
        pend.delete(id);
        return fn.apply(this, arguments);
      },
      ms,
      ...args,
    );
    pend.set(id, +ms || 0);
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
  window.__idle = (upTo) => ![...pend.values()].some((ms) => ms <= upTo) && !moving();
};
/** The longest a page may stay busy. Past it, the scenario goes on and its own checks decide. */
const CAP = 30000;
async function settle(page, upTo = 1500) {
  if (page.isClosed()) return;
  try {
    await page.waitForFunction((u) => !window.__idle || window.__idle(u), upTo, { polling: 20, timeout: CAP });
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  } catch (e) {
    // a page that closed or navigated mid-wait just goes on; the scenario's next step or check fails if it matters
  }
}
/** What `fn` says of the first element at `selector`, found and read in one go. With `page.$eval` a redraw can come
 * between the two. Then it reads an element that has left the page, with no size and no style. */
async function read(page, selector, fn) {
  for (;;) {
    const got = await page
      .locator(selector)
      .first()
      .evaluate((e, src) => (e.isConnected ? { value: (0, eval)('(' + src + ')')(e) } : null), fn.toString());
    if (got) return got.value;
  }
}
/** Closes every open dialog with Escape, as a person would, and waits for each close to finish. */
async function closeDialogs(page) {
  for (let i = 0; i < 5 && (await page.locator('dialog[open]').count()); i++) {
    await page.keyboard.press('Escape');
    await settle(page);
  }
}
/* A goto that changes only the address's hash does not reload: the app routes on its hashchange event, later. On a
 * busy machine, a late address change from the app's start-up can also land after it. So a goto to a view waits
 * until the address names that view, setting it again if the app replaced it, and then settles. */
async function routed(page, url) {
  const view = (/#([a-z][\w-]*?)(?:-|$)/i.exec(url) || [])[1];
  if (!view) return settle(page);
  for (let i = 0; i < 3; i++) {
    const ok = await page
      .waitForFunction((v) => new RegExp(`^#${v}(?:-|$)`).test(location.hash), view, { timeout: 5000 })
      .then(
        () => true,
        () => false,
      );
    await settle(page);
    if (ok && (await page.evaluate((v) => new RegExp(`^#${v}(?:-|$)`).test(location.hash), view))) return;
    await page.evaluate((u) => (location.hash = u.slice(u.indexOf('#'))), url);
  }
}
/* Scenarios run on the app's default interface. The ones in classic-ui.json still use the classic layout until
 * they move over; app.test.js keeps that list from growing. */
const CLASSIC = require('./classic-ui.json');
const SCENARIO = require('path').basename((require.main && require.main.filename) || '', '.cjs');
async function settling(page) {
  if (page.__settling) return page;
  page.__settling = true;
  page.on('console', (m) => {
    if (m.text().startsWith('TK-DEVICE-RULE ')) refusedOnDevice.push(m.text().slice(15));
  });
  await page.addInitScript(IDLE);
  if (CLASSIC.includes(SCENARIO)) await page.addInitScript(() => (window.__classicUi = 1));
  const go = page.goto.bind(page);
  page.goto = async (url, opts) => {
    const r = await go(url, opts);
    if (/^file:.*#/.test(url)) await routed(page, url);
    return r;
  };
  return page;
}
function wrapContext(ctx) {
  const make = ctx.newPage.bind(ctx);
  ctx.newPage = async (...a) => settling(await make(...a));
  return ctx;
}
/** Playwright's Chrome, whose pages count the app's pending work for settle (see IDLE above). When the
 * test runner shares one browser (THOUGHTKNOT_PW_WS), a scenario connects to it instead of starting its own. Each
 * scenario still gets fresh contexts, so no store or page state crosses over, and closing only disconnects. */
const chromium = {
  launch: async (opts) => {
    const ws = process.env.THOUGHTKNOT_PW_WS;
    const b = ws ? await driver.connect(ws) : await driver.launch(opts);
    const page = b.newPage.bind(b),
      context = b.newContext.bind(b);
    const withLocale = (o) => ({ locale: 'en-US', ...(o || {}) });
    b.newPage = async (o, ...rest) => settling(await page(withLocale(o), ...rest));
    b.newContext = async (o, ...rest) => wrapContext(await context(withLocale(o), ...rest));
    return b;
  },
};
/** Changes details of the note with a kind whose details are open (89zzyf), one after the other. A true value ticks a
 * box. Each saves when the next one is reached. Returns what the panel says after the last. */
async function setDetails(page, values) {
  await page.waitForSelector('#dlg[open] #tkNoteParts [data-part="details"]');
  await settle(page);
  if (await page.isVisible('[data-k="details.more"]:has-text("More")')) await page.click('[data-k="details.more"]');
  for (const [k, v] of Object.entries(values)) {
    const el = page.locator('[data-k="kd.' + k + '"]');
    if (v === true) await el.check();
    else if ((await el.evaluate((e) => e.tagName)) === 'SELECT') await el.selectOption(v);
    else await el.fill(v);
    await page.focus('#tkNoteTitle');
    await settle(page);
  }
  return page.textContent('#tkNoteSay span').catch(() => '');
}
/** Types a note's words over the old ones, in its open details. */
async function setWords(page, lines) {
  await page.click('#tkNote .tk-npwords:not(.tk-pztext) .inl.rich');
  await page.keyboard.press('ControlOrMeta+A');
  for (const [i, l] of lines.entries()) {
    if (i) await page.keyboard.press('Enter');
    await page.keyboard.type(l);
  }
  await page.focus('#tkNoteTitle');
  await settle(page);
}
module.exports = { chromium, out, loaded, settle, read, closeDialogs, setDetails, setWords };
