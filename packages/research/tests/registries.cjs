// Registries: a module adds a view or a Claude tool in one call. The side bar, labels, page view switch and
// Claude's tool list read from there. A layout tool cannot change content.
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
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  // 1. the side bar lists come from the registry, in rank order
  console.log('side', await p.evaluate(() => __reg.viewsIn('side').join(' ')));
  console.log('tree', await p.evaluate(() => __reg.viewsIn('tree').join(' ')));
  console.log('app', await p.evaluate(() => __reg.viewsIn('app').join(' ')));
  // 2. one call adds a view: it gets a route, a label and a side bar link
  await p.evaluate(() =>
    __reg.regView('demo', {
      label: 'Demo view',
      render: () => {
        const d = document.createElement('div');
        d.textContent = 'Demo view drawn';
        return d;
      },
    }),
  );
  console.log('added', await p.evaluate(() => [__reg.sideViews().slice(-1)[0], __reg.viewLabel('demo')].join(' | ')));
  await p.evaluate(() => __reg.go('demo'));
  await p.waitForFunction(() => document.querySelector('#view').innerText.includes('Demo view drawn'));
  console.log('drawn', await p.evaluate(() => document.querySelector('#view').innerText.trim()));
  // 3. page views say what they need; one the page lacks data for is still offered, and stays chosen
  const pv = await p.evaluate(() => {
    __reg.regView('pv-canvas', { label: 'Canvas', scope: 'page', rank: 1 });
    __reg.regView('pv-dated', {
      label: 'Dated',
      scope: 'page',
      rank: 2,
      needs: ['date'],
      fits: (pid) => (pid === 'p-dates' ? { ok: true } : { ok: false, missing: ['date'] }),
    });
    const r = [];
    r.push('fits ' + JSON.stringify(__reg.viewFits('pv-dated', 'p-plain')));
    r.push('offered ' + __reg.pageViews('p-plain').join(',') + ' / ' + __reg.pageViews('p-dates').join(','));
    __reg.setPageViewOf('p-dates', 'pv-dated');
    __reg.setPageViewOf('p-plain', 'pv-dated');
    r.push('chosen ' + __reg.pageViewOf('p-dates') + ' / ' + __reg.pageViewOf('p-plain'));
    return r.join('\n');
  });
  console.log(pv);
  // 4. tools: registered tools join the list, and an edit reaches the named tool
  const names = await p.evaluate(() => __reg.tools().map((t) => t.name));
  console.log(
    'tools base',
    ['get_board', 'add_item', 'add_plan'].every((n) => names.includes(n)),
  );
  console.log(
    'tool edit',
    await p.evaluate(() =>
      Object.keys(__reg.tools().find((t) => t.name === 'add_plan').inputSchema.properties).includes('page'),
    ),
  );
  await p.evaluate(() => {
    __gw.gw.layer('layout', 'presentation');
    __reg.regTool(
      {
        name: 'arrange_demo',
        description: 'Move one box.',
        inputSchema: { type: 'object', properties: { c: { type: 'string' } } },
        execute: (a) =>
          __gw.gw.put(a.c, 'r1', { topic: 't1', kind: 'term', name: 'Moved', x: 1, y: 2 }, { by: 'claude' }),
      },
      { layer: 'presentation' },
    );
  });
  const run = (c) =>
    p.evaluate((c) => {
      const t = __reg.tools().find((x) => x.name === 'arrange_demo');
      return t.execute({ c }).then(
        () => 'saved',
        (e) => 'refused: ' + e.message,
      );
    }, c);
  console.log('layer', await p.evaluate(() => __reg.toolLayer('arrange_demo')));
  console.log(
    'sent fields',
    await p.evaluate(() => Object.keys(__reg.tools().find((x) => x.name === 'arrange_demo')).join(' ')),
  );
  console.log('layout write', await run('layout'));
  console.log('content write', await run('items'));
  console.log('content kept out', await p.evaluate(() => !(__store.items && __store.items.r1)));
  await settle(p);
  console.log(
    'after run',
    await p.evaluate(() => __gw.gw.put('items', 'r2', { topic: 't1', kind: 'term', name: 'Fine' }).then(() => 'saved')),
  );
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
