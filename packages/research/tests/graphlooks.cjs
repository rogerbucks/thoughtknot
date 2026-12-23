// More ways to draw Graph (spec/60): the looks inside Graph and the views that are a look of their own. Each shows every
// note once, keeps Graph's card and linking, and holds still when a note is pressed. Then the same on a phone.
const { chromium, out: OUT, settle, loaded } = require('./pw.cjs');
const fs = require('fs');
const INSIDE = ['force', 'network', 'flow', 'tree', 'radial', 'ego', 'contain'];
const OWN = ['chord', 'arc', 'hive', 'treemap', 'density', 'centroid'];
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
      const S = __store,
        names = ['Access rules', 'Sign in', 'Audit log', 'Backup plan', 'Restore test', 'Data leak', 'Lost laptop', 'Office plants', 'Desk lamps', 'Spare keys']; // prettier-ignore
      S.items = {};
      names.forEach((name, i) => {
        const kind = ['control', 'risk', 'standard', 'role', 'asset', 'question', 'claim'][i % 7];
        S.items['i' + i] = { topic: 't1', kind, name, status: 'not checked', props: { cost: i + 1 } };
      });
      S.relations = {};
      [
        [0, 1, 'supports'],
        [1, 2, 'supports'],
        [2, 0, 'supports'],
        [3, 4, 'is part of'],
        [5, 4, 'is part of'],
        [4, 2, 'supports'],
        [6, 5, 'supports'],
      ].forEach((l, i) => {
        S.relations['r' + i] = { topic: 't1', from: 'i' + l[0], to: 'i' + l[1], label: l[2], status: 'my link' };
      });
      S.containers = { c1: { topic: 't1', name: 'All of it', kind: 'table', filter: {} } };
      S.pages = {
        p1: { topic: 't1', name: 'Security', containers: ['c1'], at: 1 },
        p2: { topic: 't1', name: 'Empty', containers: [], at: 2 },
      };
      S.boardels = {};
      S.plans = {};
      ['items', 'relations', 'containers', 'pages', 'boardels', 'plans'].forEach(__emit);
    });
    return { ctx, p };
  };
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
    await p.waitForFunction((pg) => !!document.querySelector('.gr[data-page="' + pg + '"]'), page);
    await settle(p);
  };
  const look = async (p, id) => {
    await p.selectOption('[data-k="looks"]', id);
    await p.waitForSelector('.gl-' + id);
    await settle(p);
  };
  // how many of the ten notes the picture shows, and whether one shows twice
  const shown = (p) =>
    p.$$eval('.gl-map [data-id]', (x) => new Set(x.map((e) => e.dataset.id)).size + ' of ' + x.length);
  const press = async (p, k) => {
    await p.focus('[data-k="' + k + '"]');
    await p.keyboard.press('Enter');
    await settle(p);
  };
  const at = (p, id) =>
    p.$eval('.gl-map [data-id="' + id + '"]', (e) => {
      const c = e.tagName === 'circle' ? e : e.querySelector('circle, .gl-box');
      return ['cx', 'cy', 'x', 'y'].map((a) => c.getAttribute(a)).join();
    });
  const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  let { ctx, p } = await start({ width: 1366, height: 900 }, false);
  await open(p, 'graph');
  for (const id of INSIDE) {
    await look(p, id);
    const before = await at(p, 'i4');
    await press(p, 'n:i4');
    console.log(
      id,
      await shown(p),
      '| lit',
      await p.$$eval('.gr-l.on', (x) => x.length),
      '| card',
      await p.textContent('.gr-card h3'),
      '| still',
      before === (await at(p, 'i4')),
    );
    await press(p, 'n:i4');
  }
  for (const id of OWN) {
    await open(p, id);
    console.log(id, await shown(p), '| in the bar', await p.textContent('#tkTop .tk-recent [aria-pressed="true"]'));
  }

  // radial: another note goes in the middle, and its card stays
  await open(p, 'graph');
  await look(p, 'radial');
  const mid = () => p.textContent('.gl-ctl b');
  const first = await mid();
  await press(p, 'n:i6');
  await press(p, 'mid');
  console.log('middle', first, '->', await mid(), '| rings', await p.$$eval('.gl-ring', (x) => x.length));
  await look(p, 'ego');
  console.log('ego', await p.$$eval('.gl-say', (x) => x.map((e) => e.textContent).join(', ')));

  // tree: one kind of link, and which way round
  await look(p, 'tree');
  await p.selectOption('[data-k="tree"]', 'is part of');
  await settle(p);
  const y = async (id) => Number((await at(p, id)).split(',')[1]);
  console.log('tree', (await y('i4')) < (await y('i3')), await p.textContent('.gl-ctl .mute'));
  await p.click('.gl-ctl button:text-is("Turn it over")');
  await settle(p);
  console.log('turned', (await y('i4')) > (await y('i3')));

  // flow: the loop is dashed, and no arrow is lost
  await look(p, 'flow');
  console.log('flow', await p.$$eval('.gr-l', (x) => x.length + ' lines, ' + x.filter((e) => e.classList.contains('loop')).length + ' loop')); // prettier-ignore

  // containment: a note goes inside another, with Undo
  await look(p, 'contain');
  const parent = () => p.evaluate(() => __store.items.i8.parent || 'none');
  if (await p.$('[data-k="n:i8"][aria-pressed="true"]')) await press(p, 'n:i8');
  await press(p, 'n:i8');
  await p.click('.gl-ctl button:has-text("inside")');
  await press(p, 'n:i7');
  await p.waitForFunction(() => __store.items.i8.parent === 'i7');
  await settle(p);
  console.log('inside', await parent(), '|', await p.textContent('#toast span'));
  console.log(
    'drawn',
    await p.$eval('[data-k="n:i7"]', (e) => e.getAttribute('aria-label')),
    '| shown',
    await shown(p),
  );
  await p.click('#toast button:text-is("Undo")');
  await settle(p);
  console.log('undone', await parent());

  // linking by hand works as it does in Graph
  await look(p, 'network');
  const mids = (id) =>
    p.evaluate((x) => {
      const r = document.querySelector('.gl-map [data-id="' + x + '"] circle').getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    }, id);
  await p.$eval('.gl-map [data-id="i9"]', (e) => e.scrollIntoView({ block: 'center' }));
  await settle(p);
  const from = await mids('i9'),
    to = await mids('i7');
  await p.mouse.move(...from);
  await p.mouse.down();
  await p.mouse.move(from[0] - 12, from[1] - 6);
  await p.mouse.move(...to, { steps: 4 });
  await p.mouse.up();
  await p.waitForFunction(() => Object.values(__store.relations).some((r) => r.from === 'i9' && r.to === 'i7'));
  await settle(p);
  console.log('linked', await p.textContent('#toast span'));

  // treemap: any number sizes the notes. density: a square lists its notes. centroid: a line lists its links
  await open(p, 'treemap');
  console.log('sizes', await p.$$eval('[data-k="size"] option', (x) => x.map((o) => o.text).join(', ')));
  await p.selectOption('[data-k="size"]', 'p:cost');
  await settle(p);
  console.log('says', await p.getAttribute('[data-k="n:i9"]', 'aria-label'));
  await open(p, 'density');
  const cell = await p.$eval('.gl-cell', (e) => e.dataset.k);
  await press(p, cell);
  console.log(
    'square lists all it counts',
    await p.evaluate(
      (k) =>
        Number(document.querySelector('[data-k="' + k + '"] text').textContent) ===
        document.querySelectorAll('.gl-under li').length,
      cell,
    ),
  );
  await open(p, 'centroid');
  const road = await p.$eval('.gl-map .gr-c', (e) => e.dataset.k);
  await press(p, road);
  console.log('line lists', await p.$$eval('.gl-pan li', (x) => x.length));
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('let go', await p.$$eval('.gl-pan', (x) => x.length));

  // the gallery finds a look by its name and opens it
  await p.keyboard.press('g');
  await p.fill('#tkViewQ', 'radial');
  console.log('found', await p.$$eval('#tkViews .tk-vpcard b', (x) => x.map((e) => e.textContent).join(', ')));
  await p.keyboard.press('Enter');
  await p.waitForSelector('.gl-radial');
  await settle(p);
  console.log('opened', await p.$eval('[data-k="looks"]', (e) => e.selectedOptions[0].text));
  await p.click('[data-k="look:Graph"]');
  await settle(p);
  console.log('graph again', await p.$$eval('.gl-map', (x) => x.length));

  // every page at once, and a page with nothing on it
  for (const id of OWN) {
    await open(p, id, 'allpages');
    const all = await shown(p);
    await open(p, id, 'p2');
    console.log('all pages', id, all, '| empty', (await p.textContent('.gr-pic')).slice(0, 28));
  }
  await ctx.close();

  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  for (const id of OWN) {
    await open(p, id);
    console.log('phone', id, await shown(p), '| fits', await wide(p));
  }
  await open(p, 'graph');
  for (const id of INSIDE) {
    await look(p, id);
    console.log('phone', id, await shown(p), '| fits', await wide(p));
  }
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
