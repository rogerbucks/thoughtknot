const OUT = require('./pw.cjs').out;
const { chromium, settle } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
// Methods for one page and its sub-pages (spec/24).
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#methods');
  await p.waitForFunction(() => window.__methods && window.__pm);
  await p.evaluate(() => {
    const s = window.__store;
    s.items.m4 = {
      topic: 't1',
      kind: 'procedure',
      ref: 'E1',
      name: 'Vendor review',
      status: 'not checked',
      note: '1. Collect the contract\n2. Check where data is kept',
    };
    s.pages = {
      p1: { topic: 't1', name: 'Vendors', parent: '', containers: [], at: 1 },
      p2: { topic: 't1', name: 'Vendor A', parent: 'p1', containers: [], at: 1 },
      p3: { topic: 't1', name: 'Costs', parent: '', containers: [], at: 2 },
    };
    ['items', 'pages'].forEach(window.__emit);
  });
  await settle(p);
  const on = (id) => p.evaluate((id) => window.__pm.on(id), id);
  const tool = (n, a) =>
    p.evaluate(
      ([n, a]) =>
        window.__methods.tool(n, a).then(
          (r) => r,
          (e) => 'refused: ' + e.message,
        ),
      [n, a],
    );
  const use = async (page) => {
    await p.click('button:text-is("Use a method")');
    await p.selectOption('#f_item', 'm4');
    await p.selectOption('#f_page', page);
    await p.click('dialog button[type=submit]');
    await settle(p);
  };
  // on one page: there and below it, not beside it
  await p.click('button:text-is("Use a method")');
  console.log('places', JSON.stringify(await p.$$eval('#f_page option', (x) => x.map((o) => o.textContent.trim()))));
  await p.click('dialog button:text-is("Cancel")');
  await use('p1');
  console.log('applies', JSON.stringify([await on('p1'), await on('p2'), await on('p3')]));
  // the same method for the whole workspace has its own steps
  await use('');
  console.log('uses', await p.$$eval('section.muse', (x) => x.length));
  console.log('same place', await tool('use_method', { method: 'Vendor review', page: 'Vendors' }));
  console.log('no such page', await tool('use_method', { method: 'Vendor review', page: 'Nowhere' }));
  // Claude names the page, and the nearest use wins
  const step = { method: 'Vendor review', step: 1, state: 'done', evidence: 'Contract v2' };
  console.log('no page', await tool('record_step', step));
  console.log('on a sub-page', await tool('record_step', { ...step, page: 'Vendor A' }));
  console.log(
    'whole workspace',
    await tool('record_step', { ...step, step: 2, page: 'Whole workspace', evidence: 'Data map' }),
  );
  const read = async (a) =>
    JSON.stringify(
      JSON.parse(await tool('get_methods', a)).map((u) => [u.appliesTo, u.steps.map((s) => s.state).join(' ')]),
    );
  console.log('all', await read({}));
  console.log('costs page', await read({ page: 'Costs' }));
  // a person confirms, then moves the method: evidence and confirmation go with it
  const card = (t) => `section.muse:has(select[id^="mpgfor"] option:checked:text("${t}"))`;
  await p.click(`${card('Vendors')} tr.mstep:nth-child(1) button:text-is("Confirm")`);
  await settle(p);
  const pageUse = () =>
    p.evaluate(() => {
      const u = window.__methods.uses().find((x) => x.page);
      return u ? [u.page, u.steps[0].evidence, u.steps[0].checked] : null;
    });
  const before = await p.evaluate(() => window.__methods.uses().find((x) => x.page).id);
  await p.selectOption('#mpgfor' + before, 'p3');
  await settle(p);
  console.log('moved', JSON.stringify(await pageUse()), '|', (await p.textContent('#toast')).trim());
  await p.click('#toast button');
  await settle(p);
  console.log('undone', JSON.stringify(await pageUse()));
  await p.selectOption('#mpgfor' + before, '');
  await settle(p);
  console.log('clash', JSON.stringify(await pageUse()), '|', (await p.textContent('#toast')).trim());
  console.log('shown again as', await p.$eval('#mpgfor' + before, (s) => s.value));
  // from the page
  await p.evaluate(() => window.__pm.act('p2'));
  console.log(
    'page list',
    JSON.stringify(await p.$$eval('#mpgdlg li', (x) => x.map((l) => l.innerText.replace(/\s+/g, ' ')))),
  );
  await p.click('#mpgdlg button:text-is("See the steps")');
  await settle(p);
  console.log('filter', await p.inputValue('#mpgfilter'), await p.$$eval('section.muse', (x) => x.length));
  await p.selectOption('#mpgfilter', 'p3');
  await settle(p);
  console.log('filter costs', await p.$$eval('section.muse', (x) => x.length));
  await p.selectOption('#mpgfilter', '');
  await settle(p);
  // the page goes and comes back
  await p.evaluate(() => {
    window.__was = window.__store.pages.p1;
    delete window.__store.pages.p1;
    window.__emit('pages');
  });
  await settle(p);
  console.log(
    'page deleted',
    await p.$eval('#mpgfor' + before, (s) => s.selectedOptions[0].textContent),
    JSON.stringify(await pageUse()),
    JSON.stringify(await on('p2')),
  );
  await p.evaluate(() => {
    window.__store.pages.p1 = window.__was;
    window.__emit('pages');
  });
  await settle(p);
  console.log('page restored', JSON.stringify(await on('p2')));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
