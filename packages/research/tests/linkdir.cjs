// Which way a link points (spec/02): none, one way or both, set by a person.
// It is kept on relationships and canvas links, and told to Claude in words.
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
  const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      item = (kind, name) => ({ topic: 't1', kind, name, status: 'not checked' }),
      rel = (from, label, to, status) => ({ topic: 't1', from, label, to, status, by: 'you', why: 'Because' });
    S.items = { a: item('framework', 'Plan'), b: item('term', 'Test'), c: item('document', 'Budget') };
    S.relations = {
      r1: rel('a', 'depends on', 'b', 'my link'),
      r2: rel('b', 'sits near', 'c', 'my link'),
      r3: rel('a', 'references', 'c', 'official'),
    };
    S.boardels = {
      n1: { topic: 't1', type: 'note', text: 'First idea', x: 60, y: 60, by: 'you' },
      n2: { topic: 't1', type: 'note', text: 'Second idea', x: 600, y: 60, by: 'you' },
    };
    S.layout = {
      t1_a: { topic: 't1', item: 'a', x: 60, y: 300 },
      t1_b: { topic: 't1', item: 'b', x: 400, y: 300 },
      t1_c: { topic: 't1', item: 'c', x: 700, y: 300 },
    };
    ['items', 'relations', 'boardels', 'layout'].forEach(__emit);
  });
  await settle(p);
  const rec = (c, id) =>
    p.evaluate(
      ([c, id]) => {
        const r = id ? __store[c][id] : Object.values(__store[c]).pop();
        return [r.from, r.label, r.to, r.arrow === undefined ? '(unset)' : r.arrow || '(empty)', r.status]
          .filter(Boolean)
          .join(' | ');
      },
      [c, id],
    );
  const save = async (v, more) => {
    await p.locator('dialog[open] #f_arrow').selectOption(v);
    if (more) await more();
    await p.click('dialog[open] button[type=submit]');
    await p.waitForFunction(() => !document.querySelector('dialog').open);
    await settle(p);
  };
  const reads = () => p.evaluate(() => __link.board().relationships.map((r) => r.reads));
  await p.evaluate(() => __link.form('r1'));
  console.log(
    'choices',
    JSON.stringify(await p.$$eval('dialog[open] #f_arrow option', (x) => x.map((o) => o.textContent))),
  );
  await save('');
  console.log('not chosen', await rec('relations', 'r1'));
  console.log((await reads()).join('\n'));

  for (const [id, way] of [
    ['r1', 'from'],
    ['r2', 'none'],
    ['r3', 'both'],
  ]) {
    await p.evaluate((x) => __link.form(x), id);
    await save(way);
    console.log(way, '->', await rec('relations', id));
  }
  console.log((await reads()).join('\n'));
  console.log('heads', JSON.stringify(await p.evaluate(() => Object.values(__store.relations).map(__link.heads))));
  console.log('map heads', JSON.stringify(await p.evaluate(() => __link.map())));
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => __store.relations.r3.status === 'official');
  console.log('undone', await rec('relations', 'r3'));

  // canvas links
  await p.evaluate(() => __link.connect('n1', 'n2'));
  await save('from');
  const id = await p.evaluate(() => Object.keys(__store.boardels).pop());
  console.log('canvas link', await rec('boardels', id));
  await p.evaluate((x) => __link.edge(x), id);
  await save('both');
  console.log('changed', await rec('boardels', id));
  console.log('Ask bar', await p.evaluate(() => __link.ask().links[0].reads));
  console.log('Ask bar relationships', await p.evaluate(() => __link.ask().relationships.length));
  await p.evaluate((x) => __link.edge(x), id);
  await save('none', () => p.check('dialog[open] input[type=checkbox]'));
  console.log(
    'split',
    await p.evaluate(() =>
      JSON.stringify(
        Object.values(__store.boardels)
          .filter((e) => e.type === 'link')
          .map((e) => e.arrow),
      ),
    ),
  );
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction((x) => !!__store.boardels[x], id);
  console.log('split undone', await rec('boardels', id));

  // the AI may not set it, and only the three values are kept
  const tryIt = (f, o) =>
    p.evaluate(
      ([f, o]) =>
        __link[f]('r2', o).then(
          () => 'saved',
          (e) => e.message,
        ),
      [f, o],
    );
  console.log('AI', await tryIt('ai', { arrow: 'to' }));
  console.log('AI, same direction', await tryIt('ai', { arrow: 'none', why: 'New reason' }));
  console.log('odd value', await tryIt('set', { arrow: 'left' }));
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
