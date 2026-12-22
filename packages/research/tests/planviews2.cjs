// Matrix, decision table and workflow views. Each shows only when the page's things support it. The 2 x 2 moves a
// thing by arrow keys, with Undo. The comparison grid marks values that differ and edits a cell. The decision table
// finds overlapping rules and cases no rule covers, and a Try row names the rule a case meets. The workflow draws
// lanes by actor, flags a loop and a second start, and moves a step to another lane.
const { chromium, out: OUT, loaded, settle, closeDialogs } = require('./pw.cjs');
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
  // A late redraw from the last edit can put the old page's address back, so wait for the exact address.
  const openPage = async (id) => {
    const want = '#pages-tt1-' + id;
    await closeDialogs(p);
    await settle(p);
    await p.goto('file://' + OUT + '/index.html' + want);
    for (let i = 0; i < 3; i++) {
      const ok = await p
        .waitForFunction((w) => location.hash === w, want, { timeout: 5000 })
        .then(
          () => true,
          () => false,
        );
      await settle(p);
      if (ok && (await p.evaluate((w) => location.hash === w, want))) return;
      await p.evaluate((w) => (location.hash = w), want);
    }
  };
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      it = (ref, name, kind, props, extra) =>
        Object.assign({ topic: 't1', kind, ref, name, status: 'not checked', impact: 'Medium', props }, extra || {});
    Object.assign(S.items, {
      m1: it('D1', 'Cheap fix', 'document', { effort: 2, value: 8 }, { impact: 'High' }),
      m2: it('D2', 'Big rebuild', 'document', { effort: 9, value: 9 }),
      m3: it('D3', 'Tidy docs', 'document', { effort: 1, value: 2 }, { impact: 'Low' }),
      r1: it('F1', 'Personal data', 'framework', { 'if risk': 'high', 'if data': 'personal', 'then review': 'legal' }),
      r2: it('F2', 'High risk', 'framework', { 'if risk': 'high', 'then review': 'security' }),
      r3: it('F3', 'Low risk', 'framework', { 'if risk': 'low', 'if data': 'public', 'then review': 'none' }),
      w1: it('T1', 'Draft', 'term', { actor: 'Author', next: 'T2' }),
      w2: it('T2', 'Review', 'term', { actor: 'Reviewer', next: ['T3', 'T1'] }),
      w3: it('T3', 'Publish', 'term', { actor: 'Author', next: 'T4' }),
      w4: it('T4', 'Archive', 'term', { actor: 'Reviewer' }),
      w5: it('T5', 'Import', 'term', { actor: 'Author', next: 'Draft' }),
      w6: it('T6', 'Late note', 'term', { actor: 'Reviewer', next: 'Publish' }),
    });
    S.containers = {
      c1: { topic: 't1', name: 'Options', kind: 'table', filter: { kind: 'document' } },
      c2: { topic: 't1', name: 'Rules', kind: 'table', filter: { kind: 'framework' } },
      c3: { topic: 't1', name: 'Steps', kind: 'table', filter: { kind: 'term' } },
    };
    S.pages = {
      p1: { topic: 't1', name: 'Options', containers: ['c1'], at: 1 },
      p2: { topic: 't1', name: 'Rules', containers: ['c2'], at: 2 },
      p3: { topic: 't1', name: 'Steps', containers: ['c3'], at: 3 },
    };
    ['items', 'containers', 'pages'].forEach(__emit);
  });
  const modes = () => p.$$eval('.pmodes button', (x) => x.map((b) => b.textContent));
  const props = (id) => p.evaluate((id) => JSON.stringify(__store.items[id].props), id);
  // the 2 x 2
  await openPage('pp1');
  await p.waitForSelector('.pmodes button:text-is("Matrix")');
  console.log('options modes', JSON.stringify(await modes()));
  await p.click('.pmodes button:text-is("Matrix")');
  await p.waitForSelector('svg.mx');
  console.log(
    'axes',
    await p.$eval('select[aria-label="Across"]', (s) => s.selectedOptions[0].text),
    await p.$eval('select[aria-label="Up"]', (s) => s.selectedOptions[0].text),
  );
  console.log('dots', await p.$$eval('svg.mx .mx-card', (x) => x.length));
  await p.selectOption('select[aria-label="Up"]', { label: 'value' });
  await p.waitForSelector('svg.mx[aria-label="value against Impact"]');
  await p.selectOption('select[aria-label="Across"]', { label: 'effort' });
  await p.waitForSelector('svg.mx[aria-label="value against effort"]');
  await p.focus('svg.mx .mx-card[data-id="m3"]');
  await p.keyboard.press('ArrowUp');
  await p.waitForSelector('svg.mx .mx-card[data-id="m3"]:not([data-y="2"])');
  console.log('arrow up', await props('m3'), '|', await p.textContent('#toast span'));
  await p.click('#toast button:text-is("Undo")');
  await p.waitForSelector('svg.mx .mx-card[data-id="m3"][data-y="2"]');
  console.log('undone', await props('m3'));
  await p.click('button:text-is("Name the quarters")');
  await p.fill('#f_q1', 'Big bets');
  await p.click('dialog button[type=submit]');
  await p.waitForSelector('svg.mx .mx-qname');
  console.log('quarter of Big rebuild', await p.textContent('tr[data-id="m2"] td:last-child'));
  // the comparison grid
  await p.click('.seg button:text-is("Comparison grid")');
  await p.waitForSelector('table.cmp');
  console.log('grid fields', JSON.stringify(await p.$$eval('table.cmp tbody th', (x) => x.map((t) => t.textContent))));
  console.log(
    'differs',
    JSON.stringify(
      await p.$$eval('table.cmp td.cmp-diff', (x) =>
        x.map((t) => t.getAttribute('data-id') + ':' + t.closest('tr').getAttribute('data-field')),
      ),
    ),
  );
  await p.click('tr[data-field="own:impact"] td[data-id="m2"] button');
  await p.fill('#f_v', 'low');
  await p.click('dialog button[type=submit]');
  await p.waitForFunction(() => __store.items.m2.impact === 'Low');
  console.log('impact edited', await p.evaluate(() => __store.items.m2.impact));
  // the decision table
  await openPage('pp2');
  await p.waitForSelector('.pmodes button:text-is("Decision table")');
  console.log('rules modes', JSON.stringify(await modes()));
  await p.click('.pmodes button:text-is("Decision table")');
  await p.waitForSelector('table.dt');
  console.log('columns', JSON.stringify(await p.$$eval('table.dt thead th', (x) => x.map((t) => t.textContent))));
  console.log('checks', JSON.stringify(await p.$$eval('.dt-find li', (x) => x.map((t) => t.textContent))));
  await p.selectOption('select[aria-label="Try risk"]', 'high');
  await p.waitForFunction(() => document.querySelector('select[aria-label="Try risk"]').value === 'high');
  await p.selectOption('select[aria-label="Try data"]', 'public');
  await p.waitForFunction(() => /Rule/.test(document.querySelector('.dt-said').textContent));
  console.log('try', await p.textContent('.dt-said'));
  await p.click('.seg button:text-is("First: the first rule that matches")');
  await p.waitForFunction(() => !/both match/.test(document.querySelector('section').parentNode.textContent));
  console.log('first policy checks', JSON.stringify(await p.$$eval('.dt-find li', (x) => x.map((t) => t.textContent))));
  await p.click('tr[data-id="r2"] td.dt-in:nth-of-type(4) button');
  await p.fill('#f_v', 'low');
  await p.click('dialog button[type=submit]');
  await p.waitForFunction(() => __store.items.r2.props['if data'] === 'low');
  console.log('condition added', await props('r2'));
  // the workflow
  await openPage('pp3');
  await p.waitForSelector('.pmodes');
  await p.waitForSelector('.pmodes button:text-is("Workflow")');
  console.log('steps modes', JSON.stringify(await modes()));
  await p.click('.pmodes button:text-is("Workflow")');
  await p.waitForSelector('svg.wf');
  console.log('summary', await p.textContent('section:has(svg.wf) .sowhat'));
  console.log('warning', await p.textContent('section:has(svg.wf) .xwarn'));
  console.log(
    'lanes',
    JSON.stringify(await p.$$eval('svg.wf .tl-lanename', (x) => x.map((t) => t.textContent))),
    'loops',
    await p.$$eval('svg.wf .wf-link.loop', (x) => x.length),
  );
  await p.focus('svg.wf .wf-step[data-id="w3"]');
  await p.keyboard.press('ArrowDown');
  await p.waitForSelector('svg.wf .wf-step[data-id="w3"][data-actor="Reviewer"]');
  console.log('moved lane', await props('w3'), '|', await p.textContent('#toast span'));
  // the new interface's menu offers the views that fit this page, each with an icon
  await p.evaluate(() => (location.hash = '#settings'));
  await p.waitForSelector('#tkNew');
  await p.check('#tkNew');
  await p.waitForFunction(() => document.body.classList.contains('ui2'));
  await openPage('pp3');
  await p.waitForSelector('#tkTop .tk-segbtn');
  console.log('top bar', await p.$$eval('#tkTop .tk-segbtn', (x) => x.map((e) => e.dataset.mode).join(' ')));
  await p.click('#tkView');
  await p.waitForSelector('#tkViews:popover-open');
  console.log(
    'good for this page',
    await p.$$eval('#tkViews section:first-child [data-mode]', (x) => x.map((e) => e.dataset.mode).join(' ')),
  );
  await p.click('#tkViews [data-mode="workflow"]');
  await p.waitForSelector('svg.wf');
  console.log('workflow from the gallery', await p.$$eval('svg.wf .wf-step', (x) => x.length));
  // on a phone the menu has the views used last, each with its icon
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForSelector('#tkMenuBtn:visible');
  await settle(p);
  await p.click('#tkMenuBtn');
  await p.waitForSelector('#tkSheet[open] [data-mode="workflow"]');
  console.log(
    'phone menu views',
    await p.$$eval('#tkSheet [data-mode]', (x) =>
      x.map((e) => e.dataset.mode + (e.querySelector('path[d]:not([d=""])') ? '' : ' (no icon)')).join(' '),
    ),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
