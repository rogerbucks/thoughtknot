// Requirements: container_layouts, storage_contract
// Moving, sizing, hiding, spacing and zoom (#3398): Undo puts every row back, and what is dragged has a button too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every row that is not deleted, of every table with something of the user's in it. */
function rowsOf(fx) {
  const { db } = fx.db;
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  // The change log and its counter only go up, and the search index is made from the rest.
  const own = tables.map(({ name }) => name).filter((name) => !/^(?:sqlite_|revisions$|vault_meta$|.*fts)/.test(name));
  const changing = new Set(['rev', 'updated_at', 'updated_by_kind']);
  return own.map((name) => {
    const rows = db.prepare(`SELECT * FROM "${name}"`).all();
    const live = rows
      .filter((row) => !row.deleted_at)
      .map((row) => JSON.stringify(row, (k, v) => (changing.has(k) ? undefined : v)));
    return `${name}: ${live.sort().join('\n')}`;
  });
}

/** The keys to press for each change. `of` is the item that is selected first. */
const CHANGES = Object.freeze([
  { name: 'earlier in a list', layout: 'flow', of: 'diary', keys: ['item-more', 'item-order-earlier'] },
  { name: 'a height', layout: 'flow', of: 'diary', keys: ['item-more', 'item-size', 'size-fixed'] },
  { name: 'a width', layout: 'grid', of: 'diary', keys: ['item-more', 'item-size', 'size-across-12'] },
  { name: 'only the title', layout: 'flow', of: 'diary', keys: ['item-more', 'item-mini'] },
  { name: 'only titles', layout: 'flow', keys: ['more', 'all-mini'] },
  { name: 'more space', layout: 'grid', keys: ['more', 'note-space', 'space-2.5'] },
  { name: 'along a map', layout: 'spatial', of: 'diary', keys: ['item-more', 'item-map-right'] },
  { name: 'a width on a map', layout: 'spatial', of: 'diary', keys: ['item-more', 'item-size', 'size-w-340'] },
  { name: 'all of a note scaled', layout: 'spatial', of: 'jobs', keys: ['item-more', 'item-size', 'size-scale-150'] },
  { name: 'more space on a map', layout: 'spatial', keys: ['more', 'note-space', 'space-2.5'] },
  { name: 'no magnets', layout: 'spatial', keys: ['more', 'note-magnets'] },
  { name: 'a zoom that is kept', layout: 'flow', keys: ['zoom', 'zoom-keep-fit'] },
]);

test('each change is taken back by one Undo, and every row is as it was', async (t) => {
  for (const { name, layout, of, keys } of CHANGES) {
    await t.test(name, async (tt) => {
      const fx = await openRealScreen(tt, 'garden');
      fx.repo.updateNode('garden', 1, { default_layout: layout });
      await fx.ws.load();
      const before = rowsOf(fx);
      if (of) fx.ws.inner().selectItem(of);
      for (const key of keys) await fx.press(key);
      await rest();
      assert.notDeepEqual(rowsOf(fx), before, 'it changed something');
      await fx.pressKey('z');
      await rest();
      assert.deepEqual(rowsOf(fx), before);
    });
  }
});

/**
 * Every part of the note screen that is dragged, and the keys or buttons that do the same. Each of those has to be in a
 * test, here or in the one of that part.
 */
const ALSO = Object.freeze({
  'note-screen-drag.js': ["'item-order-earlier'", "'item-map-right'"],
  'note-screen-sizer.js': ["'size-fixed'", "'size-across-12'", "'size-w-340'", "'size-scale-150'"],
  'note-turn-map.js': ["'item-turn-by15'", "pressKey('.'"],
  // Moving around a zoomed note is scrolling, which the keys and the scrollbars do.
  'note-screen-zoom-moves.js': ["pressKey('+'", "'zoom-200'"],
  'note-column.js': ["'col-wider'"],
  'note-tab-drag.js': ["press('view-left')"],
  'note-screen-lines.js': ["'line-down'", "'line-automatic'"],
  // The playhead, a moment, an effect and a dot.
  'note-timeline-drag.js': [
    "byKey('tl-ruler'), 'ArrowRight'",
    "'tl-moment-later'",
    "keyOf(fx, 'tl-e-'), 'ArrowRight'",
    "dots.at(-1), 'ArrowRight'",
  ],
  'note-ink-way.js': ["byKey('tl-ink-way')"],
  'note-ink-move-box.js': ["['+', '.', '.']) press(key)", "['size', '2']"],
  'note-timeline-fine.js': ["press('tl-move-right')"],
  'note-screen-highlight-bar.js': ["press('hl-end1')"],
  'note-screen-ink-drag.js': ["pressKey('ArrowRight'"],
  'note-ink-join.js': ["press('ink-near')"],
  'note-screen-ink-full-work.js': ["fx.key('ArrowRight')"],
});

test('nothing on the note screen can only be done by dragging', () => {
  const read = (folder, isIts) =>
    fs
      .readdirSync(new URL(folder, import.meta.url))
      .filter((file) => isIts.test(file))
      .map((file) => [file, fs.readFileSync(new URL(folder + file, import.meta.url), 'utf8')]);
  const dragged = read('../web/', /^(?:note|item|kept|word)-.*\.js$/)
    .filter(([, code]) => /pointermove/.test(code))
    .map(([file]) => file);
  assert.deepEqual(dragged.sort(), Object.keys(ALSO).sort(), 'say in ALSO what does the same without dragging');
  // Without the list above, which has them all.
  const tests = read('./', /\.test\.mjs$/).map(([, code]) => code.split('const ALSO =')[0]);
  for (const [file, ways] of Object.entries(ALSO)) {
    for (const way of ways)
      assert.ok(
        tests.some((code) => code.includes(way)),
        `${file}: no test has ${way}`,
      );
  }
});
