// spec/12 integrity rule 1: a many-record change that fails partway leaves nothing behind. That holds for steps still
// being saved when another step fails, and for a step that was saved while its answer was lost.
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
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.waitForFunction(() => __subs.ready());
  await p.evaluate(() => {
    window.P = 'data/users/u1/rb/items/';
    window.made = (id) => ({
      set: P + id,
      data: { topic: 't1', kind: 'term', name: 'Made ' + id },
      undo: { del: P + id },
    });
    window.left = () =>
      Object.keys(__store.items)
        .filter((k) => k !== 'i1')
        .sort()
        .join(' ') || 'nothing';
    window.journals = () => Object.keys(__store.journal || {}).length;
    // starts a change; its end is kept in window.end
    window.go = (ops) => {
      window.end = '';
      window.job = __ver.runOps(ops, 'Test change').then(
        () => (window.end = 'saved'),
        (e) => (window.end = 'refused: ' + e.message),
      );
    };
  });
  // 1. one of five fails at once, while the other four are still being saved
  await p.evaluate(() => {
    let open;
    window.__gate = new Promise((ok) => (open = ok));
    window.openGate = () => {
      window.__gate = null;
      open();
    };
    window.__gateOnly = ['a1', 'a2', 'a3', 'a4'].map((id) => P + id);
    window.__failWrites = [P + 'a5'];
    go(['a1', 'a2', 'a3', 'a4', 'a5'].map(made));
  });
  await settle(p);
  console.log('while four are still saving:', await p.evaluate(() => end || 'not ended yet'));
  await p.evaluate(() => {
    openGate();
    return job;
  });
  await settle(p);
  console.log('one step failed:', await p.evaluate(() => end + ' | left ' + left() + ' | journals ' + journals()));
  // 2. a step is saved but its answer is lost
  await p.evaluate(() => {
    window.__failWrites = [];
    window.__loseReply = [P + 'b2'];
    go(['b1', 'b2'].map(made));
    return job;
  });
  await settle(p);
  console.log('answer lost:', await p.evaluate(() => end + ' | left ' + left() + ' | journals ' + journals()));
  // 3. a step on a record someone else just deleted fails: undoing the change does not bring that record back
  await p.evaluate(() => {
    window.__loseReply = [];
    window.__failWrites = [P + 'gone'];
    go([
      made('c1'),
      { upd: P + 'gone', data: { name: 'New' }, undo: { set: P + 'gone', data: { topic: 't1', name: 'Old' } } },
    ]);
    return job;
  });
  await p.evaluate(() => (window.__failWrites = []));
  await settle(p);
  console.log('deleted elsewhere:', await p.evaluate(() => end + ' | left ' + left() + ' | journals ' + journals()));
  // 4. with nothing failing, the same change is saved
  await p.evaluate(() => {
    go(['d1', 'd2'].map(made));
    return job;
  });
  await settle(p);
  console.log('nothing failed:', await p.evaluate(() => end + ' | left ' + left() + ' | journals ' + journals()));
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
