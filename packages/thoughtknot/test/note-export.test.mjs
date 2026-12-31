// Saving a table as a file (#3346): what is in it, what it says is not, and who can ask for it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { leftOut } from '../web/note-export.js';
import { tableText } from '../web/table-text.js';
import { openTable, settle } from './note-table-fixture.mjs';

/** The browser's own way to pick a place for a file. */
function picker(fx, fail = null) {
  const out = { name: null, text: '' };
  const file = { write: async (text) => (out.text += text), close: async () => {} };
  const view = {
    showSaveFilePicker: async ({ suggestedName }) => {
      if (fail) throw fail;
      out.name = suggestedName;
      return { createWritable: async () => file };
    },
  };
  view.self = view.top = view;
  fx.doc.defaultView = view;
  return out;
}
const words = (fx) => fx.all().map((el) => el._text ?? '');
const open = async (fx) => {
  await fx.press('more');
  await fx.press('more-export');
  await settle();
};

test('the file holds plain values under clear headings, and nothing a spreadsheet would run', async (t) => {
  const fx = await openTable(t);
  fx.repo.updateNode('gate', fx.repo.getNode('gate').rev, { title: '=HYPERLINK("x"), "gate"' });
  await fx.type('seeds', 'Cost', '=1000/3');
  await fx.ws.load();
  const out = picker(fx);
  await open(fx);
  await fx.press('export-save');
  await settle();
  assert.equal(out.name, 'jobs.csv');
  const [head, ...rows] = out.text
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split('\r\n');
  assert.match(head, /^Name,Cost \(AUD\),/);
  assert.ok(
    rows.some((r) => r.startsWith(`"'=HYPERLINK(""x""), ""gate""",420.5,`)),
    rows[0],
  );
  assert.ok(
    rows.some((r) => r.startsWith('seeds,333.33,')),
    rows[1],
  );
  assert.ok(!fx.isOpen('export'));
});

test('it says what is left out, and that the file of a private note is not protected', async (t) => {
  const fx = await openTable(t);
  await fx.type('seeds', 'Cost', '=1/0');
  await open(fx);
  assert.ok(words(fx).includes('the answers of formulas with a mistake, on 1 row'));
  assert.ok(!words(fx).some((text) => /not be protected|may be missing/.test(text)));
  fx.zone = 'private';
  await fx.press('export-close');
  await open(fx);
  assert.ok(words(fx).some((text) => /not be protected/.test(text)));
  picker(fx, Object.assign(new Error('stopped'), { name: 'AbortError' }));
  await fx.press('export-save');
  await settle();
  assert.ok(fx.isOpen('export'), 'stopping changes nothing');
});

test('an assistant can not ask for the file', async (t) => {
  const fx = await openTable(t, { assistant: true });
  await fx.press('more');
  assert.ok(!fx.byKey('more-export'));
});

test('an empty table is a line of headings', () => {
  assert.equal(tableText({ cols: [{ name: 'A;b', kind: 'text' }], nodes: [] }), '\uFEFF"A;b"\r\n');
});

test('it says so when the screen could not load every row', () => {
  const about = { note: { id: 'n' }, cols: [], nodes: [], own: [] };
  const local = { fields: [], placements: [], noteOptions: [], triedOptions: new Map(), itemsIn: new Map() };
  const words = (isCut) => leftOut({ local: { ...local, isCut }, coreBase: () => '' }, about).join();
  assert.match(words({ placements: true }), /may be missing/);
  assert.doesNotMatch(words({}), /may be missing/);
});
