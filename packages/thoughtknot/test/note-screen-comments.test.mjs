// Requirements: container_layouts
// The comments panel, the pins, and Still to do, on the real screen with the real routes (#3452, #3453).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const pause = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

async function start(t, options) {
  const fx = await open(t, 'garden', options);
  fx.repo.updateNode('diary', 1, { content_json: { note: 'Turn the soil.\n\n- [ ] prune' } });
  const add = (body) =>
    fx.api(`${HERE}/comments`, { method: 'POST', body: { node_id: 'diary', body: 'How deep?', ...body } });
  const show = async () => {
    await fx.ws.load();
    await pause();
  };
  return { ...fx, add, show };
}

test('an item with an open comment has a pin, and none once it is resolved', async (t) => {
  const fx = await start(t);
  const { comment } = await fx.add();
  await fx.show();
  assert.equal(fx.byKey('pin-diary').getAttribute('aria-label'), '1 open comment');
  await fx.api(`${HERE}/comments/${comment.id}`, { method: 'PATCH', body: { is_open: false } });
  await fx.show();
  assert.equal(fx.byKey('pin-diary'), undefined);
});

test("an assistant's window can answer and resolve, but not reword or delete what the user wrote", async (t) => {
  const fx = await start(t, { assistant: true });
  const { comment } = await fx.add();
  await fx.show();
  fx.byKey('pin-diary').onclick({ stopPropagation() {} });
  await pause();
  for (const key of ['settle', 'answer']) assert.ok(fx.byKey(`${key}-${comment.id}`), key);
  for (const key of ['change', 'remove']) assert.equal(fx.byKey(`${key}-${comment.id}`), undefined, key);
});

test('a comment that was typed and not sent counts as not saved, for its own vault only', async (t) => {
  const fx = await start(t);
  await fx.show();
  fx.ws.inner().openComments('diary');
  Object.assign(fx.byKey('say-new-diary'), { value: 'How deep?' }).dispatch('input');
  assert.deepEqual(fx.ws.unsavedIn(`${HERE}/`), ['How deep?']);
  assert.deepEqual(fx.ws.unsavedIn('/api/core/private/'), []);
  await fx.byKey('send-new-diary').onclick({ stopPropagation() {} });
  await pause(80);
  assert.deepEqual(fx.ws.unsavedIn(`${HERE}/`), []);
});

test('Save again after the answer got lost adds no second comment', async (t) => {
  const fx = await start(t);
  await fx.show();
  const { inner } = fx.ws;
  inner().openComments('diary');
  const ctx = inner();
  const { api } = ctx;
  ctx.api = async (...given) => {
    await api(...given);
    ctx.api = api;
    throw new Error('no answer');
  };
  const box = () => fx.byKey('say-new-diary');
  Object.assign(box(), { value: 'How deep?' }).dispatch('input');
  await fx.byKey('send-new-diary').onclick({ stopPropagation() {} });
  await pause(80);
  assert.equal(box().value, 'How deep?', 'the words are still there');
  await fx.byKey('send-new-diary').onclick({ stopPropagation() {} });
  await pause(80);
  assert.equal((await fx.api(`${HERE}/comments`)).comments.length, 1);
  assert.equal(box().value, '');
});

test('Still to do lists to-dos and comments, and offers to plan only to the user', async (t) => {
  for (const assistant of [false, true]) {
    const fx = await start(t, { assistant });
    await fx.add({ is_to_do: true });
    await fx.show();
    await fx.byKey('more').onclick({ stopPropagation() {} });
    await fx.byKey('more-to-do').onclick({ stopPropagation() {} });
    await pause(60);
    const rows = fx.all().filter((el) => el.classList.contains('tk-to-do-row'));
    assert.deepEqual(
      rows.map(
        (el) =>
          fx
            .words(el)
            .replace(/\s*undefined\s*/g, ' ')
            .trim()
            .split(/\s{2,}/)[0],
      ),
      ['prune', 'How deep? comment'],
    );
    const plan = fx.all().filter((el) => el.dataset.k?.startsWith('plan-'));
    assert.equal(plan.length, assistant ? 0 : 1);
  }
});

test('Still to do says what it covers, and stays shut when it was closed while a tick was saved', async (t) => {
  const fx = await start(t);
  await fx.show();
  const openList = async () => {
    await fx.byKey('more').onclick({ stopPropagation() {} });
    await fx.byKey('more-to-do').onclick({ stopPropagation() {} });
    await pause(60);
  };
  const rows = () => fx.all().filter((el) => el.classList.contains('tk-to-do-row'));
  const boxIn = (row) => row.querySelector('.tk-md-check');
  await openList();
  assert.ok(fx.all().some((el) => /items of a Checklist are not here/.test(el._text)));
  const { panels } = fx.ws.inner().screen;
  const saved = boxIn(rows()[0]).onchange();
  panels.close();
  await saved;
  await pause(60);
  assert.equal(panels.current(), null);
  assert.match(fx.repo.getNode('diary').content_json, /\[x\] prune/, 'the tick is kept');
  await fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note: '- [ ] one\n- [ ] two' } });
  await fx.ws.load();
  await openList();
  await boxIn(rows()[0]).onchange();
  assert.equal(panels.current(), 'to-do', 'left open, it shows what is left');
  assert.equal(rows().length, 1);
});
