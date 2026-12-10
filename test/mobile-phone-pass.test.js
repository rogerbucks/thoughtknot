// What a person would otherwise tap through on Obsidian mobile, checked as far as a stand-in can (editor spec §40,
// mobile_checked). The plug-in is drawn in a headless Chrome 390 by 844, with Obsidian saying it is mobile (the
// harness, ?mobile). It is touched by real touches (DevTools Input.dispatchTouchEvent), not clicks. Each case names the checklist
// items it stands for (packages/obsidian/test/device-checklist.md). What it cannot see is left to the short pass in
// packages/obsidian/test/phone-pass.md.
// - Reading view: a tap beside a box chooses it and opens the details sheet at the foot; Escape closes it.
// - Full screen covers the phone's window, and its Close leaves it.
// - Double tap, one finger and a pinch zoom and pan the drawing, between its fit and four times natural size.
// - A phone is offline: the page asks for nothing from outside.
// - Every checklist item says what checks it, and the phone pass stays short.
// One Chrome serves the browser cases, as the machine lends only a few. It is stopped in a hook that runs whether they
// pass, fail or time out, and each case has a time limit. Chrome is the one THOUGHTKNOT_CHROME names, or the first of the
// usual names on the PATH. Where none is found the cases skip with one line, except in CI, where a missing Chrome fails.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { findChrome } from '../scripts/chrome.mjs';
import { checklistSections } from './repository/device-checks.js';
import { HEIGHT, WIDTH, standIn, startPhone, within } from './repository/phone-stand-in.js';
import { path, read } from './repository/repo.js';

const PHONE_PASS_FILE = 'packages/obsidian/test/phone-pass.md';
const CARD = '#note .block-language-gql';
const VIEWPORT = '.thoughtknot-fullscreen .thoughtknot-viewport';
const FULL = `document.querySelector('${CARD} [aria-label="Full screen"]').click()`;
const wide = `(() => { const v = document.querySelector('${VIEWPORT}'); const s = getComputedStyle(v);
  return { width: Number(v.querySelector('svg').getAttribute('width')), touch: s.getPropertyValue('--thoughtknot-touch'),
    x: parseFloat(s.getPropertyValue('--thoughtknot-x')), y: parseFloat(s.getPropertyValue('--thoughtknot-y')) }; })()`;
const LIMIT = 60_000;

describe('Obsidian mobile as a phone, touched, in a real browser', () => {
  let chrome, why, stand, phone;
  try {
    chrome = findChrome(process.env.THOUGHTKNOT_CHROME);
  } catch {
    why = 'no Chrome found here (set THOUGHTKNOT_CHROME): the phone pass is checked in CI';
    if (process.env.GITHUB_ACTIONS) throw new Error('CI must check the phone pass, and found no Chrome');
    console.warn(why);
  }
  const options = { skip: why ?? false, timeout: LIMIT + 30_000 };
  // waiting for a free Chrome can take minutes on a busy machine, so the hook is given ten
  before(
    async () => {
      if (why) return;
      stand = await standIn();
      phone = await startPhone(chrome);
    },
    { timeout: 600_000 },
  );
  after(async () => {
    try {
      await phone?.stop();
    } finally {
      stand?.close();
    }
  });

  // checklist V-07, V-08, G-07
  test('a tap beside a box chooses it and opens the details at the foot; Escape closes them', options, () =>
    within(LIMIT, async () => {
      await phone.visit(stand, { reading: true });
      const b = await phone.box(`${CARD} g[data-key=large_reader]`);
      // just below it: a link leaves its right side, where the nearest (the link) is chosen, and the rail of buttons
      // covers its left side
      await phone.tap([b.left + b.width / 2, b.bottom + 6]);
      const chosen = () =>
        phone.run(`[...document.querySelectorAll('${CARD} g.node.is-selected')].map((g) => g.dataset.key)`);
      assert.deepEqual(await chosen(), ['large_reader'], 'the box beside the tap is chosen');
      const sheet = await phone.run(`(() => { const s = document.querySelector('.thoughtknot-phone-sheet');
        const r = s.getBoundingClientRect(); return { text: s.innerText, height: r.height }; })()`);
      assert.ok(sheet.height > 0, 'the details sheet shows');
      assert.match(sheet.text, /Large e-ink reader/);
      await phone.key('Escape', 'Escape', 27);
      assert.deepEqual(await chosen(), [], 'Escape clears the choice');
    }),
  );

  // checklist Z-06
  test('full screen covers the whole window of the phone, and Close leaves it', options, () =>
    within(LIMIT, async () => {
      await phone.visit(stand, { reading: true });
      await phone.run(FULL);
      await phone.until(`!!document.querySelector('${VIEWPORT} svg')`);
      const full = await phone.run(`(() => { const e = document.querySelector('.thoughtknot-fullscreen');
        const r = e.getBoundingClientRect(); return { position: getComputedStyle(e).position, r: [r.left, r.top, r.width, r.height] }; })()`);
      assert.equal(full.position, 'fixed');
      assert.deepEqual(full.r, [0, 0, WIDTH, HEIGHT]);
      await phone.run(`document.querySelector('.thoughtknot-fullscreen [aria-label="Close full screen"]').click()`);
      await phone.until(`document.querySelectorAll('.thoughtknot-fullscreen').length === 0`);
      assert.equal(await phone.run(`document.querySelectorAll('.thoughtknot-fullscreen').length`), 0);
    }),
  );

  // checklist B-03
  test('offline: a page with a card opened asks for nothing from outside the phone', options, () =>
    within(LIMIT, async () => {
      await phone.visit(stand);
      await phone.run(FULL);
      await phone.until(`!!document.querySelector('${VIEWPORT} svg')`);
      const outside = phone.requests.filter((u) => !/^(http:\/\/127\.0\.0\.1:|data:|blob:)/.test(u));
      assert.deepEqual(outside, []);
    }),
  );

  // checklist Z-03, Z-04, Z-05, Z-11. Last, as after a two finger pinch Chrome ignores the next touches of that page.
  test('a double tap on empty space zooms in, one finger pans and a pinch zooms, within four times', options, () =>
    within(LIMIT, async () => {
      await phone.visit(stand, { reading: true });
      await phone.run(FULL);
      await phone.until(`!!document.querySelector('${VIEWPORT} svg')`);
      const v = await phone.box(VIEWPORT);
      const empty = [v.left + v.width / 2, v.top + 60];
      const fitted = await phone.run(wide);
      assert.equal(fitted.touch, 'pan-x pan-y', 'fitted: a finger scrolls the note');
      await phone.doubleTap(empty);
      const zoomed = await phone.run(wide);
      assert.ok(zoomed.width > fitted.width * 1.5, `a double tap zooms: ${fitted.width} to ${zoomed.width}`);
      assert.equal(zoomed.touch, 'none', 'zoomed in: a finger is the drawing’s, not the note’s');
      const c = [v.left + v.width / 2, v.top + v.height / 2];
      await phone.touch([[c, [c[0] - 40, c[1] - 10], [c[0] - 80, c[1] - 20]]]);
      await phone.frames();
      const panned = await phone.run(wide);
      assert.ok(panned.x < zoomed.x - 20, `one finger pans: ${zoomed.x} to ${panned.x}`);
      const pinch = (from, to) => [
        [
          [c[0] - from, c[1]],
          [c[0] - (from + to) / 2, c[1]],
          [c[0] - to, c[1]],
        ],
        [
          [c[0] + from, c[1]],
          [c[0] + (from + to) / 2, c[1]],
          [c[0] + to, c[1]],
        ],
      ];
      await phone.touch(pinch(20, 120));
      await phone.frames();
      const pinched = await phone.run(wide);
      assert.ok(pinched.width > panned.width, `a pinch out zooms in: ${panned.width} to ${pinched.width}`);
      for (let i = 0; i < 4; i++) await phone.touch(pinch(20, 150));
      await phone.frames();
      const most = await phone.run(wide);
      // the viewBox is in points; natural size is in pixels, at 4/3 of a point, as theme's sizeOf reads it
      const natural =
        (4 / 3) *
        (await phone.run(`Number(document.querySelector('${VIEWPORT} svg').getAttribute('viewBox').split(' ')[2])`));
      assert.ok(most.width <= natural * 4 + 0.5, `never past four times: ${most.width} of ${natural}`);
      for (let i = 0; i < 6; i++) await phone.touch(pinch(150, 20));
      await phone.frames();
      const least = await phone.run(wide);
      assert.ok(least.width >= fitted.width - 0.5, `never below the fit: ${least.width} of ${fitted.width}`);
    }),
  );
});

describe('the checklist says how each item is checked', () => {
  const items = checklistSections().flatMap((s) => s.items);
  const marks = (item) => /\[Checked by: ([^\]]*)\]\s*$/.exec(item.text)?.[1];
  const covers = new Map(
    [...read(PHONE_PASS_FILE).matchAll(/^## Step (\d+):[\s\S]*?^- Covers: (.+)\.$/gm)].map(([, n, ids]) => [n, ids.split(', ')]),
  );

  test('every item ends with a Checked by line', () => {
    assert.deepEqual(
      items.filter((i) => !marks(i)).map((i) => i.number),
      [],
    );
  });

  test('every test an item names is a file that exists', () => {
    const folders = ['packages/obsidian/test', 'packages/core/test', 'test'];
    for (const item of items) {
      const named = /Tests (?:of the logic only )?([^.]+)\./.exec(marks(item) ?? '')?.[1];
      for (const name of named?.split(', ') ?? [])
        assert.ok(
          folders.some((f) => existsSync(path(`${f}/${name}.test.js`))),
          `${item.number}: ${name}`,
        );
    }
    assert.ok(existsSync(path('test/mobile-phone-pass.test.js')));
  });

  test('an item that names a step of the phone pass is listed by that step, and the other way round', () => {
    const named = new Map();
    for (const item of items) {
      const step = /Phone pass step (\d+)/.exec(marks(item) ?? '')?.[1];
      if (step) named.set(item.number, step);
    }
    for (const [number, step] of named)
      assert.ok(covers.get(step)?.includes(number), `${number} names step ${step}, which does not list it`);
    for (const [step, numbers] of covers)
      for (const number of numbers) assert.equal(named.get(number), step, `step ${step} lists ${number}`);
  });

  test('the phone pass is short: 16 steps or fewer, and every item it lists is on the checklist', () => {
    assert.ok(covers.size > 0 && covers.size <= 16, `${covers.size} steps`);
    const known = new Set(items.map((i) => i.number));
    for (const numbers of covers.values()) for (const n of numbers) assert.ok(known.has(n), n);
  });
});
