// Live listeners (spec/12): the store allows 64 per page and refuses the 65th. Every collection still loads in full.
// A collection read once instead of live is named on the page. A save to a collection not yet read is refused.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
const SEED =
  '__store.shared_topics={s1:{name:"Shared one",createdAt:1}};' +
  '__store.highlights={h1:{topic:"t1",text:"kept",createdAt:1}};';
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>' + SEED + '</script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const open = async (init) => {
    const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
    p.on('pageerror', (e) => errs.push(e.message));
    if (init) await p.addInitScript(init);
    await p.goto('file://' + OUT + '/index.html');
    await p.waitForFunction(() => !!window.__subs);
    return p;
  };
  const banner = (p) => p.evaluate(() => document.querySelector('#banner').textContent.trim());
  const state = (p) =>
    p.evaluate(() => ({
      ready: __subs.ready(),
      slow: __subs.slow(),
      unloaded: __subs.unloaded().join(',') || 'none',
      highlight: __subs.has('highlights', 'h1'),
      underCap: __live <= 64,
    }));

  // the owner, with a shared workspace: more collections than live listeners allowed
  let p = await open();
  await p.waitForFunction(() => __subs.ready());
  await settle(p);
  console.log('owner', JSON.stringify(await state(p)));
  console.log('owner not live:', (await p.evaluate(() => __subs.still().join(', '))) || 'none');
  console.log('owner banner:', (await banner(p)) || '(none)');
  await p.close();

  // a lower cap: the collections past it are read once, so the data is complete, and the page says which
  p = await open(() => {
    window.__subCap = 20;
  });
  await p.waitForFunction(() => __subs.ready());
  await settle(p);
  console.log('cap 20', JSON.stringify(await state(p)));
  console.log('cap 20 says not live:', /Not updating live: .*highlights/.test(await banner(p)));
  await p.close();

  // a collection that never answers: the page says so, and a save to it is refused, so nothing is overwritten
  p = await open(() => {
    window.__holdRead = ['highlights'];
  });
  await p.waitForFunction(
    () => /store has not answered yet for your highlights/.test(document.querySelector('#banner').textContent),
    null,
    {
      timeout: 20000,
    },
  );
  console.log('held', JSON.stringify(await state(p)));
  const said = await p.evaluate(() =>
    __gw.gw.put('highlights', 'h1', { topic: 't1', text: 'stale' }).then(
      () => 'saved',
      (e) => e.message,
    ),
  );
  console.log('save while unread:', said);
  console.log('stored copy kept:', await p.evaluate(() => __store.highlights.h1.text));
  await p.close();

  // a collection the store refuses: never counted as loaded, named on the page, and saves to it are refused
  p = await open(() => {
    window.__failRead = ['highlights'];
  });
  await p.waitForFunction(() => /Could not read your highlights/.test(document.querySelector('#banner').textContent));
  await settle(p);
  console.log('refused', JSON.stringify(await state(p)));
  console.log(
    'save while refused:',
    await p.evaluate(() =>
      __gw.gw.put('highlights', 'h1', { topic: 't1', text: 'stale' }).then(
        () => 'saved',
        (e) => e.message,
      ),
    ),
  );
  await p.close();

  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
