// Graph (spec/44): a page's elements in groups, highways between them, and what one element touches.
// Two elements are linked by search or by drag, and the link's properties are edited in place.
const { chromium, out: OUT, settle, loaded } = require('./pw.cjs');
const fs = require('fs');
const NAMES = {
  a1: 'Access rules',
  a2: 'Sign in',
  a3: 'Audit log: who did what',
  b1: 'Backup plan',
  b2: 'Restore test',
  b3: 'Copies off site',
  z1: 'Password length',
  z2: 'Office plants',
};
const LINKS = [
  ['a1', 'a2'],
  ['a1', 'a3'],
  ['a2', 'a3'],
  ['b1', 'b2'],
  ['b1', 'b3'],
  ['b2', 'b3'],
  ['b1', 'a3'],
];
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  const errs = [];
  // with less motion, groups change place at once, so a dot can be found where it is drawn
  const p = await b.newPage({ viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce' });
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(
    ([names, links]) => {
      const S = __store;
      S.items = { far: { topic: 't1', kind: 'risk', name: 'Lost password', definition: 'A forgotten password.' } };
      Object.keys(names).forEach((id) => {
        S.items[id] = { topic: 't1', kind: 'control', name: names[id], status: 'not checked' };
      });
      S.items.z1.definition = 'How long a password must be.';
      S.relations = {};
      links.forEach((l, i) => {
        S.relations['r' + i] = { topic: 't1', from: l[0], to: l[1], label: 'references', status: 'my link', by: 'you' };
      });
      S.containers = {
        c1: { topic: 't1', name: 'Controls', kind: 'table', filter: { kind: 'control' } },
        c2: { topic: 't1', name: 'Risks', kind: 'table', filter: { kind: 'risk' } },
        c3: { topic: 't1', name: 'Work', kind: 'kanban' },
      };
      S.pages = {
        p1: { topic: 't1', name: 'Security', containers: ['c1'], at: 1 },
        p2: { topic: 't1', name: 'Threats', containers: ['c2'], at: 2 },
        p3: { topic: 't1', name: 'Backlog', containers: ['c3'], at: 3 },
      };
      S.plans = {
        k1: { topic: 't1', action: 'Write the rules', stage: 'Doing' },
        k2: { topic: 't1', action: 'Test a restore', stage: 'Backlog' },
      };
      ['items', 'relations', 'containers', 'pages', 'plans'].forEach(__emit);
      localStorage.setItem('rb.pmode', JSON.stringify({ p1: 'graph', p3: 'graph' }));
    },
    [NAMES, LINKS],
  );
  const open = async (id) => {
    await p.evaluate((x) => (location.hash = '#pages-tt1-p' + x), id);
    await p.waitForSelector('.gr[data-page="' + id + '"] .gr-map');
    await settle(p);
  };
  const all = (q) => p.$$eval(q, (x) => x.map((e) => e.textContent));
  const text = (q) => p.textContent(q);
  const press = async (q) => {
    await p.click(q);
    await settle(p);
  };
  const rels = () => p.evaluate(() => Object.values(__store.relations).map((r) => [r.from, r.label, r.to].join(' ')));
  await open('p1');
  console.log('says', await text('.gr-bar [role=status]'));
  console.log('groups', JSON.stringify(await all('.gr-ti')), 'highways', JSON.stringify(await all('.gr-c text')));
  console.log('dots', await p.locator('.gr-n').count());

  await press('[data-k="n:a3"]');
  console.log('element', await text('.gr-card h3'), '| touches', JSON.stringify(await all('.gr-card .gr-list .gr-go')));
  console.log('highway shows its share', JSON.stringify(await all('.gr-c text')));
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('Escape lets go', await text('.gr-card h3'));

  await press('.gr-c');
  console.log('opened highway', await text('.gr-panh b'), '|', JSON.stringify(await all('.gr-pan li')));
  await press('.gr-panh button');
  console.log('closed', await p.locator('.gr-pan').count());
  await press('[data-k=all]');
  console.log('collapsed: dots', await p.locator('.gr-n').count(), await text('[data-k=all]'));
  await press('[data-k=all]');
  console.log('expanded: dots', await p.locator('.gr-n').count());

  // a highway points where its links do
  for (const arrow of ['none', 'both', undefined]) {
    await p.evaluate((x) => {
      const l = Object.values(__store.relations).find(
        (r) => __store.items[r.from].name.startsWith('Backup') && __store.items[r.to].name.startsWith('Audit'),
      );
      if (x) l.arrow = x;
      else delete l.arrow;
      __emit('relations');
    }, arrow);
    await settle(p);
    console.log('highway heads', arrow || 'not stated', await p.locator('.gr-tip').count());
  }

  // Link to: likely matches with a reason, then a search over every page
  await press('[data-k="n:z1"]');
  await press('.gr-card button:text-is("Link to…")');
  console.log('focus in the search', await p.evaluate(() => document.activeElement.type));
  console.log('likely', JSON.stringify((await all('.gr-to li')).slice(0, 2)), await text('.gr-to [role=status]'));
  await press('.gr-to button:text-is("Only notes not connected yet")');
  console.log('not connected', JSON.stringify(await all('.gr-to li b')));
  await press('.gr-to button:text-is("Only notes not connected yet")');
  await p.fill('.gr-to input', 'access');
  console.log('found', JSON.stringify(await all('.gr-to li b')));
  await p.fill('.gr-to input', 'no such thing');
  console.log('none', await text('.gr-to [role=status]'));
  await p.fill('.gr-to input', 'access');
  await p.press('.gr-to input', 'Enter');
  await p.waitForSelector('.gr-props');
  await settle(p);
  console.log('linked at once', (await rels()).pop(), '|', await text('#toast span'));

  // its properties: each one is saved as it changes, and typing survives the redraws
  await press('.gr-props [data-pick="depends on"]');
  console.log('verb', (await rels()).pop(), '|', await text('.gr-props [role=status]'));
  await p.fill('.gr-props textarea', 'Rules need strong passwords');
  await p.evaluate(() => __emit('relations'));
  await settle(p);
  console.log('typing kept', await p.inputValue('.gr-props textarea'));
  // which way it points: a press turns it, and pressing the chosen one again clears it
  const ways = '.gr-props [data-f="way"]';
  const way = async (x) => {
    await press(ways + '[data-pick="' + x + '"]');
    const l = await p.evaluate(() => Object.values(__store.relations).pop());
    console.log('way', x, JSON.stringify([l.from, l.to, l.arrow]), '|', await text('.gr-props > b'));
  };
  // words still in a box and a press straight after: both are kept, and nothing says someone else made a change
  await p.fill('.gr-props textarea', 'Rules need strong passwords today');
  console.log('ways', JSON.stringify(await all(ways)));
  await way('both');
  console.log(
    'two saves',
    (await p.evaluate(() => Object.values(__store.relations).pop())).why,
    '|',
    await text('.gr-props [role=status]'),
    '| merged',
    await p.locator('#toast:has-text("someone else")').count(),
  );
  for (const x of ['both', 'none', 'none', 'both', 'ab', 'ba']) await way(x);
  const last = () => p.evaluate(() => Object.values(__store.relations).pop());
  const r = await last();
  console.log('saved', JSON.stringify([r.from, r.label, r.to, r.why, r.status]));
  await p.locator('.gr-props label:has-text("own words") input').fill('comes after');
  await p.locator('.gr-props label:has-text("own words") input').blur();
  console.log('refused', await text('.gr-props [role=status]'), '| still', (await last()).label);
  // two presses in one moment, there and back: the last one counts
  await p.evaluate(() => {
    const b = document.querySelector('.gr-props [data-pick="maps to"]'),
      c = document.querySelector('.gr-props [data-pick="depends on"]');
    b.click();
    c.click();
  });
  await settle(p);
  console.log('there and back', (await last()).label);
  await press('.gr-props button:text-is("Close")');
  await press('.gr-card button:text-is("Edit link")');
  console.log('later', await text('.gr-props > b'), '|', await p.inputValue('.gr-props textarea'));
  await press('.gr-props button:text-is("Remove link")');
  console.log('removed', (await rels()).length, await text('#toast span'));
  await press('#toast button:text-is("Undo")');
  console.log('undone', (await rels()).length);

  // an official link that changes is no longer official
  await p.evaluate(() => {
    __store.relations.r0.status = 'official';
    __emit('relations');
  });
  await press('[data-k="n:a2"]');
  await press('.gr-card [data-k="e:r0"]');
  await press('.gr-props [data-pick="depends on"]');
  console.log('trust', await p.evaluate(() => __store.relations.r0.status), '|', await text('.gr-props [role=status]'));
  await p.keyboard.press('Escape');
  await settle(p);

  // drag one dot onto another
  await p.keyboard.press('Escape');
  await settle(p);
  // where a dot is once the map has stopped gliding: each frame of a glide draws every dot anew
  const mid = async (id) => {
    const at = await p.waitForFunction(
      (q) => {
        const dot = document.querySelector(q + ' circle:not(.gr-hit)'),
          was = window.__dot || {};
        if (!dot) return false;
        dot.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const r = dot.getBoundingClientRect(),
          now = { dot, x: r.x + r.width / 2, y: r.y + r.height / 2 };
        window.__dot = now;
        return was.dot === dot && was.x === now.x && was.y === now.y ? [now.x, now.y] : false;
      },
      '[data-k="n:' + id + '"]',
    );
    return at.jsonValue();
  };
  await p.setViewportSize({ width: 1366, height: 1600 });
  await settle(p);
  const from = await mid('a2'),
    to = await mid('b2');
  await p.mouse.move(...from);
  // Claude's background check draws the page again, before the first move and during the drag: the drag goes on
  const redraw = async () => {
    const map = await p.$('.gr-map');
    await p.evaluate(() => __emit('items'));
    await settle(p);
    return map.evaluate((m) => (m.isConnected ? 'kept' : 'drawn again'));
  };
  await p.mouse.down();
  console.log('a redraw while pressed: map', await redraw());
  await p.mouse.move(...to, { steps: 5 });
  console.log('a redraw while dragging: map', await redraw(), '| line', await p.locator('.gr-drag').count());
  await p.mouse.move(to[0] + 1, to[1]);
  await p.mouse.up();
  await p.waitForSelector('.gr-props');
  console.log('dragged', (await rels()).pop());
  await press('.gr-props button:text-is("Close")');

  // a plain press still picks, and what came in meanwhile is drawn once it is let go
  await p.keyboard.press('Escape');
  await settle(p);
  const dot = await mid('a1');
  await p.mouse.move(...dot);
  await p.mouse.down();
  await p.evaluate(() => {
    __store.items.a1.name = 'New name: came in meanwhile';
    __emit('items');
  });
  await p.mouse.up();
  await p.waitForSelector('.gr-card h3:text-is("New name: came in meanwhile")');
  console.log('pressed and drawn', await text('.gr-card h3'));
  // let go outside the page's window: nothing stays held
  await p.mouse.down();
  await p.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    __store.items.a1.name = 'Access rules';
    __emit('items');
  });
  await p.waitForSelector('.gr-card h3:text-is("Access rules")');
  console.log('after leaving the window', await text('.gr-card h3'));
  await p.mouse.up();

  // a link to another page, and an element that is fine on its own
  await p.keyboard.press('Escape');
  await settle(p);
  await press('[data-k="n:z1"]');
  await press('.gr-card button:text-is("Link to…")');
  await p.fill('.gr-to input', 'lost');
  console.log('other page', JSON.stringify(await all('.gr-to li')));
  await p.press('.gr-to input', 'Enter');
  await p.waitForSelector('.gr-props');
  await settle(p);
  console.log('listed under', JSON.stringify(await all('.gr-card h4')), await text('#toast span'));
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await settle(p);
  await press('[data-k="n:z2"]');
  await press('.gr-card button:text-is("Fine on its own")');
  console.log('set aside', JSON.stringify(await all('.gr-ti')), '|', await text('.gr-bar [role=status]'));

  // the Blocks look: the same groups as lists, kept with the page
  await press('[data-k="look:Blocks"]');
  await p.waitForSelector('.gr-map.blocks');
  const kept = () =>
    p.evaluate(() => JSON.stringify(Object.values(__store.recipes).map((x) => x.settings || x.set || x)));
  console.log('blocks', JSON.stringify(await all('.gr-n text')), '| kept', (await kept()).includes('"look":"blocks"'));
  await press('[data-k="n:a3"]');
  console.log('lit lines', await p.locator('.gr-n.hit').count(), 'lit highways', await p.locator('.gr-r.on').count());
  await press('[data-k="f:hub:b1"]');
  console.log('collapsed list keeps what is lit', await p.locator('.gr-n').count());
  await press('[data-k="f:hub:b1"]');
  await p.keyboard.press('Escape');
  await settle(p);
  await press('[data-k="look:Graph"]');
  await p.waitForSelector('.gr-map:not(.blocks)');
  console.log('back to dots', await p.locator('.gr-n').count());

  await open('p3');
  console.log('Kanban', JSON.stringify(await all('.gr-ti')), await p.locator('.gr-n').count());
  await p.setViewportSize({ width: 390, height: 844 });
  await open('p1');
  console.log('phone: extra width', await p.evaluate(() => document.documentElement.scrollWidth - innerWidth));

  // a long list is whole: the rest arrives by scrolling, with no count to press
  await p.evaluate(() => {
    for (let i = 0; i < 120; i++) __store.items['x' + i] = { topic: 't1', kind: 'term', name: 'Extra ' + i };
    __emit('items');
  });
  await settle(p);
  await press('[data-k="n:a1"]');
  await press('.gr-card button:text-is("Link to…")');
  await p.fill('.gr-to input', 'extra');
  // not the mark at the end of a growing list, which goes away while the last rows are drawn
  const rows = p.locator('.gr-to li:not(.growend)');
  console.log('long list', await text('.gr-to [role=status]'), '| at first under 120', (await rows.count()) < 120);
  for (let n = 0; n < 120;) {
    n = await rows.count();
    await rows.last().scrollIntoViewIfNeeded();
    if (n < 120) await p.waitForFunction((x) => document.querySelectorAll('.gr-to li').length > x, n);
  }
  console.log('scrolled to the end', await rows.count());

  // with motion on, a fold glides and ends in the same place
  await press('.gr-card button:text-is("Cancel linking")');
  await press('[data-k="n:a1"]');
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await press('[data-k="all"]');
  await p.waitForFunction(() => !document.querySelector('.gr-n'));
  console.log('glides to closed', await text('[data-k="all"]'));
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
