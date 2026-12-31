// Fields on the note screen (#3346), pressed in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { usualCurrency } from '../web/note-field-add.js';
import { makeRegion, useRegion } from '../web/region.js';
import { addTranslation } from '../web/words.js';
import { saveField } from '../web/note-fields-data.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

async function open(t, options) {
  const fx = await openRealScreen(t, 'diary', options);
  const nameOf = (name) => fx.fields().find((f) => f.name === name);
  Object.assign(fx, {
    fields: () => fx.listed,
    readFields: async () => (fx.listed = (await fx.api('/api/core/research/fields')).fields),
    id: (name) => nameOf(name).id,
    box: (name) => fx.byKey(`value-${nameOf(name).id}`),
    props: () => JSON.parse(fx.repo.getNode('diary').properties_json),
    why: () => fx.all().find((el) => el.classList.contains('tk-f-why'))?._text,
  });
  /** Types into a box as a person does, and leaves it with Enter. */
  fx.fill = async (name, text) => {
    const box = fx.box(name);
    box.focus();
    if (box.tagName === 'SELECT') {
      box.value = text;
      box.onchange();
    } else {
      box.value = text;
      box.oninput();
      box.onkeydown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
    }
    await settle();
  };
  fx.typeIn = async (key, text) => {
    const input = fx.byKey(key);
    input.value = text;
    input.oninput?.();
    input.onblur?.();
    await settle();
  };
  /** Adds a field by name and kind, as the panel does. */
  fx.add = async (name, kind) => {
    await fx.press('add-field');
    await fx.typeIn('field-find', name);
    await fx.press(`new-${kind}`);
    await settle();
    await fx.readFields();
  };
  await fx.readFields();
  return fx;
}

test('a new field is made from its name and kind, gets the focus, and is filled in where it stands', async (t) => {
  const fx = await open(t);
  await fx.add('Plot', 'number');
  assert.ok(fx.doc.activeElement === fx.box('Plot'));
  assert.deepEqual(fx.props(), {});
  await fx.fill('Plot', '12.50');
  assert.deepEqual(fx.props(), { Plot: 12.5 });
  await fx.fill('Plot', '');
  assert.deepEqual(fx.props(), {});
  assert.ok(fx.box('Plot'), 'an emptied field stays in sight');
  await fx.pressKey('z');
  await settle();
  assert.deepEqual(fx.props(), {}, 'while a box has the focus, Undo belongs to it');
  fx.doc.activeElement = null;
  await fx.pressKey('z');
  await settle();
  assert.deepEqual(fx.props(), { Plot: 12.5 });
});

test('a value that does not fit is kept on screen with the reason, and nothing is saved', async (t) => {
  const fx = await open(t);
  await fx.add('Plot', 'number');
  await fx.fill('Plot', 'abc');
  assert.deepEqual(fx.props(), {});
  assert.equal(fx.box('Plot').value, 'abc');
  assert.equal(fx.why(), '"abc" is not a number.');
  const escape = async () => {
    fx.box('Plot').onkeydown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
    await settle();
  };
  await escape();
  assert.equal(fx.box('Plot').value, 'abc', 'Escape leaves the field and keeps what was typed');
  assert.equal(fx.why(), '"abc" is not a number.');
  const box = fx.box('Plot');
  box.focus();
  box.value = '7';
  box.oninput();
  await escape();
  assert.deepEqual(fx.props(), { Plot: 7 }, 'Escape saves');
  assert.equal(fx.why(), undefined);
});

test('half a word survives the note being drawn again, with the caret where it was', async (t) => {
  const fx = await open(t);
  await fx.add('Owner', 'text');
  const box = fx.box('Owner');
  Object.assign(box, { value: 'Ann', selectionStart: 2, selectionEnd: 2 });
  box.oninput();
  await fx.ws.load();
  assert.ok(fx.box('Owner') !== box);
  assert.equal(fx.box('Owner').value, 'Ann');
  assert.ok(fx.doc.activeElement === fx.box('Owner'));
  assert.equal(fx.box('Owner').selectionStart, 2);
  assert.deepEqual(fx.props(), {}, 'being replaced is not leaving');
});

test('the Dates set is linked: the end moves with the start, and one that is too early is refused', async (t) => {
  const fx = await open(t);
  await fx.press('add-field');
  await fx.press('set-dates');
  await settle();
  await fx.readFields();
  await fx.fill('Start', '2027-02-01');
  await fx.fill('Duration', '3');
  assert.deepEqual(fx.props(), { Duration: 3, End: '2027-02-03', Start: '2027-02-01' });
  assert.match(fx.said(), /End is now .*3/);
  await fx.fill('Start', '2027-02-10');
  assert.equal(fx.props().End, '2027-02-12');
  await fx.fill('End', '2027-02-01');
  assert.equal(fx.props().End, '2027-02-12');
  assert.equal(fx.box('End').value, '2027-02-01', 'what was typed stays');
  assert.match(fx.why(), /start/i);
  await fx.press('add-field');
  assert.ok(!fx.byKey('set-dates'), 'a set that is here is not offered again');
});

test('adding a set is one step of Undo, and it never takes over a name that means something else', async (t) => {
  const fx = await open(t);
  await fx.press('add-field');
  await fx.press('set-risk');
  await settle();
  await fx.readFields();
  assert.deepEqual(
    fx.fields().map((f) => [f.name, f.choices.map((c) => c.name)]),
    [
      ['Impact', ['Low', 'Medium', 'High']],
      ['Likelihood', ['Low', 'Medium', 'High']],
    ],
  );
  await fx.fill('Impact', 'High');
  assert.deepEqual(fx.props(), { Impact: 'High' });
  await fx.add('Done', 'text');
  await fx.press('add-field');
  await fx.press('set-task');
  await settle();
  assert.match(fx.said(), /"Done" is text here/);
  assert.equal((await fx.readFields()).length, 3);
});

test('a field is renamed, changes kind after asking, and is taken off or deleted from its panel', async (t) => {
  const fx = await open(t);
  await fx.add('Plot', 'text');
  await fx.fill('Plot', 'north');
  await fx.press(`field-${fx.id('Plot')}`);
  assert.ok(fx.isOpen('field'));
  await fx.typeIn('field-name', 'Bed');
  await fx.readFields();
  assert.equal(fx.fields()[0].name, 'Bed');
  assert.deepEqual(fx.props(), { Plot: 'north' }, 'no note is touched');
  await fx.press('kind-number');
  await settle();
  assert.match(fx.panel('field'), /1 value does not fit number:\s*"north" on diary/);
  assert.equal((await fx.readFields())[0].kind, 'text');
  await fx.press('kind-yes');
  await settle();
  assert.equal((await fx.readFields())[0].kind, 'number');
  assert.equal(fx.box('Bed').value, 'north');
  assert.equal(fx.why(), 'This is not a number.');
  await fx.press('field-off');
  await settle();
  assert.deepEqual(fx.props(), {});
  await fx.toastButton('Undo').onclick();
  await settle();
  assert.deepEqual(fx.props(), { Plot: 'north' });
  await fx.press(`field-${fx.id('Bed')}`);
  await fx.press('field-delete');
  await settle();
  assert.match(fx.said(), /Deleted Bed from 1 note\. It is in the Bin\./);
  assert.deepEqual(fx.props(), {});
});

test('choices are added, renamed and moved without touching a note', async (t) => {
  const fx = await open(t);
  await fx.add('Size', 'choice');
  assert.ok(fx.isOpen('field'), 'its choices are asked for at once');
  for (const name of ['Large', 'Small']) await fx.typeIn('choice-new', name);
  await fx.readFields();
  await fx.fill('Size', 'Small');
  await fx.typeIn('choice-1', 'Tiny');
  await fx.press('choice-up-1');
  await settle();
  assert.deepEqual(
    (await fx.readFields())[0].choices.map((c) => c.name),
    ['Tiny', 'Large'],
  );
  assert.deepEqual(fx.props(), { Size: 'Small' });
  assert.equal(fx.box('Size').value, 'Small');
});

test('a deleted field waits in the Bin with its values, and emptying the Bin counts it', async (t) => {
  const fx = await open(t);
  await fx.add('Plot', 'number');
  await fx.fill('Plot', '4');
  await fx.press(`field-${fx.id('Plot')}`);
  await fx.press('field-delete');
  await settle();
  const id = fx.id('Plot');
  await fx.press('more-bin');
  await settle();
  assert.match(fx.panel('bin'), /Plot\s+Field\. Deleted .* Held values of 1 note\./);
  await fx.press('bin-empty');
  assert.match(fx.panel('bin'), /Remove 1 field for good\?/);
  await fx.press(`back-${id}`);
  await settle();
  assert.deepEqual(fx.props(), { Plot: 4 });
  assert.match(fx.panel('bin'), /The Bin is empty/);
});

test('beside an assistant a value can be set, but what a field is can not be changed', async (t) => {
  const fx = await open(t, { assistant: true });
  await fx.add('Plot', 'number');
  await fx.fill('Plot', '4');
  assert.deepEqual(fx.props(), { Plot: 4 });
  await fx.press(`field-${fx.id('Plot')}`);
  assert.ok(!fx.byKey('field-name'));
  assert.ok(!fx.byKey('field-delete'));
  assert.ok(fx.byKey('field-off'));
  assert.match(fx.panel('field'), /Only you can rename/);
});

test('a value goes on top of a change to another part of the note, and not over one to the same field', async (t) => {
  const fx = await open(t);
  await fx.add('Plot', 'number');
  const change = (patch) => fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, patch);
  change({ title: 'Diary of the garden' });
  await fx.fill('Plot', '4');
  assert.deepEqual(fx.props(), { Plot: 4 });
  change({ properties_json: { Plot: 9 } });
  await fx.fill('Plot', '5');
  assert.deepEqual(fx.props(), { Plot: 9 });
  assert.equal(fx.box('Plot').value, '5');
  assert.ok(fx.why());
});

test('a ready-made set makes its fields in the language of the user, and uses the ones made in English', async (t) => {
  const fx = await open(t);
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const names = async () => (await fx.readFields()).map((f) => f.name).toSorted();
  await fx.add('owner', 'text');
  addTranslation('de', { 'noteFieldAdd.owner': 'Wer', 'noteFieldAdd.done': 'Fertig' });
  useRegion({}, { languages: ['de-DE'] });
  await fx.press('add-field');
  assert.match(fx.panel('add-field'), /owner, Progress, Fertig/);
  await fx.press('set-task');
  await settle();
  assert.deepEqual(await names(), ['Fertig', 'Progress', 'owner']);
  // The made-up language puts square brackets around its words, and the name of a field can hold none.
  useRegion({}, { languages: ['en-XA'] });
  await fx.press('add-field');
  await fx.press('set-money');
  await settle();
  assert.equal((await names()).length, 4);
});

test('a value that was cleared elsewhere while the user types is said to be cleared', async (t) => {
  const fx = await open(t);
  await fx.add('Plot', 'number');
  await fx.fill('Plot', '4');
  Object.assign(fx.box('Plot'), { value: '5' });
  fx.box('Plot').oninput();
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { properties_json: {} });
  fx.box('Plot').onblur();
  await settle();
  const [draft] = fx.ws.inner().local.fieldDrafts.values();
  assert.equal(draft.why, 'This was cleared while you were typing.');
  assert.ok(fx.all().some((el) => el._text === 'Keep "nothing"'));
});

test('a value that was stored while its answer got lost counts as saved, and as the user’s own', async (t) => {
  const fx = await open(t);
  await fx.add('Plot', 'number');
  await fx.fill('Plot', '4');
  const ctx = fx.ws.inner();
  const field = ctx.local.fields.find(({ name }) => name === 'Plot');
  const { api } = ctx;
  let isLost = true;
  ctx.api = async (url, opts) => {
    const out = await api(url, opts);
    if (!isLost || !url.endsWith('/fields/values')) return out;
    isLost = false;
    throw new Error('no answer');
  };
  const { ownWrites } = ctx.local;
  const own = [];
  ownWrites.set = (key, value) => (own.push(value), Map.prototype.set.call(ownWrites, key, value));
  await saveField(ctx, 'diary', field, '5', '4');
  assert.deepEqual([isLost, fx.props(), ctx.local.fieldDrafts.size, own], [false, { Plot: 5 }, 0, ['5']]);
});

test('half a word that is saved after the value changed elsewhere asks which one to keep', async (t) => {
  const fx = await open(t);
  await fx.add('Plot', 'number');
  await fx.fill('Plot', '4');
  Object.assign(fx.box('Plot'), { value: '5' });
  fx.box('Plot').oninput();
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { properties_json: { Plot: 9 } });
  await fx.ws.load();
  await settle();
  fx.box('Plot').onblur();
  await settle();
  assert.deepEqual(fx.props(), { Plot: 9 });
  assert.match(fx.why(), /changed to "9" while you were typing/);
  await fx.click(fx.all().find((el) => el.tagName === 'BUTTON' && el._text === 'Use "5"'));
  assert.deepEqual(fx.props(), { Plot: 5 });
  assert.equal(fx.why(), undefined);
});

test('money starts in the currency in use, or else the one of the place', () => {
  assert.equal(usualCurrency([], makeRegion({}, { languages: ['en-AU', 'en'] })), 'AUD');
  assert.equal(usualCurrency([], makeRegion({}, { languages: ['de-DE'] })), 'EUR');
  assert.equal(usualCurrency([], makeRegion({}, { languages: ['en'] })), 'USD');
  assert.equal(
    usualCurrency([{ kind: 'money', settings: { currency: 'NZD' } }], makeRegion({}, { languages: ['en-AU'] })),
    'NZD',
  );
});

test('a card shows its fields by name and in words, and the open note shows them once', async (t) => {
  const fx = await open(t);
  const made = async (input) => (await fx.api('/api/core/research/fields', { method: 'POST', body: input })).field;
  await made({ name: 'Cost', kind: 'money', settings: { currency: 'AUD' } });
  await made({ name: 'Done', kind: 'yesno' });
  fx.repo.updateNode('diary', 1, { properties_json: { Cost: -420.5, Done: true, Plot: 'x' } });
  await fx.readFields();
  const body = { expected_rev: 0, patch: { name: 'Bed' } };
  await fx.api(`/api/core/research/fields/${fx.id('Plot')}`, { method: 'PATCH', body });
  const grid = () =>
    fx
      .all()
      .filter((el) => /tk-mm-field-(?:key|val)/.test(el.className))
      .map((el) => el._text);
  await fx.ws.load();
  assert.deepEqual(grid(), []);
  await fx.ws.focusContainer('garden');
  assert.deepEqual(grid(), ['Cost', '-$420.50', 'Done', 'Yes', 'Bed', 'x']);
});

test('Enter in the panel saves once, and half a word there survives the panel being drawn again', async (t) => {
  const fx = await open(t);
  await fx.add('Plot', 'text');
  await fx.press(`field-${fx.id('Plot')}`);
  const box = fx.byKey('field-name');
  box.focus();
  box.value = 'Bed';
  box.oninput();
  box.onkeydown({ key: 'Enter', preventDefault() {} });
  await settle();
  assert.equal((await fx.readFields())[0].name, 'Bed');
  assert.ok(!/changed since/.test(fx.panel('field')), fx.panel('field'));
  const next = fx.byKey('field-name');
  next.focus();
  next.value = 'Bed 2';
  next.oninput();
  await fx.press('kind-number');
  await settle();
  assert.equal(fx.byKey('field-name').value, 'Bed 2');
  assert.equal((await fx.readFields())[0].name, 'Bed');
});

test('clearing one of three linked values says what else was cleared, and Undo puts both back', async (t) => {
  const fx = await open(t);
  await fx.press('add-field');
  await fx.press('set-dates');
  await settle();
  await fx.readFields();
  await fx.fill('Start', '2027-02-01');
  await fx.fill('Duration', '3');
  const all = { Duration: 3, End: '2027-02-03', Start: '2027-02-01' };
  await fx.fill('Duration', '');
  assert.deepEqual(fx.props(), { Start: '2027-02-01' });
  assert.match(fx.said(), /End was cleared\./);
  assert.ok(fx.box('End'), 'the emptied field stays in sight');
  await fx.toastButton('Undo').onclick();
  await settle();
  assert.deepEqual(fx.props(), all);
  await fx.press(`field-${fx.id('Duration')}`);
  await fx.press('field-off');
  await settle();
  assert.match(fx.said(), /Took Duration off diary\. End was cleared\./);
  assert.ok(fx.box('End'));
  await fx.toastButton('Undo').onclick();
  await settle();
  assert.deepEqual(fx.props(), all);
});

test('a text of several lines keeps them, and looking at it changes nothing', async (t) => {
  const fx = await open(t);
  await fx.add('Story', 'text');
  const { rev } = fx.repo.getNode('diary');
  fx.repo.updateNode('diary', rev, { properties_json: { Story: 'one\r\ntwo' } });
  await fx.ws.load();
  const box = fx.box('Story');
  assert.equal(box.tagName, 'TEXTAREA');
  box.focus();
  box.blur();
  await settle();
  assert.deepEqual(fx.props(), { Story: 'one\r\ntwo' });
  let isTaken = false;
  box.onkeydown({ key: 'Enter', preventDefault: () => (isTaken = true), stopPropagation() {} });
  assert.equal(isTaken, false, 'Enter is a new line there');
});

test('the Dates set makes a date that was deleted, and links a duration that is on its own', async (t) => {
  const fx = await open(t);
  await fx.add('Duration', 'duration');
  await fx.press('add-field');
  await fx.press('set-dates');
  await settle();
  await fx.readFields();
  const settings = () => fx.fields().find((f) => f.name === 'Duration').settings;
  assert.deepEqual([settings().start, settings().end], [fx.id('Start'), fx.id('End')]);
  await fx.press(`field-${fx.id('End')}`);
  await fx.press('field-delete');
  await settle();
  await fx.press('add-field');
  await fx.press('set-dates');
  await settle();
  await fx.readFields();
  assert.ok(fx.box('End'));
  assert.equal(settings().end, fx.id('End'));
});

test('the first name of a choice can be used again after it was renamed', async (t) => {
  const fx = await open(t);
  await fx.add('Size', 'choice');
  await fx.typeIn('choice-new', 'Small');
  await fx.typeIn('choice-0', 'Tiny');
  await fx.typeIn('choice-new', 'Small');
  const [{ choices }] = await fx.readFields();
  assert.deepEqual(
    choices.map((c) => c.name),
    ['Tiny', 'Small'],
  );
  assert.equal(choices[0].id, 'Small');
});

test('a name that is left by pressing a kind is saved, and so is the kind', async (t) => {
  const fx = await open(t);
  await fx.add('Plot', 'text');
  await fx.press(`field-${fx.id('Plot')}`);
  const [box, kind] = [fx.byKey('field-name'), fx.byKey('kind-number')];
  box.focus();
  box.value = 'Bed';
  box.oninput();
  await fx.pressKey('', { type: 'pointerdown' });
  box.blur();
  await settle();
  assert.ok(fx.byKey('kind-number') === kind, 'the button that is pressed is still there');
  await fx.pressKey('', { type: 'pointerup' });
  await fx.click(kind);
  await settle();
  const [field] = await fx.readFields();
  assert.deepEqual([field.name, field.kind], ['Bed', 'number']);
  assert.ok(!/changed since/.test(fx.panel('field')));
});

test('a choice that is renamed and then moved keeps its new name', async (t) => {
  const fx = await open(t);
  await fx.add('Size', 'choice');
  for (const name of ['Large', 'Small']) await fx.typeIn('choice-new', name);
  const up = fx.byKey('choice-up-1');
  const box = fx.byKey('choice-1');
  box.value = 'Tiny';
  box.oninput();
  box.onblur();
  await fx.click(up);
  await settle();
  const [{ choices }] = await fx.readFields();
  assert.deepEqual(
    choices.map((c) => c.name),
    ['Tiny', 'Large'],
  );
});

test('a name that is refused after the panel was closed is still reported', async (t) => {
  const fx = await open(t);
  await fx.add('Plot', 'text');
  await fx.add('Bed', 'text');
  await fx.press(`field-${fx.id('Plot')}`);
  const box = fx.byKey('field-name');
  box.value = 'Bed';
  box.oninput();
  box.onblur();
  await fx.press(`field-${fx.id('Plot')}`);
  await settle();
  assert.ok(!fx.isOpen('field'));
  assert.match(fx.said(), /That was not changed\./);
});

test('leaving a value that does not fit keeps the focus on what comes next', async (t) => {
  const fx = await open(t);
  await fx.add('Plot', 'number');
  await fx.add('Owner', 'text');
  const box = fx.box('Plot');
  box.focus();
  box.value = 'abc';
  box.oninput();
  box.blur();
  fx.box('Owner').focus();
  await settle();
  assert.match(fx.why(), /"abc" is not/);
  assert.ok(fx.doc.activeElement === fx.box('Owner'));
});

test('a text of several lines counts as something on the page', async (t) => {
  const fx = await open(t);
  await fx.add('Story', 'text');
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { properties_json: { Story: 'one\ntwo' } });
  await fx.ws.load();
  await settle();
  assert.equal(fx.box('Story').tagName, 'TEXTAREA');
  assert.ok(!fx.all().some((el) => /Nothing here/.test(el._text)));
});

test('a press that ends in a menu of the browser holds nothing up', async (t) => {
  const fx = await open(t);
  await fx.add('Owner', 'text');
  for (const type of ['contextmenu', 'keydown']) {
    await fx.pressKey('', { type: 'pointerdown' });
    await fx.pressKey('a', { type, ctrlKey: false });
    await fx.fill('Owner', type);
    assert.equal(fx.props().Owner, type);
  }
});
