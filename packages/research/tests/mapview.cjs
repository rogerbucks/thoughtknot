// Map (spec/62): a note sits at its latitude and longitude, or in the middle of the country it names. A person drags it,
// types a place, nudges it and moves the map. Nothing is fetched from outside. Then the same page on a phone.
const { chromium, out: OUT, settle, loaded } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  const errs = [];
  const start = async (viewport, touch) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.goto('file://' + OUT + '/index.html#overview');
    await loaded(p);
    await p.evaluate(() => {
      const S = __store;
      S.items = {};
      [
        ['Privacy act', { country: 'Australia' }],
        ['Data law', { jurisdiction: 'EU' }],
        ['Sydney office', { latitude: -33.9, longitude: 151.2 }],
        ['Harbour store', { latitude: '33.8 S', longitude: '151.3 E' }],
        ['Regulator', { place: 'UK' }],
        ['Lost place', { country: 'Atlantis' }],
        ['Plants', {}],
      ].forEach(([name, props], i) => {
        S.items['i' + i] = { topic: 't1', kind: 'control', name, status: 'not checked', props };
      });
      S.relations = {};
      S.containers = { c1: { topic: 't1', name: 'All of it', kind: 'table', filter: {} } };
      S.pages = {
        p1: { topic: 't1', name: 'Work', containers: ['c1'], at: 1 },
        p2: { topic: 't1', name: 'Empty', containers: [], at: 2 },
      };
      S.boardels = {};
      S.plans = {};
      ['items', 'relations', 'containers', 'pages', 'boardels', 'plans'].forEach(__emit);
    });
    return { ctx, p };
  };
  const names = { worldmap: 'Map' };
  const open = async (p, view, page = 'p1') => {
    await settle(p);
    await p.evaluate(
      ([v, pg]) => {
        __reg.setPageViewOf(pg, v);
        location.hash = '#pages-tt1-p' + pg;
        __emit('pages');
      },
      [view, page],
    );
    await p.waitForFunction(
      ([name, pg]) =>
        location.hash === '#pages-tt1-p' + pg &&
        [...document.querySelectorAll('#view h2')].some((e) => e.textContent.startsWith(name)),
      [names[view], page],
    );
    await settle(p);
  };
  const says = (p) => p.$$eval('#view .sowhat', (x) => x[x.length - 1].textContent);
  const toast = (p) => p.textContent('#toast span');
  const undo = async (p) => {
    await p.click('#toast button:text-is("Undo")');
    await settle(p);
  };
  const press = async (p, sel, key = 'Enter') => {
    await p.focus(sel);
    await p.keyboard.press(key);
    await settle(p);
  };
  const type = async (p, key, text) => {
    await p.fill('[data-k="' + key + '"]', text);
    await p.keyboard.press('Tab');
    await settle(p);
  };
  // found and measured in one step: a redraw between the two would measure a box that is gone, at 0, 0
  const mid = (p, sel) =>
    p.evaluate((q) => {
      const r = document.querySelector(q).getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    }, sel);
  const drag = async (p, from, to) => {
    await p.evaluate((q) => document.querySelector(q).scrollIntoView({ block: 'center' }), from);
    await settle(p);
    const a = await mid(p, from),
      z = await mid(p, to);
    await p.mouse.move(...a);
    await p.mouse.down();
    await p.mouse.move(a[0] + 8, a[1] + 4);
    await p.mouse.move(...z, { steps: 4 });
    await p.mouse.up();
    await settle(p);
  };

  const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const props = (p, id) => p.evaluate((x) => JSON.stringify(__store.items[x].props), id);
  const marks = (p) => p.$$eval('.mp-mark', (x) => x.map((e) => e.getAttribute('aria-label')).join(' / '));
  const waits = (p) => p.$$eval('.pl-chip', (x) => x.map((e) => e.textContent).join(', '));

  let { ctx, p } = await start({ width: 1366, height: 900 }, false);
  const asked = [];
  p.on('request', (r) => /^https?:/.test(r.url()) && asked.push(r.url()));
  await open(p, 'worldmap');
  console.log(await says(p), '| waiting', await waits(p));
  console.log('marks', await marks(p));

  // two notes at one spot share a mark, and pressing it lists both
  await press(p, '.mp-mark.many');
  console.log('here', await p.$$eval('.mp-here li', (x) => x.map((e) => e.textContent).join(' / ')));

  // the map moves: closer, by its keys, back to the world. No note changes
  const box = () => p.$eval('.mp > g', (e) => e.getAttribute('transform'));
  const first = await box();
  await p.click('button:text-is("World")');
  const world = await box();
  await p.click('button[aria-label="Closer"]');
  const closer = await box();
  await settle(p);
  await p.focus('[aria-label="Map picture"]');
  await p.keyboard.press('ArrowRight');
  console.log('moves', first !== world, world !== closer, closer !== (await box()));
  // the keys go on moving it after each press, and after a redraw from elsewhere
  await settle(p);
  const once = await box();
  await p.keyboard.press('ArrowRight');
  const twice = await box();
  await p.evaluate(() => __emit('items'));
  await settle(p);
  await p.keyboard.press('ArrowRight');
  console.log('keeps moving', once !== twice, twice !== (await box()));
  await p.click('button:text-is("World")');

  // a drag puts a note on the map, in degrees
  await drag(p, '.pl-chip[data-id="i6"]', '.mp');
  console.log('dragged', await props(p, 'i6'), '|', await toast(p));
  await undo(p);
  console.log('undone', await props(p, 'i6'));

  // an arrow key nudges a note
  await press(p, '.mp-mark[data-id="i4"]', 'ArrowUp');
  console.log('nudged', await props(p, 'i4'));
  await undo(p);

  // the form takes a country or a point, and says what is wrong
  const save = async (values) => {
    for (const [k, v] of Object.entries(values)) await p.fill('dialog #f_' + k, v);
    await p.click('dialog button:text-is("Save")');
    await settle(p);
  };
  await press(p, '.pl-chip[data-id="i6"]');
  await save({ place: 'Narnia' });
  console.log('refused', await p.textContent('dialog [role="alert"], dialog .err'));
  await save({ place: 'nz' });
  console.log('typed', await props(p, 'i6'), '|', await toast(p));

  // the table: typing a country takes the old point away
  await type(p, 'mp:place:i2', 'Japan');
  console.log('country wins', await props(p, 'i2'));
  await type(p, 'mp:lat:i5', '95');
  console.log('too far', await p.textContent('#toast'), '|', await props(p, 'i5'));

  await open(p, 'worldmap', 'allpages');
  console.log('all pages |', await says(p));
  await open(p, 'worldmap', 'p2');
  console.log('empty |', await says(p));
  console.log('asked outside', asked.length);
  await ctx.close();

  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await open(p, 'worldmap');
  console.log('phone', await p.$$eval('.mp-mark', (x) => x.length), 'marks | fits', await fits(p));
  await p.tap('.pl-chip[data-id="i6"]');
  await p.fill('dialog #f_place', 'Peru');
  await p.tap('dialog button:text-is("Save")');
  await settle(p);
  console.log('tapped', await toast(p));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
