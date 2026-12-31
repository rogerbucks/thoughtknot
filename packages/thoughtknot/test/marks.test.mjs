// Requirements: container_layouts, storage_contract
// Highlights on the words of a note: keeping, changing and removing them, alone or together with new words (#3377).
import assert from 'node:assert/strict';
import test from 'node:test';
import { saveMarks } from '../src/core-repo-marks.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const by = 'by=device-of-the-mac';
const TEXT = 'Turn the soil.\nWater the soil 🌱 twice.';
const post = (fx, at, body, more = '') => fx.api(`${HERE}${at}?${by}${more}`, { method: 'POST', body });
const marks = async (fx) => (await fx.api(`${HERE}/marks`)).marks;
const revisions = (fx) => fx.db.db.prepare('SELECT COUNT(*) AS n FROM revisions').get().n;

async function start(t, content = { note: TEXT }) {
  const fx = await open(t);
  fx.repo.updateNode('diary', 1, { content_json: content });
  return fx;
}

/** A highlight on the given words, counted from 0 where they are there more than once. */
function on(words, { nth = 0, text = TEXT, part = 'note', color = 'yellow' } = {}) {
  let start = -1;
  for (let i = 0; i <= nth; i += 1) start = text.indexOf(words, start + 1);
  return { part, start, end: start + words.length, words, color };
}
let made = 0;
const add = (words, more) => ({ id: `mark-0000${(made += 1)}`, ...on(words, more) });
/** A change to a highlight as the screen has it. */
const move = ({ id, seen }, words, more = {}) => ({ id, seen, ...on(words, more), color: more.color });
const drop = ({ id, seen }) => ({ id, seen });

const save = (fx, body, more) =>
  post(fx, '/marks', { node_id: 'diary', expected_rev: fx.repo.getNode('diary').rev, ...body }, more);

async function step(fx, kind) {
  const next = await fx.api(`${HERE}/steps?${by}`);
  return { label: next[kind].label, ...(await post(fx, `/steps/${kind}`, { step: next[kind].step })) };
}

test('a highlight keeps its place, its words and the words around them, and the note stays as it was', async (t) => {
  const fx = await start(t);
  const before = fx.repo.getNode('diary');
  const { node, marks: saved } = await save(fx, { add: [add('soil', { nth: 1, color: 'green' })] });
  assert.deepEqual(fx.repo.getNode('diary'), before);
  assert.equal(node.rev, before.rev);
  const [mark] = saved;
  assert.deepEqual([mark.words, mark.color, mark.node_id], ['soil', 'green', 'diary']);
  assert.deepEqual(mark.place, { part: 'note', start: 25, end: 29 });
  assert.deepEqual(await marks(fx), saved);
  const row = fx.db.db.prepare('SELECT * FROM spans').get();
  const locator = JSON.parse(row.locator_json);
  assert.deepEqual([locator.start_line, locator.end_line], [2, 2]);
  assert.deepEqual([locator.mark.before, locator.mark.after], ['Turn the soil.\nWater the ', ' 🌱 twice.']);
});

test('a highlight is recoloured, moved and removed, and each can be undone and done again', async (t) => {
  const fx = await start(t);
  let [mark] = (await save(fx, { add: [add('soil')] })).marks;
  [mark] = (await save(fx, { change: [move(mark, 'soil', { color: 'pink' })] })).marks;
  [mark] = (await save(fx, { change: [move(mark, 'the soil')] })).marks;
  await save(fx, { remove: [drop(mark)] });
  assert.deepEqual(await marks(fx), []);
  const now = async () => (await marks(fx)).map((m) => `${m.words} ${m.color}`);
  const back = [
    ['Removed a highlight from "diary"', ['the soil pink']],
    ['Changed a highlight in "diary"', ['soil pink']],
    ['Changed a highlight in "diary"', ['soil yellow']],
    ['Highlighted "diary"', []],
  ];
  for (const [label, left] of back) {
    assert.equal((await step(fx, 'undo')).label, label);
    assert.deepEqual(await now(), left);
  }
  for (const left of [['soil yellow'], ['soil pink'], ['the soil pink'], []]) {
    await step(fx, 'redo');
    assert.deepEqual(await now(), left);
  }
});

test('new words and the places of the highlights in them are saved and undone in one go', async (t) => {
  const fx = await start(t);
  const { marks: old } = await save(fx, { add: [add('Water'), add('twice')] });
  const text = `First. ${TEXT.replace('twice', 'daily')}`;
  const [water, twice] = old;
  const body = {
    content_json: { note: text },
    change: [move(water, 'Water', { text })],
    remove: [drop(twice)],
    add: [add('daily', { text })],
  };
  const { node } = await save(fx, body);
  assert.equal(JSON.parse(node.content_json).note, text);
  assert.deepEqual(
    (await marks(fx)).map((m) => [m.words, text.slice(m.place.start, m.place.end)]),
    [
      ['Water', 'Water'],
      ['daily', 'daily'],
    ],
  );
  await step(fx, 'undo');
  assert.equal(JSON.parse(fx.repo.getNode('diary').content_json).note, TEXT);
  assert.deepEqual(await marks(fx), old);
});

test('several saves of one spell of typing are one step', async (t) => {
  const fx = await start(t);
  const { marks: old } = await save(fx, { add: [add('soil')] });
  let [mark] = old;
  for (const text of [`A ${TEXT}`, `A b ${TEXT}`, `A b c ${TEXT}`]) {
    const change = [move(mark, 'soil', { text })];
    [mark] = (await save(fx, { content_json: { note: text }, change }, '&step=typing-1')).marks;
  }
  const logged = fx.db.db.prepare("SELECT op FROM revisions WHERE table_name = 'spans' AND tx_id LIKE '%typing-1%'");
  assert.equal(logged.all().length, 1, 'one row in the log, however often it was saved');
  await step(fx, 'undo');
  assert.deepEqual(await marks(fx), old);
  assert.equal(JSON.parse(fx.repo.getNode('diary').content_json).note, TEXT);
});

test('when anything is wrong, neither the words nor a highlight is changed', async (t) => {
  const fx = await start(t);
  const [mark] = (await save(fx, { add: [add('soil')] })).marks;
  const place = move(mark, 'soil');
  const [before, count] = [fx.repo.getNode('diary'), revisions(fx)];
  const wrong = [
    { add: [{ ...add('soil'), words: 'sand' }] },
    { add: [{ ...add('soil'), end: 9000 }] },
    { add: [{ ...add('soil'), start: 9.5 }] },
    { add: [{ ...add('soil'), color: 'red; background: url(x)' }] },
    { add: [{ ...add('soil'), part: 'fields' }] },
    { add: [{ ...add('soil'), part: 'b0' }] },
    { add: [{ ...add('🌱'), end: on('🌱').start + 1, words: '🌱'.slice(0, 1) }] },
    { add: [add(' ')] },
    { add: 'soil' },
    { add: [null] },
    { add: [on('soil')] },
    { add: [{ ...add('Water'), id: mark.id }] },
    { remove: [mark.id] },
    { remove: [{ id: 'no-such-highlight', seen: mark.seen }] },
    { remove: [{ id: mark.id, seen: 'older' }] },
    { change: [{ ...place, seen: undefined }] },
    { change: [place], remove: [drop(mark)] },
    { change: [place], expected_rev: before.rev + 1 },
    { change: [place], node_id: 'jobs', expected_rev: 1 },
  ];
  for (const body of wrong) {
    await assert.rejects(save(fx, { content_json: { note: TEXT }, ...body }), JSON.stringify(body));
  }
  assert.deepEqual(fx.repo.getNode('diary'), before);
  assert.deepEqual(await marks(fx), [mark]);
  assert.equal(revisions(fx), count);
});

test('highlighting leaves the check, and new words take it off', async (t) => {
  const fx = await start(t);
  const { nodes } = await fx.api(`${HERE}/nodes?fingerprints=true`);
  const items = nodes.filter((n) => n.id === 'diary').map(({ id, fingerprint }) => ({ id, fingerprint }));
  await post(fx, '/checks', { note_id: 'garden', items });
  assert.equal(fx.repo.getNode('diary').trust_status, 'official');
  await save(fx, { add: [add('soil')] });
  assert.equal(fx.repo.getNode('diary').trust_status, 'official');
  await save(fx, { content_json: { note: 'New.' } });
  assert.notEqual(fx.repo.getNode('diary').trust_status, 'official');
});

test('a highlight that came with a source is left alone, and so is a locked block', async (t) => {
  const block = (text, more) => ({ type: 'rich_text', text, ...more });
  const fx = await start(t, { blocks: [block('Open words.')] });
  fx.repo.createSpan({
    node_id: 'diary',
    span_type: 'text_block_range',
    source_file: 'a.md',
    locator_json: { start_line: 1, end_line: 2 },
  });
  assert.deepEqual(await marks(fx), []);
  const [source] = fx.db.db.prepare('SELECT span_id FROM spans').all();
  await assert.rejects(save(fx, { remove: [{ id: source.span_id, seen: '' }] }));
  const text = 'Open words.';
  const { marks: old } = await save(fx, { add: [add('words', { text, part: 'b0' })] });
  assert.equal(old.length, 1);
  const locked = JSON.stringify({ blocks: [block('Secret words.', { privacy_tier: 'tier1_private' })] });
  fx.db.db.prepare('UPDATE nodes SET content_json = ? WHERE id = ?').run(locked, 'diary');
  await assert.rejects(save(fx, { add: [add('Secret', { text: 'Secret words.', part: 'b0' })] }));
});

test('an assistant can read highlights, and can not change them', async (t) => {
  const fx = await start(t);
  await save(fx, { add: [add('soil')] });
  const count = revisions(fx);
  const body = { node_id: 'diary', expected_rev: fx.repo.getNode('diary').rev, add: [add('Water')] };
  const ai = { actorKind: 'ai', actorId: 'mcp', source: 'mcp_core' };
  assert.throws(() => saveMarks(fx.repo, body, ai), { code: 'forbidden' });
  assert.deepEqual([revisions(fx), (await marks(fx)).length], [count, 1]);
});

test('words that went behind a lock, or are gone, are not given to an assistant', async (t) => {
  const block = (text, more) => ({ type: 'rich_text', text, ...more });
  const text = 'The gate code is 1234.';
  const fx = await start(t, { blocks: [block('Intro.'), block(text)] });
  await save(fx, { add: [add('1234', { text, part: 'b1' })] });
  const asked = async () => (await fx.assistant(`${HERE}/marks`)).marks.map((mark) => mark.words);
  const put = (blocks) =>
    fx.db.db.prepare('UPDATE nodes SET content_json = ? WHERE id = ?').run(JSON.stringify({ blocks }), 'diary');
  assert.deepEqual(await asked(), ['1234']);
  put([block('Intro.'), block('The gate has no code.')]);
  assert.deepEqual(await asked(), []);
  assert.equal((await marks(fx)).length, 1, 'the user can still place it');
  for (const blocks of [
    [block('Intro.'), block(text, { privacy_tier: 'private' })],
    [block(text, { privacy_tier: 'private' }), block('Intro.'), block('More.')],
  ]) {
    put(blocks);
    assert.deepEqual([await asked(), await marks(fx)], [[], []]);
  }
  put([block('Intro.'), block(text)]);
  assert.deepEqual(await asked(), ['1234'], 'it is back without the lock');
});

test('a highlight on all of a part is only found on a part that is the same', async (t) => {
  const block = (text) => ({ type: 'rich_text', text });
  const text = 'Water';
  const cases = [
    [['Rest', 'Water', 'Intro.'], 'b1'],
    [['Rest', 'Water', 'Water'], undefined],
    [['Rest', 'Water it.', 'Intro.'], undefined],
    [['Water it.', 'Rest', 'Intro.'], undefined],
  ];
  for (const [next, part] of cases) {
    const fx = await start(t, { blocks: [block(text)] });
    await save(fx, { add: [add('Water', { text, part: 'b0' })] });
    fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { blocks: next.map(block) } });
    assert.equal((await marks(fx))[0].place?.part, part, next.join(', '));
  }
});

test('highlights go to the bin and come back with their note', async (t) => {
  const fx = await start(t);
  const { marks: old } = await save(fx, { add: [add('soil')] });
  fx.repo.softDeleteNode('diary', { actorId: 'human/device-of-the-mac' });
  assert.deepEqual(await marks(fx), []);
  await step(fx, 'undo');
  assert.deepEqual(await marks(fx), old);
});

test('asking again for a highlight that is there already changes nothing', async (t) => {
  const fx = await start(t);
  const body = { add: [add('soil')] };
  const { marks: old } = await save(fx, body);
  const count = revisions(fx);
  assert.deepEqual((await save(fx, body)).marks, old);
  assert.equal(revisions(fx), count);
});

test('a screen with an old copy can not write over a newer change', async (t) => {
  const fx = await start(t);
  const [mark] = (await save(fx, { add: [add('soil')] })).marks;
  await save(fx, { change: [move(mark, 'the soil', { color: 'pink' })] });
  await assert.rejects(save(fx, { change: [move(mark, 'soil', { color: 'green' })] }), /changed since/);
  assert.deepEqual(
    (await marks(fx)).map((m) => [m.words, m.color]),
    [['the soil', 'pink']],
  );
});

test('undoing an older change leaves a highlight whole, and on its own words', async (t) => {
  const fx = await start(t);
  let [mark] = (await save(fx, { add: [add('Turn')] })).marks;
  [mark] = (await save(fx, { change: [move(mark, 'Turn the soil', { color: 'pink' })] })).marks;
  const { undo: older } = await fx.api(`${HERE}/steps?${by}`);
  await save(fx, { change: [move(mark, 'Water')] });
  const out = await post(fx, '/steps/undo', { step: older.step });
  assert.equal(out.status, 'done', 'nothing is asked');
  [mark] = await marks(fx);
  assert.deepEqual([mark.words, mark.color, mark.place], ['Water', 'yellow', { part: 'note', start: 15, end: 20 }]);
});

test('after a change from outside a highlight is found by its words and what is around them, or not placed', async (t) => {
  const block = (text) => ({ type: 'rich_text', text });
  const text = 'Dig the bed. Turn the soil over in the first week of March. Water it.';
  const again = 'Turn the soil over in the first week of March.';
  const cases = [
    [`New first line.\n${text}`, 'soil', 'text before it'],
    [text.replace('Water it', 'Then rest'), 'soil', 'other words changed'],
    [text.replace('soil', 'sand'), null, 'its words are gone'],
    [text.replace('soil', 'subsoil'), null, 'it is a part of another word now'],
    ['The soil is dry.', null, 'the same word in another sentence'],
    [`${again} ${again}`, null, 'two places that are as likely'],
    ['', null, 'all of it is gone'],
  ];
  for (const [next, found, why] of cases) {
    const fx = await start(t, { blocks: [block('Intro.'), block(text)] });
    await save(fx, { add: [add('soil', { text, part: 'b1' })] });
    const { rev } = fx.repo.getNode('diary');
    fx.repo.updateNode('diary', rev, { content_json: { blocks: [block('Intro.'), block(next)] } });
    const [{ place, words }] = await marks(fx);
    assert.equal(place && next.slice(place.start, place.end), found, why);
    assert.equal(words, 'soil', 'it is still there, to be placed by hand');
    const moved = { blocks: [block('A.'), block('B.'), block(text)] };
    fx.repo.updateNode('diary', rev + 1, { content_json: moved });
    assert.deepEqual((await marks(fx))[0].place?.part, 'b2', 'its block moved');
  }
});

test('many highlights on a long note are saved and found', async (t) => {
  const line = (i) => `Line ${i} says that the soil is turned.`;
  const text = Array.from({ length: 10_000 }, (_, i) => line(i)).join('\n');
  const fx = await start(t, { note: text });
  const list = Array.from({ length: 400 }, (_, i) => add(`${9000 + i} says`, { text }));
  await save(fx, { add: list });
  assert.equal((await marks(fx)).filter((m) => m.place).length, 400);
});
