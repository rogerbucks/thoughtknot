// The side bars by keyboard: arrow keys, Home, End, folding and typing a name, in Pages and notes and in the Navigator.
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
  // ui: '2' is the interface, '1' the earlier one with the Navigator
  const start = async (ui) => {
    const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript((u) => {
      localStorage.setItem('rb.guide', '1');
      localStorage.setItem('rb.ui', u);
    }, ui);
    await p.goto('file://' + OUT + '/index.html#overview');
    await loaded(p);
    await p.evaluate(() => {
      const S = __store,
        page = (name, at, parent) => ({ topic: 't1', name, at, parent: parent || '', containers: [] });
      S.pages = {
        p1: page('Plan', 1),
        p2: page('Costs', 1, 'p1'),
        p3: page('Contracts', 2, 'p1'),
        p4: page('Notes from Friday', 2),
        p5: page('Backlog', 3),
      };
      S.pages.p1.containers = ['c0'];
      S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
      // more notes than the list draws at first
      S.boardels = {};
      for (let i = 0; i < 90; i++)
        S.boardels['n' + i] = {
          topic: 't1',
          type: 'note',
          container: 'c0',
          text: 'Note ' + String(i).padStart(2, '0'),
          x: 40 + 220 * (i % 9),
          y: 40 + 80 * Math.floor(i / 9),
        };
      ['containers', 'boardels', 'pages'].forEach(__emit);
    });
    await settle(p);
    return p;
  };
  let p = await start('2');
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="n1"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  const on = () =>
    p.evaluate(() => {
      const a = document.activeElement,
        t = a.querySelector && a.querySelector('.tk-brt');
      return (t || a).textContent.trim().replace(/\s+/g, ' ') || a.getAttribute('aria-label') || a.tagName;
    });
  const keys = async (...list) => {
    for (const k of list) {
      await p.keyboard.press(k);
      await settle(p);
    }
    return on();
  };
  const type = async (t) => {
    await p.keyboard.type(t);
    await settle(p);
    return on();
  };

  // ---------- Pages and notes ----------
  await p.keyboard.press('b');
  await p.waitForSelector('#tkSide');
  await p.focus('#tkSideQ');
  console.log('down from the search field:', await keys('ArrowDown'));
  console.log('down, down:', await keys('ArrowDown', 'ArrowDown'));
  console.log('left goes to the page it is in:', await keys('ArrowLeft'));
  console.log('left again folds it, and down is the next page:', await keys('ArrowLeft', 'ArrowDown'));
  console.log('right opens it, and right again goes in:', await keys('ArrowUp', 'ArrowRight', 'ArrowRight'));
  console.log('typing b finds a page, and the panel stays:', await type('b'), !!(await p.$('#tkSide')));
  await keys('Home');
  console.log('typing con:', await type('con'));
  await keys('Home');
  console.log('typing a name with a space, far down a long list:', await type('note 8'));
  const head = await keys('ArrowLeft');
  console.log('left goes to its heading', /^Notes/.test(head));
  console.log('End:', await keys('End'));
  console.log(
    'Home, then Up goes back to the search field:',
    await keys('Home'),
    '·',
    await keys('ArrowUp', 'ArrowUp'),
  );
  await keys('ArrowDown', 'ArrowDown', 'Enter');
  await p.waitForFunction(() => /-pp2/.test(location.hash));
  console.log('Enter opens the page:', await on());
  // a click in the list leaves the letter keys to the canvas
  await p.click('#tkSide [data-k="p:p1"]');
  await p.waitForFunction(() => /-pp1/.test(location.hash));
  await settle(p);
  await p.keyboard.press('b');
  await p.waitForSelector('#tkSide', { state: 'detached' });
  console.log('after a click, b still closes the panel', true);

  // ---------- the Navigator ----------
  p = await start('1');
  await p.waitForSelector('#sidebody .trow[data-key="p:p3"]');
  await p.focus('#sideq');
  console.log('Navigator, down from its filter:', await keys('ArrowDown'));
  console.log('typing pl:', await type('pl'));
  console.log('down:', await keys('ArrowDown'));
  console.log('left goes to the page it is in:', await keys('ArrowLeft'));
  await keys('ArrowLeft');
  console.log(
    'left again folds it',
    (await p.$('#sidebody .trow[data-key="p:p3"]')) === null,
    '· still on',
    await on(),
  );
  await keys('ArrowRight');
  console.log('right opens it', (await p.$('#sidebody .trow[data-key="p:p3"]')) !== null, '· still on', await on());
  console.log('errors', errs.length, errs.join(' | ').slice(0, 300));
  await b.close();
})();
