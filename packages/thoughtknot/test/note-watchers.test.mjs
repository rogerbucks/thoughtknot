// "Set up watchers" (#3930), pressed in the real screen with the real rules for what a watcher can be.
import assert from 'node:assert/strict';
import test from 'node:test';
import { withChange } from '../web/note-watchers.js';
import { WATCHER_TEMPLATES, normaliseWatcherRecord } from '../src/watcher-config.mjs';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

async function open(t, stored = []) {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  const ctx = fx.ws.inner();
  const held = new Map(stored.map((one) => [one.id, one]));
  const user = ctx.userApi();
  ctx.userApi = () => async (url, more) => {
    if (!url.startsWith('/api/zones/')) return user(url, more);
    const id = url.split('/watchers/')[1];
    if (!id) return structuredClone({ watchers: [...held.values()], templates: WATCHER_TEMPLATES });
    held.set(id, normaliseWatcherRecord(more.body, held.get(id)));
    return structuredClone({ watcher: held.get(id) });
  };
  ctx.openNote('*screen:watchers');
  await untilQuiet();
  const press = async (key) => {
    await fx.press(key);
    await new Promise((go) => setTimeout(go, 20));
    await untilQuiet();
  };
  const set = async (key, value) => {
    const box = fx.byKey(`watcher-${key}`);
    box.value = value;
    box.onchange();
    await ctx.local.watcherSaved;
    await new Promise((go) => setTimeout(go, 20));
  };
  await press('screen-watchers');
  return { fx, ctx, held, press, set };
}

test('a new watcher is seen first, starts off, and may read the site of its own address', async (t) => {
  const { held, press, set, fx } = await open(t);
  await press('watcher-new-custom-https-feed');
  await press('watcher-add');
  assert.equal(held.size, 0, 'it needs an address');
  await set('url', 'https://news.example.org/feed.xml');
  assert.equal(held.size, 0, 'nothing is kept before it is added');
  await press('watcher-add');
  const made = held.get('watch-custom-https-feed');
  assert.equal(made.enabled, false);
  assert.equal(made.topic, 'garden');
  assert.deepEqual(made.source.allowed_hosts, ['news.example.org']);
  await press('watcher-turn');
  assert.equal(held.get(made.id).enabled, true);
  assert.ok(fx.byKey('watcher-run'));
});

test('a change is made on what is stored now, and how often is really changed', async (t) => {
  const [template] = WATCHER_TEMPLATES;
  const stored = normaliseWatcherRecord({ ...template, id: 'kev', topic: 'garden', enabled: true });
  const { held, press, set } = await open(t, [stored]);
  await press('watcher-kev');
  // Another window turns it off and adds a setting that this screen doesn't know.
  held.set('kev', { ...held.get('kev'), enabled: false, newer: { kept: true } });
  await set('cadence', 'weekly');
  const now = held.get('kev');
  assert.equal(now.schedule.cadence, 'weekly');
  assert.equal(now.schedule.interval_minutes, 10080);
  assert.equal(now.enabled, false);
  assert.deepEqual(now.newer, { kept: true });
});

test('a change that is still on its way when the other vault opens is never saved there', async (t) => {
  const [template] = WATCHER_TEMPLATES;
  const stored = normaliseWatcherRecord({ ...template, id: 'kev', topic: 'garden' });
  const { ctx, fx, press } = await open(t, [stored]);
  await press('watcher-kev');
  const sent = [];
  const { promise, resolve } = Promise.withResolvers();
  ctx.userApi = () => async (url, more) => {
    sent.push([url, more?.method ?? 'GET']);
    await promise;
    return { watchers: [stored], watcher: stored, templates: [] };
  };
  const box = fx.byKey('watcher-name');
  box.value = 'Mine';
  box.onchange();
  const saving = ctx.local.watcherSaved;
  assert.equal(typeof saving?.then, 'function', 'going to the other vault can wait for it');
  const { coreBase } = ctx;
  ctx.coreBase = () => '/api/core/private';
  resolve();
  await saving;
  ctx.coreBase = coreBase;
  assert.deepEqual(sent, [['/api/zones/research/watchers', 'GET']]);
});

test('a change goes in deep, and null takes a part away', () => {
  assert.deepEqual(withChange({ a: { b: 1, c: 2 }, d: [1] }, { a: { b: null, e: 3 }, d: [2] }), {
    a: { c: 2, e: 3 },
    d: [2],
  });
});

test('a setting and a button pressed right after it are both kept, and a run comes after them', async (t) => {
  const [template] = WATCHER_TEMPLATES;
  const stored = normaliseWatcherRecord({ ...template, id: 'kev', topic: 'garden', enabled: false });
  const { ctx, fx, press, held } = await open(t, [stored]);
  await press('watcher-kev');
  const sent = [];
  const api = ctx.userApi();
  ctx.userApi = () => async (url, more) => {
    sent.push(url.endsWith('/run') ? 'run' : (more?.method ?? 'GET'));
    await new Promise((go) => setTimeout(go, 5));
    return url.endsWith('/run') ? {} : api(url, more);
  };
  const box = fx.byKey('watcher-keywords');
  box.value = 'frost';
  const [turn, run] = ['watcher-turn', 'watcher-run'].map((key) => fx.byKey(key));
  box.onchange();
  turn.onclick({ stopPropagation() {} });
  run.onclick({ stopPropagation() {} });
  await ctx.local.watcherSaved;
  assert.deepEqual(sent.slice(0, 5), ['GET', 'PUT', 'GET', 'PUT', 'run']);
  assert.deepEqual(held.get('kev').applicability.keywords, ['frost']);
  assert.equal(held.get('kev').enabled, true);
});

test('an address that is changed after the sites were can be added', async (t) => {
  const { fx, held, press } = await open(t);
  const type = (key, value) => {
    const box = fx.byKey(`watcher-${key}`);
    box.value = value;
    box.oninput();
  };
  await press('watcher-new-custom-https-feed');
  type('url', 'https://one.example.org/f.xml');
  type('hosts', 'one.example.org, three.example.org');
  type('url', 'https://two.example.org/f.xml');
  await press('watcher-add');
  const [made] = held.values();
  assert.equal(made.source.url, 'https://two.example.org/f.xml');
  assert.ok(['two.example.org', 'three.example.org'].every((one) => made.source.allowed_hosts.includes(one)));
});

test('what is typed for a new watcher is still there after going away, until it is added', async (t) => {
  const { fx, ctx, held, press } = await open(t);
  const type = (key, value) => {
    const box = fx.byKey(`watcher-${key}`);
    box.value = value;
    box.oninput();
  };
  await press('watcher-new-custom-https-feed');
  type('name', 'Frost');
  for (const url of ['https://w', 'https://weather.example.org/f.xml']) type('url', url);
  ctx.screen.panels.close();
  await press('screen-watchers');
  assert.match(fx.words(fx.byKey('watcher-new-custom-https-feed')), /Not added yet/);
  // Another topic is open by now.
  const [home] = ctx.local.nodes.filter((node) => node.topic === 'garden');
  ctx.local.nodes.push({ ...home, id: 'shed', topic: 'shed', title: 'Shed' });
  ctx.local.rootNodeId = 'shed';
  await press('screen-watchers');
  await press('watcher-new-custom-https-feed');
  assert.equal(fx.byKey('watcher-name').value, 'Frost');
  assert.match(fx.panel('watchers'), /goes in the topic garden/i);
  await press('watcher-add');
  const [made] = held.values();
  assert.equal(made.name, 'Frost');
  assert.equal(made.topic, 'garden', 'where it was begun');
  assert.deepEqual(made.source.allowed_hosts, ['weather.example.org'], 'and not each half of the address');
  await press('watcher-back');
  assert.doesNotMatch(fx.words(fx.byKey('watcher-new-custom-https-feed')), /Not added yet/);
});
