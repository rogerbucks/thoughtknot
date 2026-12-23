// Page model step 2: a labelled line between two elements becomes a relation, only when asked, with one Undo.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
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
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      item = (kind, name) => ({ topic: 't1', kind, name, status: 'not checked' }),
      link = (from, to, label, more) =>
        Object.assign({ topic: 't1', type: 'link', container: 'main', from, to, label, by: 'you' }, more);
    S.items = { a: item('framework', 'Plan'), b: item('term', 'Test'), c: item('document', 'Budget') };
    S.relations = { r1: { topic: 't1', from: 'b', to: 'c', label: 'references', status: 'my link', by: 'you' } };
    S.boardels = {
      n1: { topic: 't1', type: 'note', text: 'An idea', x: 60, y: 60, by: 'you' },
      k1: link('a', 'b', 'depends on', { arrow: 'to', flow: true, note: 'From the workshop' }),
      k2: link('a', 'c', ''),
      k3: link('n1', 'a', 'explains'),
      k4: link('c', 'b', 'references'),
      k7: link('c', 'b', 'sits near'),
      k5: link('a', 'c', 'comes before'),
      k6: link('c', 'a', 'sits beside'),
    };
    S.layout = {
      t1_a: { topic: 't1', item: 'a', x: 60, y: 300 },
      t1_b: { topic: 't1', item: 'b', x: 500, y: 300 },
      t1_c: { topic: 't1', item: 'c', x: 900, y: 650 },
    };
    S.comments = { m1: { topic: 't1', target: 'k1', text: 'Is this right?', by: 'you' } };
    ['items', 'relations', 'boardels', 'layout', 'comments'].forEach(__emit);
  });
  await p.evaluate(() => (location.hash = '#map'));
  await p.waitForSelector('svg.board g.bedge[data-id="l:k1"]');
  await settle(p);

  // which lines can become a relation, and why the others can't
  for (const id of ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7'])
    console.log(
      id,
      (await p.evaluate(
        (x) => __mkrel.whyNot(__store.boardels[x] && Object.assign({ id: x }, __store.boardels[x])),
        id,
      )) || 'can',
    );

  // the context menu offers it only on a line that can become one
  const menu = () => p.$$eval('#ctxmenu .ctxi', (l) => l.map((e) => e.textContent).join(', '));
  for (const id of ['k1', 'k2']) {
    await p.dispatchEvent(`g.bedge[data-id="l:${id}"]`, 'contextmenu', { clientX: 300, clientY: 200 });
    console.log('menu', id, (await menu()).includes('Make a relation'));
    await p.keyboard.press('Escape');
  }

  // the line's own bar has it too, before Delete
  const mid = await p.$eval('#view .bedge[data-id="l:k1"] path', (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await p.mouse.click(mid.x, mid.y);
  // a click waits a moment, in case it is the first of two
  await p.waitForFunction(() => !!document.querySelector('#tkElMenu'));
  console.log('bar', await p.$$eval('#tkElMenu button', (l) => l.map((e) => e.getAttribute('aria-label')).join(', ')));
  await p.click('#tkElMenu [aria-label="Make a relation"]');
  await p.waitForFunction(() => !__store.boardels.k1);
  await settle(p);
  const made = await p.evaluate(() => {
    const r = Object.entries(__store.relations).find(([id]) => id !== 'r1');
    return r && Object.assign({ id: r[0] }, r[1]);
  });
  console.log(
    'relation',
    [made.from, made.label, made.to, made.arrow, made.flow, made.status, made.by, made.note].join(' | '),
  );
  console.log('comment', (await p.evaluate(() => __store.comments.m1.target)) === made.id ? 'moved' : 'lost');
  console.log('line gone', await p.evaluate(() => !__store.boardels.k1));
  console.log(
    'drawn as the relation, once',
    await p.evaluate(
      (id) =>
        [`r:${id}`, 'l:k1'].map((k) => document.querySelectorAll(`#view .bedge[data-id="${k}"]`).length).join(' | '),
      made.id,
    ),
  );
  console.log('toast', await p.$eval('#toast', (e) => e.textContent.replace('Undo', '').trim()));
  console.log(
    'official',
    await p.evaluate(() => Object.values(__store.relations).some((r) => r.status === 'official')),
  );

  // one Undo puts the line back with its comment, and takes the relation away
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => !!__store.boardels.k1);
  await settle(p);
  console.log(
    'undone',
    await p.evaluate(
      (id) => [!!__store.boardels.k1, !__store.relations[id], __store.comments.m1.target].join(' | '),
      made.id,
    ),
  );

  // a verb outside the model still makes the relation, with a warning
  await p.evaluate(() => __mkrel.run('k6'));
  await settle(p);
  console.log('warns', await p.$eval('#toast', (e) => /not in the model/.test(e.textContent)));
  console.log(errs.length ? 'errors: ' + errs.join(' | ') : 'no page errors');
  await b.close();
})();
