// A tag filter in every view: lists show only what matches, a canvas dims the rest, and nothing is written.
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
  const start = async (viewport, touch) => {
    const p = await (await b.newContext({ viewport, hasTouch: touch, isMobile: touch })).newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
    await p.goto('file://' + OUT + '/index.html#overview');
    await p.waitForFunction(() => /^#overview-t/.test(location.hash) && !!document.querySelector('#tkTop'));
    await p.evaluate(() => {
      const S = __store,
        doc = (ref, name, tags, more) => ({ topic: 't1', kind: 'document', ref, name, tags, ...more });
      S.items = {
        i2: doc('D2', 'ISO 27001', ['standards/iso', 'security'], { start: '2027-01-10', due: '2027-02-10' }),
        i3: doc('D3', 'Draft cloud policy', ['draft'], { due: '2027-03-01' }),
        i4: doc('D4', 'NIST CSF', ['standards', 'security'], { due: '2027-04-01' }),
      };
      S.containers = {
        c0: { topic: 't1', name: 'Security board', kind: 'board', filter: {} },
        c1: { topic: 't1', name: 'Documents', kind: 'table', filter: { kind: 'document' } },
        c2: { topic: 't1', name: 'Work', kind: 'kanban', filter: {} },
      };
      const note = (text, x, y) => ({ topic: 't1', type: 'note', container: 'c0', text, x, y, by: 'you' });
      S.boardels = {
        n1: note('Check #security logs', 60, 120),
        n2: note('Plain note', 60, 300),
        n3: note('Ask about #draft rules', 400, 120),
      };
      S.pages = {
        p1: { topic: 't1', name: 'Security', containers: ['c0', 'c1'], at: 1 },
        p2: { topic: 't1', name: 'To do', containers: ['c2'], at: 2 },
      };
      S.plans = {
        a1: { topic: 't1', pri: 'High', action: 'Read the logs', tags: ['security'], status: 'Open' },
        a2: { topic: 't1', pri: 'Low', action: 'Tidy the page', status: 'Open' },
      };
      ['items', 'containers', 'boardels', 'pages', 'plans'].forEach(__emit);
    });
    return p;
  };
  const open = async (p, hash, sel) => {
    // a draw still waiting would put the old address back
    await settle(p);
    await p.evaluate((x) => (location.hash = x), hash);
    await p.waitForSelector(sel);
    await settle(p);
  };
  const press = async (p, tag) => {
    await p.click(`#tkTagPick [data-tag="${tag}"]`);
    await settle(p);
  };
  // innerText falls back to bare text (no spaces) while the bar is not laid out, mid-redraw: wait until it is drawn
  const bar = async (p) =>
    (
      await p.waitForFunction(() => {
        const e = document.querySelector('#tkTagBar');
        return !!e && e.checkVisibility() && e.innerText.replace(/\s+/g, ' ').trim();
      })
    ).jsonValue();
  const chips = (p) => p.$$eval('#tkTagPick .tk-tagchip', (x) => x.map((e) => e.getAttribute('aria-label')).join('; '));
  const has = (p) =>
    p.$eval('#view', (e) =>
      ['Check #security', 'Plain note', '#draft rules', 'ISO 27001', 'Draft cloud', 'NIST CSF']
        .filter((w) => e.textContent.includes(w))
        .join(', '),
    );
  const boxes = (p) =>
    p.$$eval('#view svg.board .drag[data-id^="n"]', (x) =>
      x.map((e) =>
        [e.dataset.id, e.getAttribute('transform'), e.classList.contains('dim') ? 'dim' : 'shown'].join(' '),
      ),
    );

  let p = await start({ width: 1440, height: 900 }, false);
  await open(p, '#pages-tt1-pp1', '#view svg.board .drag[data-id="n2"]');
  const before = await p.evaluate(() => JSON.stringify(__store));
  console.log('before', JSON.stringify(await boxes(p)));
  await p.keyboard.press('f');
  await p.waitForSelector('#tkTagPick:popover-open');
  console.log('tags', await chips(p));
  await press(p, 'security');
  console.log('focus kept', await p.evaluate(() => document.activeElement.dataset.tag));
  console.log('canvas', await bar(p), JSON.stringify(await boxes(p)));
  console.log('card', await p.$eval('#view .pcard', (e) => /ISO/.test(e.textContent) && !/Draft/.test(e.textContent)));
  await press(p, 'draft');
  console.log('all', await bar(p));
  await p.click('#tkTagAny');
  await settle(p);
  console.log('any', await bar(p));
  await press(p, 'draft');
  console.log('left out', await bar(p), '|', await chips(p));
  await press(p, 'draft');
  console.log('let go', await bar(p));
  console.log('said', await p.textContent('#motionSay'));
  await p.keyboard.press('Escape');
  for (const v of ['document', 'outline', 'slides', 'graph', 'timeline']) {
    await p.evaluate((x) => {
      __reg.setPageViewOf('p1', x);
      __reg.go('pages');
    }, v);
    await settle(p);
    console.log(v, '|', await bar(p), '|', await has(p));
  }
  await p.evaluate(() => __tv.set('#draft'));
  await p.waitForFunction(() => {
    const chips = [...document.querySelectorAll('.pl-chip')];
    return chips.length === 1 && /#draft/.test(chips[0].textContent);
  });
  console.log('no dates left', await p.$$eval('.tl-mark, .pl-chip', (x) => x.map((e) => e.textContent).join()));
  console.log('outside drawing', await p.evaluate(() => [__tv.outside('c0'), __tv.outside('c1')].join()));
  await p.click('#tkTagClear');
  await settle(p);
  console.log('show all', await p.$$eval('#tkTagBar', (x) => x.length), await has(p));
  const after = await p.evaluate(() => JSON.parse(JSON.stringify(__store))),
    was = JSON.parse(before);
  // the app's own timed backup is not a change to the work
  const wrote = Object.keys(after).filter((k) => k !== 'backup' && JSON.stringify(after[k]) !== JSON.stringify(was[k]));
  console.log('written', JSON.stringify(wrote));
  // another page has its own filter; a Kanban section keeps its columns
  await p.evaluate(() => __tv.set('#security'));
  await open(p, '#pages-tt1-pp2', '#view .kcard');
  console.log('other page', await p.$$eval('#tkTagBar', (x) => x.length));
  await p.evaluate(() => __tv.set('#security'));
  await settle(p);
  console.log('kanban', await bar(p), await p.$$eval('.kcard p', (x) => x.map((e) => e.textContent).join()));
  await open(p, '#data', '#view table');
  await p.evaluate(() => __tv.set('#standards -#standards/iso'));
  await settle(p);
  console.log('master data', await bar(p), '|', await has(p));
  await open(p, '#plan', '#planq');
  await p.fill('#planq', '#security');
  await p.press('#planq', 'Enter');
  await p.waitForFunction(() => !/Tidy the page/.test(document.querySelector('#view').textContent));
  console.log('plan', await p.$eval('#view', (e) => /Read the logs/.test(e.textContent)));

  p = await start({ width: 390, height: 844 }, true);
  await open(p, '#pages-tt1-pp1', '#view svg.board .drag[data-id="n2"]');
  await p.click('#tkMenuBtn');
  await p.click('#tkMenuFilter');
  await p.waitForSelector('#tkTagPick:popover-open');
  await press(p, 'standards');
  console.log('phone', await bar(p));
  console.log(
    'phone sheet in reach',
    await p.$eval('#tkTagPick', (e) => {
      const r = e.getBoundingClientRect();
      return (
        Math.round(r.bottom) === innerHeight && [...e.querySelectorAll('button')].every((x) => x.offsetHeight >= 44)
      );
    }),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
