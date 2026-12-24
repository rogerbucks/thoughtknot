// The web views over the native store bridge (spec/64). The page runs through native/store-bridge.js, with no Claude
// runtime. It starts, reads and saves. It sees a change made on the native side. It is told when that side refuses.
// Spec section 81: test_research_app_native_bridge proves research_app_native_bridge.
// Its Confirm steps: test_research_app_native_confirm proves research_app_native_confirm.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
const fs = require('fs');
const path = require('path');
(async () => {
  for (const f of ['tests/native-host.js', 'native/store-bridge.js'])
    fs.copyFileSync(path.join(__dirname, '..', f), path.join(OUT, path.basename(f)));
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="native-host.js"></script><script src="store-bridge.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await settle(p);
  const head = () =>
    p.evaluate(
      () => document.querySelector('h1,h2').innerText + ' | ' + /Checked[^.]*\./.exec(document.body.innerText)[0],
    );
  const since = () => p.evaluate(() => __tkLog.slice(window.__n).map((m) => m.op + ' ' + m.path.replace(__tkHome, '')));
  const topic = () =>
    p.evaluate(() => {
      const t = __tkStore[__tkHome + 'topics'].t1;
      return JSON.stringify({ asOf: (t.asOf || '').replace(/\d{4}-\d\d-\d\d/, 'DATE'), rev: t.rev || 0 });
    });
  const mark = (refuse) =>
    p.evaluate((r) => {
      window.__tkRefuse = r ? [__tkHome + 'topics'] : [];
      window.__n = __tkLog.length;
    }, refuse);
  console.log('--- the page starts over the bridge and shows the workspace the native side holds');
  console.log(await head());
  console.log(
    await p.evaluate(() =>
      [...new Set(__tkLog.map((m) => (m.v === 1 ? '' : 'NO VERSION ') + m.op + (m.kind ? ' ' + m.kind : '')))]
        .sort()
        .join(', '),
    ),
  );
  console.log('--- a change made on the native side shows on the page');
  await p.evaluate(() =>
    __tkPut(__tkHome + 'items/i2', {
      topic: 't1',
      kind: 'term',
      ref: 'T2',
      name: 'From another device',
      status: 'not checked',
      rev: 1,
    }),
  );
  await p.waitForFunction(() => /of 2 items/.test(document.body.innerText));
  console.log(await head());
  console.log('--- a save the native side refuses changes nothing, and the page says so');
  await mark(true);
  await p.click('button:text-is("Set as of today")');
  await p.waitForFunction(() => /refused/.test(document.querySelector('#toast').innerText));
  console.log(await since());
  console.log('toast: ' + (await p.innerText('#toast')));
  console.log(await topic());
  console.log('--- the same save, allowed, reaches the native side with its change log and earlier version');
  await mark(false);
  await p.click('button:text-is("Set as of today")');
  await p.waitForFunction(() => !!__tkStore[__tkHome + 'topics'].t1.asOf && !!__tkStore[__tkHome + 'versions']);
  await settle(p);
  console.log(await since());
  console.log(await topic());
  console.log(
    await p.evaluate(() => /As of \d[^.]*\./.exec(document.body.innerText)[0].replace(/\d{4}-\d\d-\d\d/, 'DATE')),
  );
  console.log('--- an answer the page never asked for, or that is not a message, is dropped');
  await p.evaluate(() => {
    __tkNative.receive({ id: 999999, ok: true, doc: { id: 'x', data: { name: 'Planted' } } });
    __tkNative.receive({ watch: 999999, docs: [{ id: 'x', data: { name: 'Planted' } }] });
    __tkNative.receive('not a message');
    __tkNative.receive(null);
  });
  await settle(p);
  console.log(await head());
  console.log('--- a listener the page lets go of is let go on the native side');
  await mark(false);
  await p.evaluate(() => claude.use('db').then((db) => db.doc('app/probe').onSnapshot(() => {})()));
  console.log(await p.evaluate(() => __tkLog.slice(window.__n).map((m) => m.op + (m.kind ? ' ' + m.kind : ''))));
  console.log("--- the page's own Confirm waits for the native button: cancelled, nothing is saved");
  const item = () => p.evaluate(() => __tkStore[__tkHome + 'items'].i1.status + ', waiting ' + __tkAsks.length);
  // the page's own Confirm form, filled as a person fills it
  const confirmI1 = async () => {
    await p.goto('file://' + OUT + '/index.html#data');
    await settle(p);
    await p.click('tr:has-text("Sample note") button:text-is("Confirm")');
    await p.fill('#f_owner', 'Sample owner');
    await p.fill('#f_version', '1');
    await p.fill('#f_asOf', '2026-12-01');
    await p.fill('#f_url', 'https://example.org/source');
    await p.check('#f_ok');
    await p.click('#dlg button:text-is("Mark official")');
  };
  await confirmI1();
  await p.waitForFunction(() => __tkAsks.length === 1);
  console.log(await item());
  await p.evaluate(() => __tkPress(false));
  await p.waitForFunction(() => /\S/.test(document.querySelector('#toast').innerText));
  console.log('toast: ' + (await p.innerText('#toast')));
  console.log(await item());
  console.log('--- pressed, the item is official on the native side and on the page');
  await confirmI1();
  await p.waitForFunction(() => __tkAsks.length === 1);
  await p.evaluate(() => __tkPress(true));
  await p.waitForFunction(() => /Marked official/.test(document.querySelector('#toast').innerText));
  console.log(await item());
  console.log(
    await p.evaluate(() => {
      const i = __tkStore[__tkHome + 'items'].i1;
      return [i.owner, i.version, i.asOf, i.url, i.verifiedBy, i.rev].join(' | ');
    }),
  );
  console.log('errors', errs);
  await b.close();
})();
