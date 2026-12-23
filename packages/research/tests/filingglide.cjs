// A filed note glides to its new home (spec/35). It leaves from where it was and goes to the page's row, or to the
// message when no row shows. Reduced motion shows no glide. The filing itself is the same either way.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  const page = fs.readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8');
  fs.writeFileSync(OUT + '/index.html', page.replace('<script>', '<script src="mock.js"></script><script>'));
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  // writes down each travelling note and where it is heading, so a slow machine misses none
  await p.addInitScript(() => {
    window.__ghosts = [];
    const run = Element.prototype.animate;
    Element.prototype.animate = function (frames) {
      if (this.classList.contains('scrGhost')) {
        const r = this.getBoundingClientRect(),
          [x, y] = frames[1].transform.match(/-?[\d.]+(?=px)/g).map(Number),
          left = r.left + r.width / 2 + x,
          top = r.top + r.height / 2 + y,
          row = [...document.querySelectorAll('[data-drop-page],#toast')].find((e) => {
            const t = e.getBoundingClientRect();
            return t.width && left > t.left && left < t.right && top > t.top && top < t.bottom;
          });
        window.__ghosts.push(this.textContent + ' to ' + (row ? row.id || row.dataset.dropPage : 'nowhere'));
      }
      return run.apply(this, arguments);
    };
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      note = (text, x, y) => ({ topic: 's1', container: 'main', type: 'note', text, x, y, h: 60, createdAt: 4 });
    S.topics.s1 = {
      name: 'Inbox',
      scratch: true,
      uid: 'u1',
      page: 'sp1',
      archive: 'sc1',
      archivePage: 'sp2',
      createdAt: 3,
    };
    S.pages = {
      p1: { topic: 't1', name: 'Audits', parent: '', at: 1, containers: [] },
      sp1: { topic: 's1', name: 'Inbox', parent: '', at: 1, containers: ['main'] },
      sp2: { topic: 's1', name: '.Archive', parent: 'sp1', at: 2, containers: ['sc1'] },
    };
    S.containers = { sc1: { topic: 's1', name: 'Archive', kind: 'board', filter: {} } };
    S.boardels = {
      n1: note('One', 40, 40),
      n2: note('Two', 280, 40),
      n3: note('Three', 40, 180),
      n4: note('Four', 280, 180),
    };
    ['topics', 'pages', 'containers', 'boardels'].forEach(__emit);
  });
  await p.click('#tkRail [data-job="capture"]');
  await p.click('#inboxNotes button:text-is("Open the notes")');
  await p.waitForSelector('#view svg.board .drag[data-id="n4"]');
  await p.click('#tkRail [data-browse]');
  await p.waitForSelector('[data-drop-page="sp2"]');
  await settle(p);
  const file = async (ids, key) => {
    await p.evaluate(([ids, key]) => ((window.__ghosts = []), __filing.file(ids, key)), [ids, key]);
    await p.waitForFunction((id) => !document.querySelector('svg.board .drag[data-id="' + id + '"]'), ids[0]);
    await p.waitForFunction(() => !document.querySelector('.scrGhost'));
    await settle(p);
    return p.evaluate(
      () => (window.__ghosts.join(', ') || 'no glide') + ' | ' + document.querySelector('#toast span').textContent,
    );
  };
  // 1. the archive's row shows in the list beside the canvas, so the note goes there
  console.log('archive beside', await file(['n1'], 'p:sp2'));
  // 2. a page of another workspace has no row here, so both notes go to the message
  console.log('page elsewhere', await file(['n2', 'n3'], 'p:p1'));
  // 3. reduced motion: filed, with no glide
  await p.emulateMedia({ reducedMotion: 'reduce' });
  console.log('reduced', await file(['n4'], 'p:p1'));
  console.log(
    'all filed',
    await p.evaluate(() => Object.values(__store.boardels).filter((e) => e.topic === 't1').length),
  );
  console.log(errs.length ? 'ERR ' + errs.join(' | ') : 'no page errors.');
  await b.close();
})();
