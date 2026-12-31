// Requirements: container_layouts
// Which way a note is read: by its first words, or as the user sets it by hand (#3454).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const pause = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

async function start(t, options) {
  const fx = await open(t, 'garden', options);
  fx.repo.updateNode('diary', 1, { content_json: { note: '- [ ] **שלום** and more\n\nEnglish' } });
  await fx.ws.load();
  await pause();
  const rootOf = () => fx.all().find((el) => el.classList.contains('is-root'));
  const itemOf = (id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
  return { ...fx, rootOf, itemOf };
}

test('each note goes by its own first letters, and one inside another can be read the other way', async (t) => {
  const fx = await start(t);
  assert.equal(fx.itemOf('diary').getAttribute('dir'), 'rtl');
  assert.equal(fx.rootOf().getAttribute('dir'), 'ltr');
});

test('the user can set it by hand, which keeps the check and can be set back', async (t) => {
  const fx = await start(t);
  const before = fx.repo.getNode('garden');
  const choose = async (key) => {
    await fx.byKey('more').onclick({ stopPropagation() {} });
    await fx.byKey(key).onclick({ stopPropagation() {} });
    await pause(80);
  };
  await choose('note-way-rtl');
  assert.equal(fx.rootOf().getAttribute('dir'), 'rtl');
  assert.deepEqual(fx.repo.getNode('garden'), before);
  const { view_overrides: rows } = await fx.api(`${HERE}/view-overrides?owner_id=app%3Aoptions`);
  assert.equal(JSON.parse(rows[0].deltas_json).way, 'rtl');
  if (!fx.byKey('note-way-auto')) await fx.byKey('more').onclick({ stopPropagation() {} });
  await fx.byKey('note-way-auto').onclick({ stopPropagation() {} });
  await pause(80);
  assert.equal(fx.rootOf().getAttribute('dir'), 'ltr');
});
