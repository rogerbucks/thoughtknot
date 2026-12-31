// Requirements: container_layouts
// Themes, roles and the style of an item (#3380), pressed on the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  PAINTS,
  THEMES,
  changed,
  lookFrom,
  ownOf,
  readGround,
  readRoles,
  readTheme,
  readTones,
  within,
} from '../web/note-theme-values.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const css = fs.readFileSync(new URL('../web/mission-theme.css', import.meta.url), 'utf8');

test('the item wins over the role, the role over the theme, and the theme over the plain look', () => {
  const theme = { theme: 'chalk', roles: {} };
  assert.equal(lookFrom({ theme: null, roles: {} })['head.color'], 'ink');
  assert.equal(lookFrom(theme)['head.color'], 'yellow');
  const role = { theme: 'chalk', roles: { 'head.color': 'green' } };
  assert.equal(lookFrom(role)['head.color'], 'green');
  assert.equal(lookFrom(role, { 'head.color': 'pink' })['head.color'], 'pink');
  assert.equal(lookFrom(role, { 'head.color': 'pink' })['head.size'], 1.25, 'the rest still follows the theme');
});

test('a note inside another follows it, until it has a theme of its own', () => {
  const outer = { theme: 'chalk', roles: { 'body.size': 1.25 } };
  assert.deepEqual(within(outer, { theme: null, roles: { 'head.color': 'pink' } }), {
    theme: 'chalk',
    roles: { 'body.size': 1.25, 'head.color': 'pink' },
  });
  assert.deepEqual(within(outer, { theme: 'notebook', roles: {} }), { theme: 'notebook', roles: {} });
});

test('only what can be read is used, and what a newer app stored is kept', () => {
  const raw = { 'head.color': 'pink', 'head.size': 99, 'box.fill': 'url(x)', 'new.thing': 1, __proto__: { a: 1 } };
  assert.deepEqual(readRoles(raw), { 'head.color': 'pink' });
  assert.equal(readTheme('constructor'), null);
  assert.deepEqual(ownOf({ properties_json: 'not json' }), {});
  assert.deepEqual(changed(raw, { 'head.color': null })['new.thing'], 1);
});

/** How far apart two colours are, as WCAG counts it. */
function contrast(a, b) {
  const [x, y] = [a, b].map((rgb) => {
    const [r, g, c] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * c + 0.05;
  });
  return Math.max(x, y) / Math.min(x, y);
}
const rgb = (hex) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, part) => a.map((v, i) => v * part + b[i] * (1 - part));

test('every colour can be read on every fill of every theme, in light and dark', () => {
  const named = [...css.matchAll(/--look-(\w+): light-dark\((#\w{6}), (#\w{6})\)/g)];
  assert.equal(named.length, 5);
  const paints = [...css.matchAll(/--look-paint-(\w+): light-dark\((#\w{6}), (#\w{6})\)/g)];
  assert.deepEqual(
    paints.map(([, name]) => name),
    [...PAINTS],
  );
  // On a paint the app's own colours are mixed with black or white, by this much.
  const partOf = (key) => Number(css.match(new RegExp(`--tk-${key}-light\\) (\\d+)%, black`))[1]) / 100;
  const grounds = Object.keys(THEMES).flatMap((id) => {
    const rule = css.match(new RegExp(`\\.look-${id} \\{([^}]*)\\}`))?.[1];
    if (!rule || id === 'lively') return [];
    const of = (name) => rgb(rule.match(new RegExp(`--tk-${name}: (#\\w{6})`))[1]);
    return [{ id, isDark: rule.includes('color-scheme: dark'), of, onPaint: of }];
  });
  assert.equal(grounds.length, 3, 'Lively has the colours of the app');
  // The app's own light and dark themes. What one doesn't set comes from the first.
  const [first, ...others] = [...css.matchAll(/(?::root|html\[data-(?:light|dark)-theme='[\w-]+'\]) \{([^}]*)\}/g)];
  for (const isDark of [false, true]) {
    const end = isDark ? 'dark' : 'light';
    for (const [name, rule] of [first, ...others.filter(([head]) => head.includes(`data-${end}-theme`))]) {
      const find = (key, from) => from.match(new RegExp(`--tk-${key}-${end}: (#\\w{6})`))?.[1];
      const of = (key) => rgb(find(key, rule) ?? find(key, first[1]));
      const edge = isDark ? [255, 255, 255] : [0, 0, 0];
      const onPaint = (key) => (key === 'ink' ? of(key) : mix(of(key), edge, partOf(key)));
      grounds.push({ id: `${end} ${name.split('{')[0]}`, isDark, of, onPaint });
    }
  }
  assert.equal(grounds.length, 9);
  for (const { id, isDark, of, onPaint } of grounds) {
    const colours = named.map(([, name, light, dark]) => [name, rgb(isDark ? dark : light)]);
    const words = ['ink', 'muted', 'brand', 'ok', 'warn', 'risk', 'sys'].map((key) => [key, onPaint(key)]);
    for (const [, paint, light, dark] of paints)
      for (const [name, colour] of [...colours, ...words]) {
        const by = contrast(colour, rgb(isDark ? dark : light));
        assert.ok(by >= 4.5, `${id}: ${name} on ${paint}, ${by.toFixed(2)}`);
      }
    for (const [fill, tint] of colours) {
      const under = [of('base'), of('card'), mix(tint, of('card'), 0.09), mix(tint, of('card'), 0.28)];
      for (const [name, colour] of [...colours, ['ink', of('ink')], ['muted', of('muted')], ['brand', of('brand')]]) {
        // The densest part of a pattern is thinner than a letter, so it needs 3:1 and the ground 4.5:1.
        for (const [i, ground] of under.entries()) {
          const by = contrast(colour, ground);
          assert.ok(by >= (i === 3 ? 3 : 4.5), `${id}: ${name} on ${fill} ${i}, ${by.toFixed(2)}`);
        }
      }
    }
  }
});

const at = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && /tk-(element|container)/.test(el.className));
const scroll = (fx) => fx.all().find((el) => el.classList.contains('tk-note-scroll'));
const places = (fx, id, note = 'garden') =>
  fx.db.db.prepare('SELECT * FROM placements WHERE child_id = ? AND parent_id = ?').get(id, note);

test('a theme covers the note, is stored beside it, and Undo takes it off', async (t) => {
  const fx = await open(t);
  const { rev } = fx.repo.getNode('garden');
  await fx.click(fx.byKey('look-theme'));
  await fx.click(fx.byKey('theme-chalk'));
  assert.ok(scroll(fx).classList.contains('look-chalk'));
  assert.equal(at(fx, 'diary').dataset.lookHeadColor, 'yellow');
  assert.equal(at(fx, 'gate').dataset.lookHeadColor, 'yellow', 'also in a note inside it');
  assert.ok(fx.isOpen('theme'), 'the panel stays for the next press');
  await fx.click(fx.byKey('style-head.color-pink'));
  assert.equal(at(fx, 'diary').dataset.lookHeadColor, 'pink');
  assert.ok(fx.byKey('style-head.color-back'));
  await fx.click(fx.byKey('style-head.color-yellow'));
  assert.equal(at(fx, 'diary').dataset.lookHeadColor, 'yellow');
  assert.equal(fx.byKey('style-head.color-back'), undefined, 'what the theme gives is not a change');
  assert.equal(fx.repo.getNode('garden').rev, rev, 'the note itself is not changed');
  for (let i = 0; i < 3; i++) await fx.pressKey('z');
  assert.ok(!scroll(fx).classList.contains('has-theme'));
  assert.equal(at(fx, 'diary').dataset.lookHeadColor, undefined);
});

test('a background goes behind the note, keeps its theme, and Undo takes it off again', async (t) => {
  assert.equal(readGround({ kind: 'url(x)', top: 'sky' }), null);
  assert.deepEqual(readGround({ kind: 'fade', top: 'constructor' }), { kind: 'fade', top: 'sky', bottom: 'rose' });
  assert.equal(readTones('red'), null);
  const fx = await open(t);
  const { rev } = fx.repo.getNode('garden');
  const looks = () =>
    scroll(fx)
      .className.split(' ')
      .filter((name) => /^(?:has-theme|look-)/.test(name));
  assert.deepEqual(looks(), [], 'a note without one is as it was');
  await fx.click(fx.byKey('look-ground'));
  assert.equal(fx.byKey('ground-top-sky'), undefined, 'colours show once there is a background');
  await fx.click(fx.byKey('ground-plain'));
  await fx.click(fx.byKey('ground-top-grass'));
  assert.deepEqual(looks(), ['has-theme', 'look-app-words', 'look-ground', 'look-top-grass']);
  assert.ok(fx.isOpen('ground'), 'the panel stays for the next press');
  await fx.click(fx.byKey('ground-fade'));
  await fx.click(fx.byKey('ground-bottom-soil'));
  assert.deepEqual(looks(), [
    'has-theme',
    'look-app-words',
    'look-ground',
    'look-top-grass',
    'look-fade',
    'look-bottom-soil',
  ]);
  await fx.click(fx.byKey('ground-tones-dark'));
  assert.ok(looks().includes('look-always-dark'));
  assert.equal(fx.repo.getNode('garden').rev, rev, 'the note itself is not changed');
  await fx.pressKey('z');
  await fx.pressKey('z');
  assert.deepEqual(looks().slice(4), ['look-fade', 'look-bottom-rose']);
  await fx.click(fx.byKey('ground-none'));
  assert.deepEqual(looks(), []);
});

test('a note inside another has a background of its own', async (t) => {
  const fx = await open(t);
  const row = { target_container_id: 'jobs', owner_id: 'app:options', persistence: 'saved' };
  const deltas_json = JSON.stringify({ v: 1, ground: { kind: 'plain', top: 'lilac' }, theme: 'chalk' });
  fx.repo.createViewOverride({ ...row, deltas_json });
  await fx.ws.load();
  assert.ok(['look-chalk', 'look-ground', 'look-top-lilac'].every((name) => at(fx, 'jobs').classList.contains(name)));
  assert.ok(!scroll(fx).classList.contains('has-theme'));
});

test('words on a paint are the app’s own by the nearest note that has a theme', async (t) => {
  const fx = await open(t);
  const look = async (id, own) => {
    const row = { target_container_id: id, owner_id: 'app:options', persistence: 'saved' };
    fx.db.db.prepare("DELETE FROM view_overrides WHERE target_container_id = ? AND owner_id = 'app:options'").run(id);
    fx.repo.createViewOverride({ ...row, deltas_json: JSON.stringify({ v: 1, ...own }) });
    await fx.ws.load();
  };
  const isApps = () => at(fx, 'jobs').classList.contains('look-app-words');
  const ground = { kind: 'plain', top: 'lilac' };
  await look('jobs', { ground });
  assert.equal(isApps(), true);
  await look('garden', { theme: 'chalk' });
  assert.equal(isApps(), false);
  await look('jobs', { ground, theme: 'lively' });
  assert.equal(isApps(), true);
  await look('jobs', { ground });
  await look('garden', { theme: 'chalk', tones: 'dark' });
  assert.equal(isApps(), true);
});

test('a style is kept with the place of the item, beside its size', async (t) => {
  const fx = await open(t);
  const kept = JSON.stringify({ look: { across: 6 }, other: 1 });
  fx.db.db.prepare("UPDATE placements SET properties_json = ? WHERE id = 'garden>diary'").run(kept);
  await fx.ws.load();
  await fx.select('diary');
  await fx.click(fx.byKey('item-style'));
  await fx.click(fx.byKey('style-box'));
  assert.equal(fx.byKey('style-box.color-pink'), undefined, 'a fill colour shows once there is a fill');
  await fx.click(fx.byKey('style-box.fill-dots'));
  await fx.click(fx.byKey('style-box.color-pink'));
  assert.equal(at(fx, 'diary').dataset.lookBoxFill, 'dots');
  assert.equal(at(fx, 'jobs').dataset.lookBoxFill, undefined);
  assert.deepEqual(JSON.parse(places(fx, 'diary').properties_json).style, { 'box.fill': 'dots', 'box.color': 'pink' });
  await fx.click(fx.byKey('style-reset'));
  assert.equal(at(fx, 'diary').dataset.lookBoxFill, undefined);
  assert.equal(places(fx, 'diary').properties_json, kept);
});

test('the painter gives another item the same style, and takes off what the first one does not have', async (t) => {
  const fx = await open(t, 'jobs');
  const host = fx.all().find((el) => el.classList.contains('tk-note-scroll'));
  const press = async (id) => {
    host.dispatch('click', { type: 'click', target: at(fx, id) });
    await new Promise((resolve) => setTimeout(resolve, 60));
  };
  await fx.select('gate');
  await fx.click(fx.byKey('item-style'));
  await fx.click(fx.byKey('style-head.size-1.6'));
  await fx.select('seeds');
  await fx.click(fx.byKey('item-style'));
  await fx.click(fx.byKey('style-head'));
  await fx.click(fx.byKey('style-head.color-green'));
  await fx.click(fx.byKey('item-paint'));
  assert.equal(fx.byKey('item-paint').getAttribute('aria-pressed'), 'true');
  await press('gate');
  assert.deepEqual(JSON.parse(places(fx, 'gate', 'jobs').properties_json).style, { 'head.color': 'green' });
  assert.equal(fx.byKey('item-paint').getAttribute('aria-pressed'), 'false', 'it stops after one');
  await fx.pressKey('z');
  assert.deepEqual(JSON.parse(places(fx, 'gate', 'jobs').properties_json).style, { 'head.size': 1.6 }, 'in one step');
  // Pressed twice, it stays on until Esc.
  await fx.click(fx.byKey('item-paint'));
  await fx.click(fx.byKey('item-paint'));
  await press('gate');
  assert.equal(fx.byKey('item-paint').getAttribute('aria-pressed'), 'true');
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.equal(fx.byKey('item-paint').getAttribute('aria-pressed'), 'false');
});

test("an assistant's window can try a theme, and stores nothing", async (t) => {
  const fx = await open(t, 'garden', { assistant: true });
  await fx.click(fx.byKey('look-theme'));
  await fx.click(fx.byKey('theme-notebook'));
  assert.ok(scroll(fx).classList.contains('look-notebook'));
  assert.equal(fx.db.db.prepare('SELECT COUNT(*) AS n FROM view_overrides').get().n, 0);
  await fx.select('diary');
  assert.equal(fx.byKey('item-style'), undefined);
});

test('two quick changes to a theme are both kept, and going back keeps what a newer app stored', async (t) => {
  const fx = await open(t);
  await fx.click(fx.byKey('look-theme'));
  const [large, green] = ['style-head.size-1.6', 'style-head.color-green'].map((key) => fx.byKey(key));
  await Promise.all([fx.click(large), fx.click(green)]);
  const read = () => JSON.parse(fx.db.db.prepare('SELECT deltas_json AS d FROM view_overrides').get().d);
  assert.deepEqual(read().roles, { 'head.size': 1.6, 'head.color': 'green' });
  fx.db.db
    .prepare('UPDATE view_overrides SET deltas_json = ?')
    .run(JSON.stringify({ ...read(), roles: { ...read().roles, 'new.thing': 1 } }));
  await fx.ws.load();
  await fx.click(fx.byKey('look-theme'));
  await fx.click(fx.byKey('theme-reset'));
  assert.deepEqual(read().roles, { 'new.thing': 1 });
});

test('a press beside the items stops the painter, for a screen without an Esc key', async (t) => {
  const fx = await open(t, 'jobs');
  await fx.select('gate');
  await fx.click(fx.byKey('item-paint'));
  const host = fx.all().find((el) => el.classList.contains('tk-note-scroll'));
  const isOn = () => fx.byKey('item-paint').getAttribute('aria-pressed') === 'true';
  assert.ok(isOn());
  host.dispatch('click', { type: 'click', target: host });
  assert.ok(!isOn());
});

test('Lively has every colour that another theme sets, and the choice of light goes for a dark device too', () => {
  const names = (id) => [...css.match(new RegExp(`\\.look-${id} \\{([^}]*)\\}`))[1].matchAll(/(--tk-[\w-]+):/g)];
  for (const id of ['chalk', 'notebook', 'blueprint'])
    assert.deepEqual(
      names('lively').map(([, name]) => name),
      names(id).map(([, name]) => name),
    );
  assert.match(css, /html\[data-theme='light'\] \{\s*color-scheme: light;/);
});

test('going back to the theme is offered when any of the selected items was changed', async (t) => {
  const fx = await open(t, 'jobs');
  await fx.select('seeds');
  await fx.click(fx.byKey('item-style'));
  await fx.click(fx.byKey('style-head.color-green'));
  await fx.select('gate');
  const host = fx.all().find((el) => el.classList.contains('tk-tree-host'));
  host.dispatch('click', { type: 'click', target: at(fx, 'seeds'), ctrlKey: true });
  await fx.click(fx.byKey('pick-move'));
  await fx.click(fx.byKey('pick-style'));
  await fx.click(fx.byKey('style-reset'));
  assert.equal(JSON.parse(places(fx, 'seeds', 'jobs').properties_json ?? '{}').style, undefined);
  assert.equal(fx.byKey('style-reset'), undefined);
});

test('a part of a look takes the rest from the notes round it, up to one with a theme', async () => {
  const { classesFor, wearLookAt } = await import('../web/note-theme.js');
  const doc = makeFakeDoc();
  const nest = (...looks) =>
    looks.reduce((outer, look) => {
      const el = doc.createElement('div');
      el.classList.add(...classesFor(look));
      outer.appendChild(el);
      return el;
    }, doc.createElement('div'));
  const worn = (...looks) => {
    const paper = doc.createElement('div');
    wearLookAt(paper, nest(...looks));
    return ['has-theme', 'look-chalk', 'look-lively', 'look-always-dark', 'look-ground', 'look-top-sky', 'look-top-soil'].filter((n) => paper.classList.contains(n)); // prettier-ignore
  };
  const [sky, soil] = ['sky', 'soil'].map((top) => ({ ground: { kind: 'plain', top } }));
  assert.deepEqual(worn({ theme: 'chalk' }, sky), ['has-theme', 'look-chalk', 'look-ground', 'look-top-sky']);
  assert.deepEqual(worn(soil, sky), ['has-theme', 'look-ground', 'look-top-sky']);
  assert.deepEqual(worn({ ...soil, theme: 'chalk', tones: 'dark' }, { theme: 'lively' }), ['has-theme', 'look-lively']);
  assert.deepEqual(worn({}), []);
});

test('a background of a note inside another one goes over the box fill that the outer note gives', () => {
  const css = fs.readFileSync(new URL('../web/note-theme.css', import.meta.url), 'utf8');
  const fills = [...css.matchAll(/&\[data-look-box-fill='[^']*'\]([^{]*)\{/g)].map(([, more]) => more);
  assert.equal(fills.length, 6);
  assert.ok(fills.every((more) => /\.look-ground|\.has-theme/.test(more)));
  // Its own colours for words need its own background, also when it has no box.
  assert.match(css, /\.has-theme\.chrome-unbounded \{\s*background-color: var\(--tk-base\)/);
});
