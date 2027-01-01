// Requirements: container_layouts
// What picking up, dragging and letting go of an item may cost (#3538). It counts work and not time, so that a busy
// machine does not fail it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { placeFor } from '../web/item-size.js';
import { onItems } from '../web/kept-ink.js';
import { mapFor } from '../web/note-screen-map.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const WEB = new URL('../web/', import.meta.url);
const sheets = readdirSync(WEB)
  .filter((name) => name.endsWith('.css'))
  .map((name) => [name, readFileSync(new URL(name, WEB), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]);

test('a drawing looks along its line only for the items that are near it', () => {
  const at = (left, top) => ({ at: { left, top, right: left + 200, bottom: top + 100 } });
  const readsFor = (items) => {
    let reads = 0;
    const line = Array.from({ length: 200 }, (_, i) => [i * 2, 50]);
    const counted = new Proxy(line, {
      get: (all, key) => {
        if (/^\d+$/.test(String(key))) reads += 1;
        return Reflect.get(all, key);
      },
    });
    return { on: onItems([counted], items), reads };
  };
  const near = [at(0, 0), at(250, 0)];
  const far = Array.from({ length: 1000 }, (_, i) => at((i % 20) * 300, 400 + Math.floor(i / 20) * 200));
  const [few, many] = [readsFor(near), readsFor([...near, ...far])];
  assert.deepEqual(few.on, near);
  assert.deepEqual(many.on, near);
  assert.equal(many.reads, few.reads, '1,000 items far away cost nothing more');
});

test('no style makes the browser look at every item again when one is picked up', () => {
  for (const [name, css] of sheets) {
    assert.doesNotMatch(css, /\.is-dragging \*/, `${name}: name the element instead of *`);
    for (const [, body] of css.matchAll(/\.tk-note-screen\.is-dragging\s*\{([^}]*)\}/g)) {
      assert.doesNotMatch(body, /user-select/, `${name}: every item takes it over from the screen`);
    }
    assert.doesNotMatch(css, /\.is-dragging [^{},]*\.tk-slot[^{},]*:hover/, `${name}: use stays-shut`);
  }
});

test('what is under a dragged item stays shut until it is let go, and no words are selected', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.updateNode('garden', 1, { default_layout: 'spatial' });
  await fx.ws.load();
  const slots = [...mapFor(fx.ws.inner(), 'garden').children];
  const itemOf = (id) => slots.find((slot) => placeFor(slot)?.child_id === id).children.find((el) => el.dataset.nodeId);
  const [jobs, diary] = ['jobs', 'diary'].map(itemOf);
  const isShut = (el) => el.closest('.tk-slot').classList.contains('stays-shut');
  const selects = async () => {
    let isStopped = false;
    await fx.point('selectstart', diary, { preventDefault: () => (isStopped = true), stopImmediatePropagation() {} });
    return !isStopped;
  };
  assert.equal(await selects(), true);
  await fx.point('pointerdown', jobs);
  await fx.point('pointermove', diary, { clientX: 300, clientY: 300 });
  assert.deepEqual([jobs, diary].map(isShut), [true, true]);
  assert.equal(await selects(), false);
  await fx.point('pointercancel', diary);
  assert.deepEqual([jobs, diary].map(isShut), [false, false]);
  assert.equal(await selects(), true);
});
