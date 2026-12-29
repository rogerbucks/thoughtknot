// The pieces of a note: talking into it, typing while it listens, and what search, Document and exports read.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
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
  const start = async (viewport, touch, noDict) => {
    const ctx = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript((none) => {
      localStorage.setItem('rb.guide', '1');
      window.__noDict = none;
      // the clock stands still once a test sets it, so every time shown is exact
      const real = Date.now;
      let at = 0;
      Date.now = () => at || real();
      window.__at = (sec) => (at = (window.__t0 = window.__t0 || real()) + sec * 1000);
    }, !!noDict);
    await p.goto('file://' + OUT + '/index.html#overview');
    if (touch) await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    else await loaded(p);
    await p.evaluate(() => {
      const S = __store;
      S.containers = { c0: { topic: 't1', name: 'Ideas canvas', kind: 'board', filter: {} } };
      S.boardels = {
        a: { topic: 't1', type: 'note', container: 'c0', text: 'Access review', x: 40, y: 80, by: 'you' },
      };
      S.layout = {};
      S.placements = {};
      S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
      ['containers', 'boardels', 'layout', 'placements', 'pages'].forEach(__emit);
    });
    await p.waitForFunction(
      () => {
        if (document.querySelector('#view svg.board .drag[data-id="a"]')) return true;
        location.hash = '#pages-tt1-pp1';
        return false;
      },
      null,
      { polling: 500 },
    );
    await settle(p);
    return { ctx, p };
  };
  const open = async (p, id = 'a') => {
    await p.evaluate((i) => openNotes([i]), id);
    await p.waitForSelector('#tkNotePieces');
    await settle(p);
  };
  const says = (p) => p.evaluate(() => (document.querySelector('#tkNoteSay span') || {}).textContent || '');
  const body = (p, id = 'a') =>
    p.evaluate(
      (i) =>
        ((__store.boardels[i] || {}).body || []).map((x) =>
          x.t === 'voice'
            ? 'voice ' + x.secs + 's ' + x.p.map((q) => q.t + ':' + q.x).join(' / ') + (x.ok ? ' ok' : '')
            : x.t + ' ' + x.text + (x.cue ? ' @' + x.cue.t : ''),
        ),
      id,
    );
  const shows = (p) =>
    p.$$eval('.tk-pz', (x) =>
      x.map((e) => [e.querySelector('.tk-pzname'), e.querySelector('.tk-pzwhen')].map((y) => y.textContent).join('|')),
    );
  const say = async (p, sec, words) => {
    await p.evaluate(
      ([s, w]) => {
        __at(s);
        __dictSay(w);
      },
      [sec, words],
    );
    await settle(p);
  };
  const undo = async (p) => {
    await p.click('#tkNoteUndo');
    await settle(p);
  };
  const close = async (p) => {
    await p.click('#dlg .dhead button:has-text("Close")');
    await p.waitForSelector('#dlg:not([open])', { state: 'attached' });
    await settle(p);
  };

  const { ctx, p } = await start({ width: 1280, height: 800 }, false);
  await open(p);
  console.log(
    'offers',
    JSON.stringify(await p.$$eval('.tk-pzbar button', (x) => x.map((e) => e.textContent).slice(0, 2))),
  );

  // ---------- talking ----------
  await p.evaluate(() => __at(0));
  await p.click('#tkPzTalk');
  console.log('listening', await p.innerText('#tkPzTalk'), '|', await p.innerText('#tkPzLive'));
  await say(p, 4, 'Nobody owns the exceptions.');
  console.log('saved as it goes', JSON.stringify(await body(p)));
  await p.evaluate(() => __at(9));
  await p.click('#tkPzType');
  await p.keyboard.type('Ask Finance');
  // words arrive while the person types: neither loses anything, and the cursor stays
  await say(p, 12, 'So the review is late.');
  console.log('cursor kept', await p.evaluate(() => !!document.activeElement.closest('.tk-pztext')));
  await p.keyboard.type(' first');
  await p.click('#tkNoteTitle');
  await settle(p);
  await p.evaluate(() => __at(20));
  await p.click('#tkPzTalk');
  await settle(p);
  console.log('kept', JSON.stringify(await body(p)));
  console.log('shows', JSON.stringify(await shows(p)), '|', await says(p), '|', await p.innerText('#tkPzTalk'));
  await undo(p);
  console.log('Undo takes out only the recording', JSON.stringify(await body(p)), JSON.stringify(await shows(p)));

  // ---------- a second go, edited ----------
  await p.click('#tkPzTalk');
  await say(p, 25, 'Leavers keep there rights.');
  await say(p, 30, 'Um.');
  await p.click('#tkPzTalk');
  await settle(p);
  const words = '.tk-volist li:nth-child(1) .tk-vowords';
  await p.click(words);
  await p.keyboard.press('ControlOrMeta+A');
  await p.keyboard.type('Leavers keep their rights.');
  await p.keyboard.press('Enter');
  await settle(p);
  console.log('a phrase put right', (await body(p))[1], '|', await says(p));
  await p.click('.tk-volist li:nth-child(2) .tk-vowords');
  await p.keyboard.press('ControlOrMeta+A');
  await p.keyboard.press('Delete');
  await p.click('#tkNoteTitle');
  await settle(p);
  console.log('an emptied phrase', (await body(p))[1], '|', await says(p));
  await undo(p);
  console.log('undone', (await body(p))[1]);
  await p.click('[data-t="voice"] .tk-pzinfo [data-k="ok"]');
  await settle(p);
  console.log('checked', (await body(p))[1], '|', await p.innerText('[data-t="voice"] .tk-pzinfo .pill'));
  await undo(p);
  console.log('undone', (await body(p))[1], '|', await p.innerText('[data-t="voice"] .tk-pzinfo .pill'));

  // ---------- order, and taking out ----------
  await p.click('.tk-pz:nth-child(2) [data-k="up"]');
  await settle(p);
  console.log('moved', JSON.stringify(await shows(p)), '|', await says(p));
  await p.click('.tk-pz:nth-child(1) [data-k="off"]');
  await settle(p);
  console.log('taken out', JSON.stringify(await shows(p)), '|', await says(p));
  await undo(p);
  console.log('undone', JSON.stringify(await shows(p)));

  // ---------- nothing said, nothing left ----------
  const n = (await body(p)).length;
  await p.click('#tkPzTalk');
  await p.click('#tkPzTalk');
  await settle(p);
  await p.click('#tkPzType');
  await p.click('#tkNoteTitle');
  await settle(p);
  console.log(
    'nothing said:',
    await says(p),
    '| pieces added',
    (await body(p)).length - n,
    (await shows(p)).length - n,
  );

  // ---------- closing the note while it listens keeps the words ----------
  await p.click('#tkPzTalk');
  await say(p, 40, 'Last words.');
  await close(p);
  console.log('closed', (await body(p)).pop());

  // ---------- where the words are read ----------
  const reads = await p.evaluate(() => __pieces.reads('a', 'p1'));
  for (const k of Object.keys(reads))
    console.log(
      k,
      'has the words',
      /keep their rights/.test(reads[k]),
      '| says not checked',
      /not checked/.test(reads[k]),
    );
  await p.evaluate(() => __pieces.copy('a'));
  await settle(p);
  const copy = await p.evaluate(() => Object.keys(__store.boardels).find((k) => __store.boardels[k].copyOf === 'a'));
  console.log('a copy has them all', JSON.stringify(await body(p, copy)) === JSON.stringify(await body(p)));
  console.log(
    'a bad recording is refused',
    await p.evaluate(() =>
      __gw.gw.patch('boardels', 'a', { body: [{ id: 'bx', t: 'voice', secs: 1, p: [{ x: 'no time' }] }] }).then(
        () => 'saved',
        (e) => e.message,
      ),
    ),
  );
  await ctx.close();

  // ---------- a phone, with no dictation ----------
  const q = (await start({ width: 390, height: 844 }, true, true)).p;
  await open(q);
  await q.click('#tkPzTalk');
  await settle(q);
  console.log(
    'no dictation:',
    await says(q),
    '| typing',
    await q.evaluate(() => !!document.activeElement.closest('.tk-pztext')),
  );
  await q.keyboard.type('From the keyboard');
  await q.click('#tkNoteTitle');
  await settle(q);
  console.log(JSON.stringify(await body(q)));
  console.log(
    'phone: fits',
    await q.evaluate(() => {
      const d = document.querySelector('#dlg .dbox');
      return d.scrollWidth <= d.clientWidth;
    }),
    'targets of 44 px',
    await q.$$eval('#tkNotePieces button:not(.rich-bar button)', (x) =>
      x.filter((e) => e.offsetWidth).every((e) => e.getBoundingClientRect().height >= 43.5),
    ),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
