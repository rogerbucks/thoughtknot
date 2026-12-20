// Stream M: scoped search, exact and AI, never past what the person may see.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#search');
  await p.evaluate(() => {
    const S = __store;
    S.topics.t2 = { name: 'Other workspace', createdAt: 2, w5: {} };
    S.items.i2 = {
      topic: 't1',
      kind: 'document',
      ref: 'D1',
      name: 'Cloud logging policy',
      status: 'official',
      definition: 'How logs are kept',
    };
    S.items.i3 = { topic: 't2', kind: 'document', ref: 'D1', name: 'Logging baseline', status: 'not checked' };
    S.containers = {
      ca: { topic: 't1', name: 'Alpha board', kind: 'board' },
      cb: { topic: 't1', name: 'Beta board', kind: 'board' },
      cc: { topic: 't1', name: 'Gamma board', kind: 'board' },
      cd: { topic: 't1', name: 'Delta board', kind: 'board' },
    };
    S.pages = {
      pa: { topic: 't1', name: 'Alpha', parent: '', at: 1, containers: ['ca'] },
      pb: { topic: 't1', name: 'Beta', parent: 'pa', at: 2, containers: ['cb'] },
      pc: { topic: 't1', name: 'Gamma', parent: '', at: 3, containers: ['cc'] },
      pd: { topic: 't1', name: 'Delta', parent: '', at: 4, containers: ['cd'] },
    };
    S.boardels = {
      n1: {
        topic: 't1',
        type: 'note',
        container: 'ca',
        text: 'Logging note on alpha, see gamma',
        url: 'https://claude.ai/x#pages-tt1-ppc',
        x: 10,
        y: 10,
      },
      n2: { topic: 't1', type: 'note', container: 'cb', text: 'Retention of logging data on beta', x: 10, y: 10 },
      n3: { topic: 't1', type: 'note', container: 'cc', text: 'Gamma logging detail', x: 10, y: 10 },
      n4: { topic: 't1', type: 'note', container: 'cd', text: 'Delta logging never linked', x: 10, y: 10 },
    };
    S.comments = { c1: { topic: 't1', target: 'n2', text: 'Check the logging period', by: 'you', uid: 'u1' } };
    // someone shared only part of their workspace: its name stub and a record must stay out of search
    S.shared_topics = { t3: { name: 'Their workspace', stub: true, sharedBy: 'u2' } };
    S.shared_items = {
      i9: { topic: 't3', kind: 'document', ref: 'D1', name: 'Secret logging plan', status: 'not checked' },
    };
    ['topics', 'items', 'containers', 'pages', 'boardels', 'comments', 'shared_topics', 'shared_items'].forEach(__emit);
  });
  await p.waitForTimeout(700);
  console.log('tab', await p.$$eval('#tabs a', (x) => x.some((a) => a.textContent === 'Search')));
  const head = () => p.textContent('#sqhead');
  const hits = () => p.$$eval('.sqres li', (x) => x.map((li) => li.textContent.replace(/\s+/g, ' ').trim()));
  const setSel = async (label, v) => {
    await p.selectOption('select[aria-label="' + label + '"]', v);
    await p.waitForTimeout(150);
  };
  await setSel('Search mode', 'exact');
  await setSel('Where to search', 'ws');
  await p.fill('#srchq', 'logging');
  await p.waitForTimeout(200);
  console.log('workspace', await head());
  console.log(JSON.stringify(await hits()));
  console.log('marks', await p.$$eval('.sqres mark', (x) => x.length > 0));
  await p.fill('#srchq', '"retention of logging"');
  await p.waitForTimeout(200);
  console.log('phrase', await head());
  await p.fill('#srchq', 'logging');
  await setSel('Where to search', 'app');
  console.log('app', await head());
  console.log(JSON.stringify(await hits()));
  await setSel('Where to search', 'page');
  await setSel('Page', 'pa');
  console.log('page', await head());
  console.log(JSON.stringify(await hits()));
  await setSel('Where to search', 'tree');
  console.log('tree', await head());
  console.log(JSON.stringify(await hits()));
  await p.check('#sqlinked');
  await p.waitForTimeout(200);
  console.log('linked', await head());
  console.log(JSON.stringify(await hits()));
  // AI mode: only records in scope go to Claude; made-up refs are dropped
  await setSel('Search mode', 'ai');
  await p.fill('#srchq', 'what covers logging?');
  await p.press('#srchq', 'Enter');
  await p.waitForTimeout(500);
  console.log('ai', await head());
  console.log(JSON.stringify(await hits()));
  const pr = await p.evaluate(() => window.__searchPrompt);
  console.log(
    'prompt has delta',
    /Delta logging/.test(pr),
    'other ws',
    /Logging baseline/.test(pr),
    'stub',
    /Secret logging/.test(pr),
  );
  await setSel('Where to search', 'app');
  await p.press('#srchq', 'Enter');
  await p.waitForTimeout(500);
  const pr2 = await p.evaluate(() => window.__searchPrompt);
  console.log('app prompt other ws', /Logging baseline/.test(pr2), 'stub', /Secret logging/.test(pr2));
  // opening a result in another workspace switches to it
  await setSel('Search mode', 'exact');
  await p.fill('#srchq', 'baseline');
  await p.waitForTimeout(200);
  await p.click('.sqres a');
  await p.waitForTimeout(400);
  console.log('opened', await p.evaluate(() => location.hash.split('-').slice(0, 2).join('-')));
  // a page's Search this page button scopes to that page and its subpages
  await p.goto('file://' + OUT + '/index.html#pages-tt1-ppa');
  await p.waitForTimeout(600);
  await p.click('button:text-is("Search this page")');
  await p.waitForTimeout(300);
  console.log(
    'from page',
    await p.$eval('select[aria-label="Where to search"]', (s) => s.value),
    await p.$eval('select[aria-label="Page"]', (s) => s.value),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
