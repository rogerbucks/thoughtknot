// Pole (spec/62): goals stay put, and each note sits near the goals it is for and away from those it is against. A person
// makes a goal, drags a note onto it, and chooses For, Neither or Against. Then the same page on a phone.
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
        ['Safe data', { goal: true }],
        ['Low cost', {}, 'goal'],
        ['Encrypt disks', {}],
        ['Free tools', { supports: 'Low cost' }],
        ['Buy it all', {}],
        ['Plants', {}],
      ].forEach(([name, props, kind], i) => {
        S.items['i' + i] = { topic: 't1', kind: kind || 'control', name, status: 'not checked', props };
      });
      S.relations = {};
      [
        ['i2', 'i0', 'supports', 'official'],
        ['i4', 'i1', 'contradicts', 'my link'],
        ['i4', 'i0', 'supports', 'my link'],
      ].forEach(([from, to, label, status], i) => {
        S.relations['r' + i] = { topic: 't1', from, to, label, status };
      });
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
  const names = { poles: 'Pole' };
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
  const marks = (p) => p.$$eval('.po-goal, .po-note', (x) => x.map((e) => e.getAttribute('aria-label')).join(' / '));
  const links = (p) =>
    p.evaluate(() =>
      Object.values(__store.relations)
        .map((r) => [r.from, r.label, r.to].join(' '))
        .sort()
        .join(', '),
    );
  // how far a note is from a goal in the picture
  const far = (p, a, c) =>
    p.evaluate(
      ([x, y]) => {
        const at = (id) => {
          const r = document.querySelector('#view svg [data-id="' + id + '"] rect');
          return ['x', 'y'].map(
            (k, i) => Number(r.getAttribute(k)) + Number(r.getAttribute(i ? 'height' : 'width')) / 2,
          );
        };
        return Math.hypot(at(x)[0] - at(y)[0], at(x)[1] - at(y)[1]);
      },
      [a, c],
    );

  let { ctx, p } = await start({ width: 1366, height: 900 }, false);
  await open(p, 'poles');
  console.log(await says(p), '| waiting', await p.$$eval('.pl-chip', (x) => x.map((e) => e.textContent).join(', ')));
  console.log('marks', await marks(p));
  console.log('near what it is for', (await far(p, 'i2', 'i0')) < (await far(p, 'i2', 'i1')), '| dashed', await p.$$eval('.po-line.no', (x) => x.length)); // prettier-ignore
  console.log('away from what it is against', (await far(p, 'i4', 'i0')) < (await far(p, 'i4', 'i1')));

  // a drag onto a goal makes the note for it
  await drag(p, '.pl-chip[data-id="i5"]', '.po-goal[data-id="i1"]');
  console.log('dragged', await links(p), '|', await toast(p));
  await undo(p);
  console.log('undone', await links(p));

  // the card: against, then neither. A goal named in the note's own property comes off there
  await press(p, '.po-note[data-id="i3"]');
  const ask = (goal, word) => '.po-ask[aria-label="' + goal + '"] button:text-is("' + word + '")';
  await p.click(ask('Safe data', 'Against'));
  await settle(p);
  console.log('against', await toast(p), '|', await links(p));
  await p.click(ask('Low cost', 'Neither'));
  await settle(p);
  console.log('neither', await p.evaluate(() => JSON.stringify(__store.items.i3.props)), '|', await toast(p));
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('let go', await p.$$eval('.po-card', (x) => x.length));

  // the table says the same, and a note becomes a goal and back
  await p.selectOption('[data-k="pt:i2:i0"]', '-1');
  await settle(p);
  console.log('table', await toast(p), '|', await links(p));
  await press(p, '.pl-chip[data-id="i5"]');
  await p.click('.po-card button:text-is("Make it a goal")');
  await settle(p);
  console.log('a goal', await says(p), '|', await toast(p));
  await undo(p);
  console.log('no goal', await says(p));

  await open(p, 'poles', 'allpages');
  console.log('all pages |', await says(p));
  await open(p, 'poles', 'p2');
  console.log('empty |', await says(p));
  await ctx.close();

  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  await open(p, 'poles');
  console.log('phone', await p.$$eval('.po-goal, .po-note', (x) => x.length), 'marks | fits', await fits(p));
  await p.tap('.pl-chip[data-id="i5"]');
  await settle(p);
  await p.tap(ask('Low cost', 'For'));
  await settle(p);
  console.log('tapped', await toast(p));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
