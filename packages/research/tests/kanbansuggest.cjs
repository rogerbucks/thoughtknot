// spec/06 Suggest an order. Claude judges the cards, the app works out the order, and the person accepts it or not.
const { chromium, out: OUT, settle } = require('./pw.cjs');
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
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('file://' + OUT + '/index.html#pages');
  await p.waitForFunction(() => window.__store && window.__emit);
  await p.evaluate(() => {
    const S = __store,
      card = (action, o) => Object.assign({ topic: 't1', action, stage: 'Backlog', pri: 'Medium' }, o);
    S.items.v1 = {
      topic: 't1',
      kind: 'term',
      ref: 'T1',
      name: 'Vault word',
      status: 'not checked',
      obsidian: { at: 1 },
    };
    S.containers = {
      k2: { topic: 't1', name: 'Backlog', kind: 'kanban', filter: {}, order: ['pa', 'pb', 'pc', 'pd', 'pe', 'pf'] },
    };
    S.pages = { p1: { topic: 't1', name: 'Work', containers: ['k2'], at: 1 } };
    S.plans = {
      pa: card('Nice colours', { when: 'Backlog 1: asked for it' }),
      pb: card('Reports'),
      pc: card('Store', { after: ['pf'] }),
      pd: card('Lost data fix', { when: 'before the summer' }),
      pe: card('About the Vault word', { stage: 'Next', at: { k: 'el', id: 'v1' }, why: 'Vault word is unclear' }),
      pf: card('Choose a format'),
      pg: card('Shipped', { stage: 'Done' }),
    };
    window.__reply = JSON.stringify({
      cards: [
        { id: 'c1', quality: 1, outcome: 1, needs: [], why: 'Looks only.' },
        { id: 'c2', quality: 2, outcome: 3, needs: ['c3'], why: 'What people came for.' },
        { id: 'c3', quality: 2, outcome: 2, needs: ['c99'], why: 'Reports read from it.' },
        { id: 'c4', quality: 3, outcome: 3, needs: [], why: 'People lose work today.' },
        { id: 'c5', quality: 1, outcome: 1, needs: [], why: 'Settles what files look like.' },
      ],
    });
    window.__answers = [['best order', () => window.__reply]];
    ['items', 'containers', 'pages', 'plans'].forEach(__emit);
  });
  await p.waitForSelector('.kcard[data-id="pf"]');
  await settle(p);
  const col = () =>
    p.$$eval('.kcol[data-stage="Backlog"] .kcard > p:not(.kwhy)', (l) => l.map((x) => x.textContent).join(', '));
  const suggest = async () => {
    await p.click('.kbsAsk');
    await p.waitForSelector('section.kbs');
    await settle(p);
  };
  const shown = () =>
    p.$$eval('.kbsl li', (l) => l.map((x) => '  ' + [...x.children].map((y) => y.textContent).join(' | ')).join('\n'));
  // 1. the suggestion, and nothing has moved
  await suggest();
  console.log(await p.textContent('section.kbs h3'));
  console.log(await p.textContent('.kbs .ctx-why'));
  console.log(await shown());
  console.log('columns still', await col());
  const sent = await p.evaluate(() => JSON.stringify(__calls[__calls.length - 1].msgs));
  console.log('held words sent', /Vault word/.test(sent), '| done card sent', /Shipped/.test(sent));
  // 2. Accept, and Undo
  const state = () =>
    p.evaluate(() =>
      JSON.stringify([
        __store.containers.k2.order,
        Object.entries(__store.plans).map(([k, x]) => [k, x.stage, x.when || '', x.status || '']),
      ]),
    );
  const before = await state();
  await p.click('section.kbs button:text-is("Accept")');
  await p.waitForFunction(() => __store.containers.k2.order[0] === 'pd');
  await settle(p);
  console.log('accepted', await col());
  console.log(await state());
  await p.click('#toast button');
  await p.waitForFunction(() => __store.containers.k2.order[0] === 'pa');
  await settle(p);
  const after = await state();
  console.log('undo puts all back', after === before);
  // 3. Turn down with a reason: nothing changes, and Claude hears it next time
  await suggest();
  await p.click('section.kbs .ctx-say summary');
  await p.fill('section.kbs .ctx-say textarea', 'Reports can wait');
  await p.click('section.kbs button:text-is("Turn down")');
  await p.waitForFunction(() => Object.keys(__store.decisions || {}).length);
  await settle(p);
  console.log('turned down', (await state()) === after, '| open', await p.locator('section.kbs').count());
  await suggest();
  console.log(
    'heard next time',
    await p.evaluate(() => /Reports can wait/.test(JSON.stringify(__calls[__calls.length - 1].msgs))),
  );
  await p.click('section.kbs button:text-is("Turn down")');
  // 4. a loop of needs, and an answer that cannot be read
  await p.evaluate(() => {
    __store.plans.pf.after = ['pc'];
    __emit('plans');
    window.__reply = 'Sorry, no.';
  });
  await settle(p);
  await suggest();
  console.log(await p.textContent('.kbs .ctx-why, .kbs > p'));
  console.log(await shown());
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
