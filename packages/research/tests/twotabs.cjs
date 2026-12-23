// spec/12 integrity rule 1: opening the app a second time never undoes a change that is still running in the first.
// Each page here has its own mock store, so the second one is given a copy of what the first has saved so far.
const { chromium, loaded, settle, out: OUT } = require('./pw.cjs');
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
  const open = async (ctx) => {
    const p = await ctx.newPage({ viewport: { width: 1280, height: 900 } });
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto('file://' + OUT + '/index.html#overview');
    await loaded(p);
    await p.waitForFunction(() => __subs.ready());
    await p.evaluate(() => {
      window.P = 'data/users/u1/rb/items/';
      window.say = () =>
        Object.keys(__store.items).filter((k) => /^m\d/.test(k)).length +
        ' records, ' +
        Object.keys(__store.journal || {}).length +
        ' journal parts';
      // starts a change of 25 records, two rounds of saving, with the first round held until openGate
      window.go = () => {
        let open;
        window.__gate = new Promise((ok) => (open = ok));
        window.__gateOnly = [P + 'm1'];
        window.openGate = () => {
          window.__gate = null;
          open();
        };
        window.end = '';
        const ops = [...Array(25)].map((_, i) => ({
          set: P + 'm' + i,
          data: { topic: 't1', kind: 'term', name: 'Made ' + i },
          undo: { del: P + 'm' + i },
        }));
        window.job = __ver.runOps(ops, 'Test change').then(
          () => (window.end = 'saved'),
          (e) => (window.end = 'refused: ' + e.message),
        );
      };
    });
    return p;
  };
  const say = async (p) => {
    await settle(p);
    return p.evaluate(() => say());
  };
  // starts the change and waits until its first records are saved; copy gives another page what is stored so far
  const start = async (p) => {
    await p.evaluate(() => go());
    await p.waitForFunction(() => __store.items.m9);
  };
  const copy = async (from, to) => {
    const at = await from.evaluate(() => JSON.stringify({ items: __store.items, journal: __store.journal }));
    await to.evaluate((s) => {
      Object.assign(__store, JSON.parse(s));
      ['items', 'journal'].forEach(__emit);
    }, at);
  };
  const recover = (p) => p.evaluate(() => __rb.recover());
  const finish = (p) =>
    p.evaluate(() => {
      openGate();
      return job;
    });
  const same = await b.newContext();
  const one = await open(same),
    two = await open(same),
    far = await open(await b.newContext());
  // 1. a second tab in the same browser, and then another device
  await start(one);
  await copy(one, two);
  console.log('second tab undid', await recover(two), '| there', await say(two));
  await copy(one, far);
  await far.evaluate(() => __rb.journal && (__rb.journal.quiet = 1e6));
  console.log('other device undid', await recover(far), '| there', await say(far));
  // the change is still writing the time, so a later look leaves it alone too
  await far.evaluate(() => Object.values(__store.journal || {}).forEach((x) => x.beat && x.beat++));
  console.log('still at work, undid', await recover(far), '| there', await say(far));
  console.log('first tab', await finish(one), '| there', await say(one));
  // 2. that journal then stays silent: the other device undoes the change
  await far.evaluate(() => __rb.journal && (__rb.journal.quiet = 0));
  console.log('silent since, undid', await recover(far), '| there', await say(far));
  // 3. the first tab closes in the middle of a change: the second tab sees that at once, with no reload
  const three = await open(same);
  await two.evaluate(() => {
    __store.journal = {};
    Object.keys(__store.items).forEach((k) => /^m\d/.test(k) && delete __store.items[k]);
  });
  await start(three);
  await copy(three, two);
  await recover(two);
  console.log('before it closes', await say(two));
  await three.close();
  await two.waitForFunction(() => !Object.keys(__store.journal).length, null, { timeout: 20000 }).catch(() => {});
  console.log('closed midway', await say(two));
  // 4. a page that slept so long that another took its change over stops, and does not report success
  const four = await open(same);
  await start(four);
  await four.evaluate(() => Object.values(__store.journal).forEach((x) => x.state && (x.claim = 'other')));
  console.log('taken over:', await finish(four), '| there', await say(four));
  // 5. a record edited after the change was cut off keeps the edit; the rest is put back
  await two.evaluate(() => {
    const old = (id) => ({ topic: 't1', kind: 'term', name: 'Old ' + id, rev: 1 });
    const step = (id) => ({ upd: P + id, data: { name: 'Half', rev: 2 }, undo: { set: P + id, data: old(id) } });
    __store.items.k1 = Object.assign(old('k1'), { name: 'Half', rev: 2 });
    __store.items.k2 = Object.assign(old('k2'), { name: 'Edited since', rev: 3 });
    __store.journal = {
      jold: { label: 'rename', parts: 1, state: 'running', at: 1 },
      jold_0: { job: 'jold', n: 0, ops: [step('k1'), step('k2'), step('k3')] },
    };
  });
  await recover(two);
  await settle(two);
  console.log(
    'edited since:',
    await two.evaluate(() => ['k1', 'k2', 'k3'].map((k) => (__store.items[k] || { name: 'gone' }).name).join(', ')),
  );
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
