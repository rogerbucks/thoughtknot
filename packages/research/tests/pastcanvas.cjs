// A canvas as it looked on a past date, drawn from the daily snapshots, and which snapshots are kept.
// Nothing is written, the live canvas stays as it is, and a list of snapshots that cannot be read is never lost.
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
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    __store.boardels = {
      a: { topic: 't1', type: 'note', container: 'main', text: 'Alpha', x: 60, y: 60, by: 'you', rev: 1 },
      b: { topic: 't1', type: 'note', container: 'main', text: 'Beta', x: 400, y: 60, by: 'you', rev: 1 },
      l: { topic: 't1', type: 'link', container: 'main', from: 'a', to: 'b', label: 'leads to', by: 'you', rev: 1 },
    };
    __emit('boardels');
  });
  await p.goto('file://' + OUT + '/index.html#map');
  await p.waitForSelector('svg.board .drag[data-id="b"]');
  await settle(p);
  // a snapshot dated a week ago, and then the canvas changes
  await p.evaluate(async () => {
    await __bk.snapshot();
    const B = __store.backup;
    const now = B.index.snaps[0];
    B.index.snaps = [{ ...now, id: 's20261201', at: '2026-12-01T09:00:00.000Z' }];
    for (let i = 0; i < now.parts; i++) {
      B['s20261201_' + i] = B[now.id + '_' + i];
      delete B[now.id + '_' + i];
    }
    const E = __store.boardels;
    Object.assign(E.a, { text: 'Alpha, rewritten', x: 700, y: 300, rev: 2 });
    delete E.b;
    delete E.l;
    E.c = { topic: 't1', type: 'note', container: 'main', text: 'Gamma', x: 60, y: 300, by: 'you', rev: 1 };
    __emit('boardels');
  });
  await p.waitForSelector('svg.board .drag[data-id="c"]');
  await settle(p);
  await p.evaluate(() => __bk.snapshot());
  await settle(p);
  const store = () => p.evaluate(() => JSON.stringify([__store.boardels, __store.items, __store.layout]));
  const board = () =>
    p.evaluate(() =>
      [...document.querySelectorAll('#main svg.board .drag, main svg.board .drag')]
        .map((g) => g.getAttribute('data-id') + g.getAttribute('transform'))
        .sort()
        .join(' '),
    );
  const had = await store();
  const drawn = await board();
  const pic = () =>
    p.evaluate(() => {
      const at = (id) => {
        const g = document.querySelector('.cvp-pic .drag[data-id="' + id + '"]');
        return g ? g.getAttribute('transform') : 'not there';
      };
      const words = (document.querySelector('.cvp-pic') || {}).textContent || '';
      return `a ${at('a')} | b ${at('b')} | c ${at('c')} | links ${
        document.querySelectorAll('.cvp-pic .bedge').length
      } | rewritten ${/rewritten/.test(words)}`;
    });
  await p.keyboard.press('Control+k');
  await p.keyboard.type('past date');
  await p.click('text=See this canvas on a past date');
  await p.waitForSelector('.cvp-pic svg.board');
  await settle(p);
  console.log('newest day:', await pic());
  await p.click('dialog button:text-is("← Earlier")');
  await p.waitForSelector('.cvp-pic .drag[data-id="b"]');
  await settle(p);
  console.log('a week ago:', await pic());
  console.log('says:', await p.textContent('#cvpDay'), '|', await p.textContent('#cvpSays'));
  console.log(
    'read only:',
    await p.evaluate(() => {
      const g = document.querySelector('.cvp-pic .drag[data-id="a"]');
      g.setAttribute('tabindex', '0');
      g.focus();
      const r = g.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return document.activeElement !== g && !g.contains(hit);
    }),
    '| earliest day reached',
    await p.isDisabled('dialog button:text-is("← Earlier")'),
  );
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('records as before', (await store()) === had, '| live canvas as before', (await board()) === drawn);

  // notes kept with the items (one store) are drawn from a snapshot too
  const one = await p.evaluate(async () => {
    await __onem.run('t1');
    await __bk.snapshot();
    const s = await __bk.load(__store.backup.index.snaps.slice(-1)[0]);
    return Object.keys(__cvp.draw(s.collections, 't1', { cid: 'main' }).boxes)
      .sort()
      .join();
  });
  console.log('one store, drawn:', one);

  // a canvas that was made later says so
  const later = await p.evaluate(async () => {
    const c = { cid: 'new' };
    const s = await __bk.load(__store.backup.index.snaps[0]);
    return __cvp.draw(s.collections, 't1', c);
  });
  console.log('a canvas made later:', later);

  // which copies are kept: 7 days, 4 weeks, 12 months, and the oldest go first when the space is full
  const kept = await p.evaluate(() => {
    const days = (n, bytes) => {
      const out = [];
      for (let i = n - 1; i >= 0; i--) {
        const at = new Date(Date.UTC(2026, 11, 20) - i * 86400000).toISOString();
        out.push({ id: 's' + at.slice(0, 10).replace(/-/g, ''), at, parts: 1, bytes });
      }
      return out;
    };
    /* one copy a day for 500 days, thinned after each, as in real use */
    const run = (bytes) => days(500, bytes).reduce((have, s) => __cvp.keep(have.concat([s])), []);
    const small = run(1000);
    const big = run(4 * 1024 * 1024);
    return { small: small.map((s) => s.at.slice(0, 10)).join(', '), big: big.length };
  });
  console.log('kept after 500 days:', kept.small);
  console.log('kept when each is 4 MB:', kept.big);

  // a list that cannot be read is not written over
  const lost = await p.evaluate(async () => {
    const was = JSON.stringify(__store.backup.index);
    const db = __bk.raw();
    const doc = db.doc;
    db.doc = (path) =>
      /backup\/index$/.test(path) ? { ...doc(path), get: () => Promise.reject(new Error('offline')) } : doc(path);
    const r = await __bk.snapshot().then(
      () => 'saved',
      () => 'refused',
    );
    db.doc = doc;
    return r + ', list as before ' + (JSON.stringify(__store.backup.index) === was);
  });
  console.log('list not readable:', lost);
  console.log('errors', errs.length ? errs : 'none');
  await b.close();
})();
