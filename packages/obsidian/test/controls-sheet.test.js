// The phone's control sheet (editor spec §25, controls_sheet). Roger, 1 Nov 2026: each screen size gets controls that
// suit it. On a phone they sit in one sheet at the foot of the drawing, in reach of a thumb. The built plugin, loaded
// against the stand-ins as a phone.
// - It starts shut, and Controls in the bar's More list opens it (phone_drawing_first, Roger 22 Dec 2026).
// - The chip, the docks and the types are in its Controls tab. Its handle steps through three heights, then shuts it.
// - Choosing a thing turns it to Details, at peek; closing them turns it back, and shuts it if it was shut. The details are not pinned on their own.
// - Off a phone there is no sheet. Its styles lay it over the foot of the drawing.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from './host/load-plugin.js';
import { fence, labelled } from './host/notes.js';
import { load, GRAPH, show } from './host/view-notes.js';
import { tapKey } from './host/inspector-steps.js';
import { rules, winner } from './host/cascade.js';

before(() => build());

let env, el;
before(async () => {
  env = await load({ mobile: true });
  el = (await show(env, fence(GRAPH))).el;
});
after(() => env.uninstall());

const sheet = () => el.querySelector('.thoughtknot-phone-sheet');
const handle = () => sheet().querySelector('.thoughtknot-phone-sheet-handle');
const tabs = () => sheet().querySelectorAll('.thoughtknot-phone-sheet-tab');
const panes = () => sheet().querySelectorAll('.thoughtknot-phone-sheet-pane');
const stands = () => ['shut', 'peek', 'half', 'full'].filter((h) => sheet().classList.contains(`is-${h}`)).join();
const selected = () => tabs().find((t) => t.getAttribute('aria-selected') === 'true')?.textContent;

// proves: controls_sheet
test('on a phone the chip and the docks sit in the Controls tab of one sheet over the drawing', () => {
  assert.ok(sheet().parentElement.classList.contains('thoughtknot-over'), 'in the layer over the drawing');
  assert.deepEqual(
    tabs().map((t) => t.textContent),
    ['Controls', 'Details'],
  );
  assert.equal(selected(), 'Controls');
  assert.ok(tabs()[1].hidden, 'no Details tab while nothing is chosen');
  const corner = el.querySelector('.thoughtknot-corner');
  assert.ok(corner.parentElement === panes()[0], 'the corner is in the Controls tab');
  assert.ok(corner.querySelector('.thoughtknot-chip'), 'with the chip');
});

// proves: controls_sheet
test('it opens from Controls in More at half height; its handle steps up, says which, then shuts it', () => {
  assert.equal(stands(), 'shut', 'the drawing comes first');
  labelled(el.querySelector('.thoughtknot-bar-more-list'), 'Controls').click();
  assert.equal(stands(), 'half');
  assert.match(handle().getAttribute('aria-label'), /half/);
  handle().click();
  assert.equal(stands(), 'full');
  assert.match(handle().getAttribute('aria-label'), /full/);
  handle().click();
  assert.equal(stands(), 'shut');
  assert.equal(el.ownerDocument.activeElement, labelled(el, 'More'), 'the focus goes to More, still in sight');
});

// proves: phone_drawing_first
test('Escape shuts the controls and gives the focus back to More', () => {
  labelled(el.querySelector('.thoughtknot-bar-more-list'), 'Controls').click();
  sheet().dispatch('keydown', { key: 'Escape' });
  assert.equal(stands(), 'shut');
  assert.equal(el.ownerDocument.activeElement, labelled(el, 'More'));
});

// proves: phone_drawing_first
test('View raises the shut sheet to its panel, and pressed again shuts it', () => {
  labelled(el, 'View').click();
  assert.equal(stands(), 'half');
  assert.ok(!el.querySelector('.thoughtknot-view-menu').hidden);
  labelled(el, 'View').click();
  assert.equal(stands(), 'shut');
  labelled(el, 'View').click();
  handle().click();
  handle().click();
  assert.equal(stands(), 'shut', 'shut by hand');
  labelled(el, 'View').click();
  assert.equal(stands(), 'half', 'one press brings it back');
  labelled(el, 'View').click();
});

// proves: phone_drawing_first
test('nothing but the bar is over the drawing: the types, the ways and Draw wait in the sheet and in More', () => {
  assert.ok(panes()[0].contains(el.querySelector('.thoughtknot-rail')), 'the types and ways are in the sheet');
  assert.ok(!el.querySelector('.thoughtknot-card-tools').querySelector('button'), 'no second row under the bar');
  assert.ok(el.querySelector('.thoughtknot-mini-map').hidden, 'no copy of a drawing wholly in view');
});

// proves: controls_sheet
test('choosing a thing turns it to Details at peek, and closing them turns it back to Controls', () => {
  tapKey(el, 'large');
  const details = el.querySelector('.thoughtknot-details');
  assert.ok(!details.hidden);
  assert.ok(details.parentElement === panes()[1], 'the details are in the Details tab');
  assert.ok(!details.classList.contains('thoughtknot-sheet'), 'not pinned to the screen on their own');
  assert.equal(selected(), 'Details');
  assert.ok(!tabs()[1].hidden && panes()[0].hidden && !panes()[1].hidden);
  assert.equal(stands(), 'peek', 'so the thing stays in sight');
  handle().click();
  tapKey(el, 'tablet');
  assert.ok(sheet().classList.contains('is-half'), 'a thing chosen next keeps the height');
  tabs()[0].click();
  assert.equal(selected(), 'Controls', 'its tabs turn it by hand');
  details
    .querySelectorAll('button')
    .find((b) => b.getAttribute('aria-label') === 'Close details')
    .click();
  assert.ok(details.hidden);
  assert.equal(selected(), 'Controls');
  assert.ok(tabs()[1].hidden);
});

// proves: controls_sheet
test('off a phone there is no sheet, and on one it lies over the foot of the drawing', async () => {
  env.uninstall();
  env = await load(); // a laptop's; uninstalled after
  const card = (await show(env, fence(GRAPH))).el;
  assert.ok(!card.querySelector('.thoughtknot-phone-sheet'));
  assert.ok(card.querySelector('.thoughtknot-corner').parentElement.classList.contains('thoughtknot-over'));
  const all = rules(readFileSync(new URL('../../../styles.css', import.meta.url), 'utf8'), 'thoughtknot');
  const over = { tag: 'div', classes: ['thoughtknot-over'] };
  const peek = { tag: 'div', classes: ['thoughtknot-phone-sheet', 'is-peek'], states: [], ancestors: [over] };
  assert.equal(winner(all, peek, 'position').value, 'absolute');
  assert.equal(winner(all, peek, 'transform').value, 'translateY(-100%)');
  assert.match(winner(all, peek, 'height').value, /0\.18 \* var\(--thoughtknot-room/);
  const tab = { tag: 'button', classes: ['thoughtknot-phone-sheet-tab'], states: [], ancestors: [peek, over] };
  assert.equal(winner(all, tab, 'min-height').value, '44px');
});
