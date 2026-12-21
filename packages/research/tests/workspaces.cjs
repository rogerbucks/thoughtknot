// Stream F: split part of a workspace into a new one, merge another workspace in, and Undo both.
const { chromium, out: OUT } = require('./pw.cjs');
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
  await p.goto('file://' + OUT + '/index.html#overview');
  await p.waitForTimeout(300);
  await p.evaluate(() => {
    const S = __store;
    S.topics.t2 = { name: 'Other topic', createdAt: 9, rules: [{ pri: 'High', text: 'Cite sources' }] };
    S.items.i2 = { topic: 't1', kind: 'framework', ref: 'F2', name: 'CSF Govern', status: 'my link' };
    S.items.i3 = { topic: 't1', kind: 'document', ref: 'D1', name: 'Policy', status: 'not checked' };
    S.items.x1 = { topic: 't2', kind: 'framework', ref: 'F1', name: 'nist csf', status: 'not checked' };
    S.items.x2 = { topic: 't2', kind: 'term', ref: 'T1', name: 'Asset', status: 'not checked' };
    S.containers = { k1: { topic: 't1', name: 'Space', kind: 'board', filter: {} } };
    S.pages = {
      p1: { topic: 't1', name: 'Page one', containers: ['k1'], at: 1 },
      p0: { topic: 't1', name: 'Stays', containers: ['k1'], at: 0 },
    };
    S.layout = {
      t1_k1_i1: { topic: 't1', item: 'i1', container: 'k1', x: 1, y: 1 },
      t1_i1: { topic: 't1', item: 'i1', x: 5, y: 5 },
      t1_i3: { topic: 't1', item: 'i3', x: 9, y: 9 },
    };
    S.relations = {
      r1: { topic: 't1', from: 'i1', to: 'i3', label: 'cites' },
      r2: { topic: 't1', from: 'i1', to: 'i2', label: 'contains' },
    };
    S.boardels = { n1: { topic: 't1', type: 'note', container: 'k1', text: 'Note in space', x: 1, y: 1 } };
    S.comments = { c1: { topic: 't1', target: 'i1', text: 'hi' } };
    ['topics', 'items', 'containers', 'pages', 'layout', 'relations', 'boardels', 'comments'].forEach(__emit);
  });
  await p.waitForTimeout(400);
  const snap = () =>
    p.evaluate(() => {
      const o = {};
      for (const c of [
        'topics',
        'items',
        'layout',
        'relations',
        'pages',
        'containers',
        'boardels',
        'comments',
        'plans',
      ])
        o[c] = Object.entries(__store[c] || {})
          .map(([k, v]) => k + ':' + (v.topic || '-'))
          .sort()
          .join(' ');
      return o;
    });
  const before = JSON.stringify(await snap());
  // every save raises rev, moves and their undo too, so a page holding an older copy can't overwrite them
  const revs = () =>
    p.evaluate(() => ['n1', 'i1'].map((id) => (__store.boardels[id] || __store.items[id] || {}).rev || 0).join(' '));
  // split: page one (with its container k1, note n1, item i1 placed there); r2 crosses to i2: drop it
  await p.click('#wsBtn');
  await p.click('dialog button:text-is("Split into a new workspace")');
  await p.waitForTimeout(200);
  await p.fill('#f_wsname', 'Split off');
  await p.check('#ws_pages_p1');
  await p.waitForTimeout(200);
  console.log('preview', (await p.textContent('dialog [role=status]')).replace(/\s+/g, ' '));
  await p.locator('dialog select').nth(1).selectOption('drop');
  await p.waitForTimeout(150);
  await p.click('dialog button:text-is("Split")');
  await p.waitForTimeout(800);
  const s1 = await snap();
  console.log('after split', JSON.stringify(s1).replace(/[a-z0-9]{10}/g, 'NEW'));
  console.log('rev after split', await revs());
  console.log(
    'selected now',
    await p.evaluate(() => document.querySelector('#topicSel').selectedOptions[0].textContent),
  );
  await p.click('dialog button:text-is("Undo split")');
  await p.waitForTimeout(800);
  console.log('undo split restores', JSON.stringify(await snap()) === before);
  console.log('rev after undo split', await revs());
  // merge t2 into t1
  await p.selectOption('#topicSel', 't1');
  await p.waitForTimeout(200);
  await p.click('#wsBtn');
  await p.click('dialog button:text-is("Merge another workspace into this one")');
  await p.waitForTimeout(200);
  console.log('merge preview', (await p.textContent('dialog [role=status]')).replace(/\s+/g, ' '));
  await p.click('dialog button:text-is("Merge")');
  await p.waitForTimeout(800);
  console.log(
    'after merge',
    JSON.stringify(await snap()).replace(/[a-z0-9]{10}/g, 'NEW'),
    'dupOf',
    await p.evaluate(() => __store.items.x1.dupOf),
    'rules',
    await p.evaluate(() => __store.topics.t1.rules.length),
  );
  await p.click('dialog button:text-is("Undo merge")');
  await p.waitForTimeout(800);
  console.log('undo merge restores', JSON.stringify(await snap()) === before);
  console.log('rev after merge and its undo', await p.evaluate(() => (__store.items.x1 || {}).rev || 0));
  console.log('errors', errs);
  await b.close();
})();
