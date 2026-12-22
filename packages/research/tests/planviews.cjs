// Dates and planning views: start and due dates on items and to-dos. Timeline and Project plan show as page views
// only when the page's things have dates. A drag or an arrow key moves dates everywhere, with Undo. To-dos show as
// a list, a timeline or a project plan. A dependency that starts too early and an overdue task are named in words.
const { chromium, out: OUT, loaded } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store;
    Object.assign(S.items, {
      a1: {
        topic: 't1',
        kind: 'control',
        ref: 'C1',
        name: 'Scope the review',
        status: 'not checked',
        start: '2099-03-01',
        due: '2099-03-05',
      },
      a2: {
        topic: 't1',
        kind: 'control',
        ref: 'C2',
        name: 'Collect evidence',
        status: 'not checked',
        start: '2099-03-03',
        due: '2099-03-12',
        props: { 'depends on': 'C1', percent: 40 },
      },
      a3: {
        topic: 't1',
        kind: 'control',
        ref: 'C3',
        name: 'Sign-off',
        status: 'not checked',
        props: { date: '2099-03-20', milestone: true },
      },
      b1: { topic: 't1', kind: 'risk', ref: 'R1', name: 'Undated risk', status: 'not checked' },
    });
    S.containers = {
      c1: { topic: 't1', name: 'Controls', kind: 'table', filter: { kind: 'control' } },
      c2: { topic: 't1', name: 'Risks', kind: 'table', filter: { kind: 'risk' } },
    };
    S.pages = {
      p1: { topic: 't1', name: 'Review plan', containers: ['c1'], at: 1 },
      p2: { topic: 't1', name: 'Risks', containers: ['c2'], at: 2 },
    };
    S.plans = {
      t1: { topic: 't1', pri: 'High', action: 'Send the survey', status: 'Open', due: '2020-01-10', createdAt: 1 },
      t2: {
        topic: 't1',
        pri: 'Low',
        action: 'Read replies',
        status: 'Open',
        start: '2099-01-02',
        due: '2099-01-09',
        createdAt: 2,
      },
    };
    ['items', 'containers', 'pages', 'plans'].forEach(__emit);
  });
  const modes = () =>
    p.$$eval('.pmodes button', (x) =>
      x.map((b) => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')),
    );
  const rec = (c, id) =>
    p.evaluate(
      ([c, id]) => {
        const r = __store[c][id];
        return 'start ' + (r.start || '-') + ', due ' + (r.due || '-') + ', ' + JSON.stringify(r.props || {});
      },
      [c, id],
    );
  // a page without dates offers only the fixed views
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp2');
  await p.waitForSelector('.pmodes');
  console.log('undated page modes', JSON.stringify(await modes()));
  // a page with dated things offers Timeline and Project plan too
  await p.goto('file://' + OUT + '/index.html#pages-tt1-pp1');
  await p.waitForSelector('.pmodes button:text-is("Timeline")');
  console.log('dated page modes', JSON.stringify(await modes()));
  await p.click('.pmodes button:text-is("Project plan")');
  await p.waitForSelector('svg.gt');
  console.log(
    'plan rows',
    JSON.stringify(await p.$$eval('svg.gt .gt-row', (x) => x.map((g) => g.getAttribute('data-id')))),
  );
  console.log('milestone drawn', await p.$$eval('svg.gt .gt-ms', (x) => x.length));
  console.log('arrows', await p.$$eval('svg.gt .gt-link', (x) => x.map((l) => l.getAttribute('class')).join(',')));
  console.log(
    'check column',
    JSON.stringify(await p.$$eval('tr[data-id="a2"] .pill', (x) => x.map((s) => s.textContent))),
  );
  // arrow keys move a bar a day; Undo puts it back
  await p.focus('svg.gt .gt-row[data-id="a1"]');
  await p.keyboard.press('ArrowRight');
  await p.waitForSelector('svg.gt .gt-row[data-id="a1"][data-start="2099-03-02"]');
  console.log(
    'focus kept after redraw',
    await p.waitForFunction(() => document.activeElement.getAttribute('data-id') === 'a1').then(() => true),
  );
  console.log('after right arrow', await rec('items', 'a1'), '|', await p.textContent('#toast span'));
  await p.click('#toast button:text-is("Undo")');
  await p.waitForSelector('svg.gt .gt-row[data-id="a1"][data-start="2099-03-01"]');
  console.log('after undo', await rec('items', 'a1'));
  // Shift+arrow moves only the due date; a date from a property is written back to that property
  await p.focus('svg.gt .gt-row[data-id="a2"]');
  await p.keyboard.press('Shift+ArrowLeft');
  await p.waitForSelector('svg.gt .gt-row[data-id="a2"][data-end="2099-03-11"]');
  console.log('due only', await rec('items', 'a2'));
  await p.focus('svg.gt .gt-row[data-id="a3"]');
  await p.keyboard.press('Alt+ArrowRight');
  await p.waitForSelector('svg.gt .gt-row[data-id="a3"][data-start="2099-03-27"]');
  console.log('milestone a week later', await rec('items', 'a3'));
  // drag a bar two days to the right, once the page has drawn it
  const bar = await p.waitForFunction(() => {
    const r = document.querySelector('svg.gt .gt-row[data-id="a1"] .gt-bar'),
      b = r && r.getBoundingClientRect();
    return b && b.height > 0 && b.y > 0 ? [b.x + 4, b.y + b.height / 2, b.width / 5] : null;
  });
  const [bx, by, ppd] = await bar.jsonValue(),
    box = [bx, by];
  await p.mouse.move(box[0], box[1]);
  await p.mouse.down();
  await p.mouse.move(box[0] + ppd, box[1], { steps: 3 });
  await p.mouse.move(box[0] + 2 * ppd, box[1], { steps: 3 });
  await p.mouse.up();
  await p.waitForSelector('svg.gt .gt-row[data-id="a1"][data-start="2099-03-03"]');
  console.log('after drag', await rec('items', 'a1'));
  // the dates dialog refuses a start after the due date
  await p.click('tr[data-id="a1"] button:text-is("Dates")');
  await p.fill('#f_start', '2099-04-01');
  await p.click('dialog button[type=submit]');
  await p.waitForFunction(() => document.querySelector('dialog .ferr').textContent);
  console.log('refused', await p.textContent('dialog .ferr'));
  await p.click('dialog button:text-is("Cancel")');
  // the timeline: lanes by kind, a dot for one date
  await p.click('.pmodes button:text-is("Timeline")');
  await p.waitForSelector('svg.tl');
  console.log(
    'timeline marks',
    await p.$$eval('svg.tl .tl-mark', (x) => x.length),
    'dots',
    await p.$$eval('svg.tl .tl-dot', (x) => x.length),
    'lanes',
    JSON.stringify(await p.$$eval('svg.tl .tl-lanename', (x) => x.map((t) => t.textContent))),
  );
  await p.click('.tl-ctl button:text-is("One lane")');
  await p.waitForFunction(() => !document.querySelector('svg.tl .tl-lanename'));
  console.log(
    'one lane kept per page',
    // the page's timeline recipe is a record in the workspace (spec/36)
    await p.evaluate(() => __store.recipes['rc-p1-timeline'].settings.lane),
  );
  // to-dos: dates in the form; show as a list, a timeline or a project plan; overdue in words
  await p.goto('file://' + OUT + '/index.html#plan-tt1');
  await p.waitForSelector('.todo-show');
  console.log('to-do views', JSON.stringify(await p.$$eval('.todo-show button', (x) => x.map((b) => b.textContent))));
  console.log('overdue in words', await p.isVisible('tr:has-text("Send the survey") .pill:text-is("Overdue")'));
  await p.click('button:text-is("Add action")');
  await p.fill('#f_action', 'Write the summary');
  await p.fill('#f_start', '2099-02-01');
  await p.fill('#f_due', '2099-01-01');
  await p.click('dialog button[type=submit]');
  console.log('form refuses', await p.textContent('dialog .ferr'));
  await p.fill('#f_due', '2099-02-10');
  await p.click('dialog button[type=submit]');
  await p.waitForFunction(() => Object.values(__store.plans).some((r) => r.action === 'Write the summary'));
  console.log(
    'to-do saved',
    await p.evaluate(() => {
      const r = Object.values(__store.plans).find((r) => r.action === 'Write the summary');
      return 'start ' + r.start + ', due ' + r.due;
    }),
  );
  await p.click('.todo-show button:text-is("Project plan")');
  await p.waitForSelector('svg.gt');
  console.log('to-do plan rows', await p.$$eval('svg.gt .gt-row', (x) => x.length));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
