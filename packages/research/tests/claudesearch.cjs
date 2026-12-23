// spec/04 Claude searches the workspace with a tool: every word first, then some of the words, narrowed by type. It
// changes nothing, and it never returns another workspace's records.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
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
    if (m.type() === 'error' && !/ERR_|Failed to load/.test(m.text())) errs.push(m.text());
  });
  const URL = 'file://' + OUT + '/index.html';
  await p.goto(URL + '#overview');
  await loaded(p);
  const tool = (name, args) =>
    p.evaluate(
      ([n, a]) =>
        Promise.resolve()
          .then(() =>
            __reg
              .tools()
              .find((t) => t.name === n)
              .execute(a || {}),
          )
          .catch((e) => 'REFUSED ' + e.message),
      [name, args],
    );
  await p.evaluate(() => {
    const S = __store;
    S.topics.t2 = { name: 'Other workspace', createdAt: 1 };
    Object.assign(S.items, {
      a1: {
        topic: 't1',
        kind: 'document',
        ref: 'D7',
        name: 'Cloud logging guide',
        definition: 'How to keep logs.',
        owner: 'Acme',
        version: '3',
        status: 'official',
      },
      a2: {
        topic: 't1',
        kind: 'term',
        ref: 'T7',
        name: 'Log store',
        note: 'A place for cloud records.',
        status: 'not checked',
      },
      a3: { topic: 't2', kind: 'document', ref: 'D1', name: 'Cloud logging elsewhere', status: 'not checked' },
    });
    S.boardels = Object.assign(S.boardels || {}, {
      n1: { topic: 't1', type: 'note', text: 'Ask about cloud logging costs', x: 0, y: 0, by: 'you' },
    });
    ['topics', 'items', 'boardels'].forEach(__emit);
  });
  await settle(p);
  const before = await p.evaluate(() => JSON.stringify(__store));
  const find = async (label, a) => console.log(label, await tool('search_workspace', a));
  await find('every word', { query: 'cloud logging' });
  await find('some words', { query: 'cloud zebra store' });
  await find('one type', { query: 'cloud', types: ['term'] });
  await find('notes only', { query: 'cloud', types: ['note'] });
  await find('limit', { query: 'cloud', limit: 1 });
  await find('nothing', { query: 'zebra' });
  await find('no words', { query: '  ' });
  console.log('changed nothing', before === (await p.evaluate(() => JSON.stringify(__store))));
  console.log('the chat is told', await p.evaluate(() => __reg.tools().some((t) => t.name === 'search_workspace')));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
