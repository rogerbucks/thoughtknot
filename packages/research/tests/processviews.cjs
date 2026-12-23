// The process views (spec/61): State machine, Pipeline, Event flow, Petri net and Actor model show the same steps and
// arrows. A person links notes, types events and conditions, moves cards and gives steps to actors. Each change is
// saved on the note or the link, with Undo. Then the same page on a phone.
const { chromium, out: OUT, settle, loaded } = require('./pw.cjs');
const fs = require('fs');
const VIEWS = ['states', 'pipeline', 'events', 'petri', 'actors'];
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
        ['Draft', 'Author', 'event'],
        ['Check', 'Checker'],
        ['Review', 'Editor'],
        ['Rewrite', 'Author'],
        ['Out', 'Editor', 'event'],
        ['Plants'],
      ].forEach(([name, actor, flow], i) => {
        const props = {};
        if (actor) props.actor = actor;
        if (flow) props['flow type'] = flow;
        S.items['i' + i] = { topic: 't1', kind: 'control', name, status: 'not checked', props };
      });
      S.relations = {};
      [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 1],
        [2, 4],
      ].forEach((l, i) => {
        S.relations['r' + i] = { topic: 't1', from: 'i' + l[0], to: 'i' + l[1], label: 'next', status: 'my link' };
      });
      S.relations.r1.status = 'official';
      const note = (text, y) => ({ topic: 't1', type: 'note', container: 'c2', text, x: 40, y });
      S.boardels = { a: note('First', 80), b: note('Second', 180) };
      S.boardels.a.props = { next: 'b' };
      S.containers = {
        c1: { topic: 't1', name: 'All of it', kind: 'table', filter: {} },
        c2: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} },
      };
      S.pages = {
        p1: { topic: 't1', name: 'Publishing', containers: ['c1'], at: 1 },
        p2: { topic: 't1', name: 'Empty', containers: [], at: 2 },
        p3: { topic: 't1', name: 'Plain notes', containers: ['c2'], at: 3 },
      };
      S.plans = {};
      ['items', 'relations', 'containers', 'pages', 'boardels', 'plans'].forEach(__emit);
    });
    return { ctx, p };
  };
  const names = { states: 'State machine', pipeline: 'Pipeline', events: 'Event flow', petri: 'Petri net', actors: 'Actor model' }; // prettier-ignore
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
  const step = (id) => '#view .wf-step[data-id="' + id + '"]';
  const rel = (p, id) =>
    p.evaluate((x) => {
      const { event, guard, status } = __store.relations[x];
      return [event, guard, status].join(' | ');
    }, id);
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

  let { ctx, p } = await start({ width: 1366, height: 900 }, false);
  for (const v of VIEWS) {
    await open(p, v);
    console.log(v, '|', await says(p), '|', await p.$$eval('.pl-chip', (x) => x.map((e) => e.textContent).join()));
  }

  // ---------- state machine: events and conditions belong to the link ----------
  await open(p, 'states');
  await type(p, 'ev:i2>i3', 'Says no');
  console.log('event', await rel(p, 'r2'), '|', await toast(p));
  await type(p, 'if:i1>i2', 'All linked');
  console.log('official link', await rel(p, 'r1'));
  await undo(p);
  console.log('undone', await rel(p, 'r1'));
  await type(p, 'ev:i2>i4', 'Says no');
  console.log('clash', await p.textContent('.xwarn'));
  await type(p, 'if:i2>i4', 'No open points');
  console.log('settled', await p.$$eval('.xwarn', (x) => x.length));
  console.log('on the arrows', await p.$$eval('.pr-said', (x) => x.map((e) => e.textContent).join(', ')));
  console.log(
    'starts and ends',
    await p.$$eval('.pr-start', (x) => x.length),
    await p.$$eval('.pr-ring', (x) => x.map((e) => e.closest('.wf-step').dataset.id).join()),
  );
  await press(p, '.pl-chip[data-id="i5"]');
  console.log('saying', await p.textContent('.wf-saying'));
  await press(p, step('i0'));
  console.log('linked', await toast(p), '|', await p.$$eval('.wf-step', (x) => x.length), 'states');
  await undo(p);
  await press(p, step('i0'));
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('let go', await p.$$eval('.wf-saying', (x) => x.length));

  // a link that is only a name in the note's own property keeps its event on that note
  await open(p, 'states', 'p3');
  await type(p, 'ev:a>b', 'Ready');
  console.log('on the note', await p.evaluate(() => JSON.stringify(__store.boardels.a.nextOn)));

  // ---------- pipeline ----------
  await open(p, 'pipeline');
  const cols = () =>
    p.$$eval('.pp .kcol', (x) =>
      x
        .map((c) => c.dataset.step + ':' + [...c.querySelectorAll('.kcard')].map((e) => e.dataset.id).join('+'))
        .join(' '),
    );
  console.log('columns', await cols());
  console.log('loops', await p.$$eval('#view li', (x) => x.map((e) => e.textContent).filter((t) => /leads to/.test(t)).join())); // prettier-ignore
  await drag(p, '.kcard[data-id="i4"] p', '.kcol[data-step="2"] h3');
  console.log('dragged', await cols(), '|', await toast(p));
  await undo(p);
  await p.click('.pl-chip[data-id="i5"]');
  await settle(p);
  console.log('new step', await cols());
  await p.click('.kcard[data-id="i5"] button:text-is("←")');
  await settle(p);
  console.log('moved back', await cols());
  await p.click('.kcard[data-id="i5"] button:text-is("×")');
  await settle(p);
  console.log('taken off', await cols(), '|', await toast(p));

  // ---------- event flow ----------
  await open(p, 'events');
  await p.selectOption('[data-k="ef:i1"]', 'event');
  await settle(p);
  console.log('an event', await toast(p), '|', await p.$$eval('.xwarn', (x) => x.map((e) => e.textContent).join()));
  console.log('shapes', await p.$$eval('path.pr-event', (x) => x.length), 'events');
  await undo(p);
  await drag(p, step('i4'), '.pl-chip[data-id="i5"]');
  console.log('dragged', await toast(p));
  await undo(p);
  // a change that comes in between the press and the first move waits, so the drag is not lost
  const held = await mid(p, step('i4')),
    onto = await mid(p, '.pl-chip[data-id="i5"]');
  await p.mouse.move(...held);
  await p.mouse.down();
  await p.evaluate(() => {
    __store.items.i5.name = 'Ferns';
    __emit('items');
  });
  await settle(p);
  await p.mouse.move(...onto, { steps: 4 });
  await p.mouse.up();
  await settle(p);
  console.log('dragged past a change', await toast(p));
  await undo(p);
  // a press that is no drag still picks, and shows what came in
  await p.mouse.move(...held);
  await p.mouse.down();
  await p.evaluate(() => {
    __store.items.i5.name = 'Plants';
    __emit('items');
  });
  await p.mouse.up();
  await settle(p);
  console.log('pressed', await p.textContent('.wf-saying'), '|', await p.textContent('.pl-chip[data-id="i5"]'));
  await p.keyboard.press('Escape');
  await settle(p);

  // ---------- Petri net ----------
  await open(p, 'petri');
  const run = async (name) => {
    await p.click('button:text-is("Do: ' + name + '")');
    await settle(p);
    return p.textContent('.pr-say');
  };
  console.log('at first', await p.textContent('.pr-say'), '| tokens', await p.$$eval('.pr-token', (x) => x.length));
  console.log('1', await run('Check'));
  console.log('2', await run('Review'));
  console.log('3', await run('Rewrite'));
  console.log('4', await run('Check'), '| tokens', await p.$$eval('.pr-token', (x) => x.length));
  console.log('nothing saved', await p.evaluate(() => JSON.stringify(__store.items.i0.props)));
  await p.click('button:text-is("Start again")');
  await settle(p);
  console.log('again', await p.textContent('.pr-say'));
  await type(p, 'tk:i0', '3');
  console.log('three', await p.$$eval('.pr-token', (x) => x.length), '|', await toast(p));
  await undo(p);

  // ---------- actor model ----------
  await open(p, 'actors');
  const boxes = () =>
    p.$$eval('.pr-actor', (x) =>
      x
        .map((e) => e.dataset.actor + ':' + [...e.querySelectorAll('.wf-step')].map((s) => s.dataset.id).join('+'))
        .join(' '),
    );
  console.log('actors', await boxes());
  console.log('messages', await p.$$eval('.pr-said', (x) => x.map((e) => e.textContent).join(', ')));
  await drag(p, step('i4'), '.pr-actor[data-actor="Checker"] .pr-who');
  console.log('given', await boxes(), '|', await toast(p));
  await undo(p);
  await press(p, '.pl-chip[data-id="i5"]');
  await press(p, '.pr-actor[data-actor="Editor"] .pr-head');
  console.log('pressed', await boxes());
  await p.click('button:text-is("Add an actor")');
  await p.fill('dialog input', 'Printer');
  await p.click('dialog button:text-is("Add")');
  await settle(p);
  console.log('added', await boxes());

  // every page at once, and a page with nothing on it
  for (const v of VIEWS) {
    await open(p, v, 'allpages');
    const all = await says(p);
    await open(p, v, 'p2');
    console.log('all pages', v, '|', all, '| empty |', await says(p));
  }
  await ctx.close();

  ({ ctx, p } = await start({ width: 390, height: 844 }, true));
  for (const v of VIEWS) {
    await open(p, v);
    console.log(
      'phone',
      v,
      await p.$$eval('#view .wf-step, #view .kcard', (x) => x.length),
      'notes | fits',
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    );
  }
  await open(p, 'states');
  await p.tap('.pl-chip[data-id="i5"]');
  await settle(p);
  await p.tap(step('i0'));
  await settle(p);
  console.log('tapped', await toast(p));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
