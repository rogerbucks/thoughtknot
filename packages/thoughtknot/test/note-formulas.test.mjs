// Formulas in the note screen (#3346), pressed and typed as a person would.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cellOf } from '../web/field-cells.js';
import { openTable, settle } from './note-table-fixture.mjs';

const press = async (fx, key) => {
  await fx.press(key);
  await settle();
};
/** The formula of a note, or else its value. */
const stored = (fx, id = 'gate') => {
  const { formula, value } = cellOf(fx.props(id), { key: 'Cost', kind: 'money' });
  return formula ?? value ?? undefined;
};
const draft = (fx, text) => {
  const box = fx.byKey('formula-text');
  box.value = text;
  box.oninput();
  return box;
};
const said = (fx) => fx.all().find((el) => el.classList.contains('tk-fx-said'))._text;

test('a formula is typed in a cell, shows its answer, and opens as a formula again', async (t) => {
  const fx = await openTable(t);
  await fx.type('seeds', 'Cost', '=3*0.335');
  assert.equal(fx.text('seeds', 'Cost'), '$1.01');
  assert.ok(fx.cell('seeds', 'Cost').querySelector('.tk-fx'));
  assert.equal(fx.byKey(`total-jobs|${fx.ids.Cost}`).children[1]._text, '$421.51', 'the total counts the answer');
  fx.cell('seeds', 'Cost').focus();
  await fx.key(fx.cell('seeds', 'Cost'), 'Enter');
  assert.equal(fx.box('seeds', 'Cost').value, '=3*0.335');
  await fx.key(fx.box('seeds', 'Cost'), 'Escape');
  assert.equal(stored(fx, 'seeds'), '=3*0.335');
});

test('a mistake stands in the cell in plain words, and what can not be read is kept there', async (t) => {
  const fx = await openTable(t);
  const why = () => fx.cell('seeds', 'Cost').querySelector('.tk-t-why')._text;
  await fx.type('seeds', 'Cost', '=1/0');
  assert.equal(why(), "Can't divide by 0.");
  await fx.type('seeds', 'Cost', '=[Nope]');
  assert.equal(why(), 'There is no field called Nope.');
  assert.equal(stored(fx, 'seeds'), '=1/0');
  assert.equal(fx.text('seeds', 'Cost'), '=[Nope]');
  await fx.type('seeds', 'Cost', '=[Cost]+1');
  assert.match(why(), /circle/);
});

test('the button beside the box goes on in the panel, where a field is put in by pressing it', async (t) => {
  const fx = await openTable(t);
  fx.cell('gate', 'Due').focus();
  await fx.key(fx.cell('gate', 'Due'), 'Enter');
  await press(fx, 'cell-formula');
  assert.ok(!fx.box('gate', 'Due'));
  const box = draft(fx, '=');
  box.setSelectionRange?.(1, 1);
  assert.match(said(fx), /Such as/);
  draft(fx, '="2027-03-01"');
  assert.match(said(fx), /words/);
  await press(fx, 'put-[Cost]');
  assert.match(fx.byKey('formula-text').value, /\[Cost\]/);
  draft(fx, '=[Cost');
  assert.equal(said(fx), 'A square bracket is missing.');
  await press(fx, 'formula-save');
  assert.equal(fx.props('gate').Due, '2027-02-01', 'one that can not be read is not saved');
});

test('leaving the panel saves, and one that is not finished waits there', async (t) => {
  const fx = await openTable(t);
  const { rev } = fx.repo.getNode('jobs');
  fx.repo.updateNode('jobs', rev, { properties_json: { ...fx.props('jobs'), Cost: 420.5 } });
  await fx.ws.load();
  const open = async () => {
    await press(fx, `field-${fx.ids.Cost}`);
    await press(fx, 'field-formula');
  };
  await open();
  draft(fx, '=[Co').onblur({});
  await settle();
  assert.equal(stored(fx, 'jobs'), 420.5);
  await open();
  assert.equal(fx.byKey('formula-text').value, '=[Co');
  draft(fx, '=2*4').onblur({});
  await settle();
  assert.equal(stored(fx, 'jobs'), '=2*4');
  draft(fx, '==2*4+0').onblur({});
  await settle();
  assert.equal(stored(fx, 'jobs'), '=2*4+0', 'the panel is still open, so it goes on');
  await press(fx, 'formula-close');
  const answer = fx.byKey(`value-${fx.ids.Cost}`);
  assert.match(answer.getAttribute('aria-label'), /^Cost: \$8\. Change the formula$/);
  await press(fx, `value-${fx.ids.Cost}`);
  await press(fx, 'formula-remove');
  assert.equal(stored(fx, 'jobs'), undefined);
  fx.doc.activeElement = null;
  await fx.pressKey('z');
  await settle();
  assert.equal(stored(fx, 'jobs'), '=2*4+0');
});

test('what was typed in a cell goes along to the panel, and what was refused there is over once it is put right', async (t) => {
  const fx = await openTable(t);
  const cell = () => fx.cell('seeds', 'Cost');
  await fx.type('seeds', 'Cost', '=[Nope]');
  cell().focus();
  await fx.key(cell(), 'Enter');
  await press(fx, 'cell-formula');
  assert.equal(fx.byKey('formula-text').value, '=[Nope]');
  draft(fx, '=2*4');
  await press(fx, 'formula-save');
  assert.equal(fx.text('seeds', 'Cost'), '$8');
  assert.ok(!cell().querySelector('.tk-t-why'));
  cell().focus();
  await fx.key(cell(), '7');
  fx.box('seeds', 'Cost').value = '777';
  await press(fx, 'cell-formula');
  assert.equal(fx.byKey('formula-text').value, '=777');
});

test('a formula that has no answer yet keeps its field in sight', async (t) => {
  const fx = await openTable(t);
  await fx.type('gate', 'Cost', '=[Due]-[Due]');
  const { field } = await fx.api('/api/core/research/fields', {
    method: 'POST',
    body: { name: 'Plot', kind: 'number' },
  });
  await fx.api('/api/core/research/fields/values', {
    method: 'POST',
    body: {
      changes: [
        { node_id: 'jobs', expected_rev: fx.repo.getNode('jobs').rev, set: { [field.id]: '=[Cost]*2' } },
        { node_id: 'seeds', expected_rev: fx.repo.getNode('seeds').rev, set: { [field.id]: '=[Cost]*2' } },
      ],
    },
  });
  await fx.ws.load();
  assert.match(fx.byKey(`value-${field.id}`).getAttribute('aria-label'), /^Plot: no answer/);
  assert.ok(fx.byKey(`head-jobs|${field.id}`), 'and its column');
});

test('formulas are pasted, sorted and filtered by their answers', async (t) => {
  const fx = await openTable(t);
  await fx.paste(fx.cell('gate', 'Cost'), '=5*2\n=A1+1');
  assert.equal(stored(fx), '=5*2');
  assert.equal(stored(fx, 'seeds'), undefined);
  assert.ok(fx.all().some((el) => /1 cell left as before/.test(el._text)));
  await fx.type('seeds', 'Cost', '9');
  await press(fx, 'options');
  await press(fx, 'options-group');
  await press(fx, `group-by-${fx.ids.Cost}`);
  const heads = fx.all().filter((el) => el.classList.contains('tk-g-name'));
  assert.deepEqual(
    heads.map((el) => el._text),
    ['$9', '$10'],
  );
});

test('what was typed over a formula in an older version wins, and the user says which one to keep', async (t) => {
  const fx = await openTable(t);
  const typeOver = async (id, cost) => {
    fx.repo.updateNode(id, fx.repo.getNode(id).rev, { properties_json: { ...fx.props(id), Cost: cost } });
    await fx.ws.load();
  };
  await fx.type('seeds', 'Cost', '=2*4');
  assert.equal(fx.props('seeds').Cost, 8, 'an older version shows the answer');
  await typeOver('seeds', 9);
  const sign = () => fx.cell('seeds', 'Cost').querySelector('.tk-fx');
  assert.equal(fx.text('seeds', 'Cost'), '$9');
  assert.equal(sign().getAttribute('aria-label'), 'Typed over a formula');
  const ask = async () => {
    fx.cell('seeds', 'Cost').focus();
    await fx.key(fx.cell('seeds', 'Cost'), 'Enter');
    await press(fx, 'cell-formula');
  };
  await ask();
  assert.equal(fx.byKey('formula-text').value, '=2*4');
  assert.equal(fx.byKey('formula-remove').getAttribute('aria-label'), 'Keep $9');
  await press(fx, 'formula-save');
  assert.equal(fx.text('seeds', 'Cost'), '$8');
  await typeOver('seeds', 9);
  await ask();
  await press(fx, 'formula-remove');
  assert.equal(fx.text('seeds', 'Cost'), '$9');
  assert.equal(sign(), null);
  assert.equal(fx.props('seeds')._formulas, undefined);
  // The same on a note that is open, under its title. One that was emptied asks too.
  await fx.api('/api/core/research/fields/values', {
    method: 'POST',
    body: {
      changes: [{ node_id: 'jobs', expected_rev: fx.repo.getNode('jobs').rev, set: { [fx.ids.Cost]: '=2*4' } }],
    },
  });
  await typeOver('jobs', undefined);
  await press(fx, `value-ask-${fx.ids.Cost}`);
  assert.equal(fx.byKey('formula-remove').getAttribute('aria-label'), 'Keep it empty');
  await press(fx, 'formula-save');
  assert.equal(stored(fx, 'jobs'), '=2*4');
});
