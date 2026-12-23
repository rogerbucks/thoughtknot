// Table headers stay in sight while the rows scroll, in every view with a table, and long header names wrap (spec/30).
const { chromium, out: OUT, loaded, settle, closeDialogs } = require('./pw.cjs');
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
  const seed = () => {
    const S = __store,
      long = 'Date the supplier last confirmed the price';
    for (let i = 0; i < 60; i++)
      S.items['f' + i] = {
        topic: 't1',
        kind: 'framework',
        ref: 'F' + i,
        name: 'Framework ' + i,
        status: 'not checked',
        props: { 'if risk': 'r' + i, 'then review': 'v' + i, [long]: 'x' },
      };
    // enough fields for a comparison taller than the screen
    for (let i = 0; i < 12; i++) {
      const props = {};
      for (let k = 0; k < 30; k++) props['field ' + k] = i + k;
      S.items['d' + i] = {
        topic: 't1',
        kind: 'document',
        ref: 'D' + i,
        name: 'Offer ' + i,
        status: 'not checked',
        props,
      };
    }
    S.containers = {
      c0: { topic: 't1', name: 'Plan', kind: 'board', filter: {} },
      c1: { topic: 't1', name: 'Options', kind: 'table', filter: { kind: 'framework' } },
      c2: { topic: 't1', name: 'Offers', kind: 'table', filter: { kind: 'document' } },
    };
    S.pages = {
      p1: { topic: 't1', name: 'Costs', order: 1, containers: ['c0'] },
      p2: { topic: 't1', name: 'Options', order: 2, containers: ['c1'] },
      p3: { topic: 't1', name: 'Compare', order: 3, containers: ['c2'] },
      p4: { topic: 't1', name: 'Rules', order: 4, containers: ['c1'] },
    };
    const cols = ['Provider', long, 'Audited'].map((label, i) => ({ id: 'c' + i, label, type: 'text' }));
    S.boardels = {
      tab: { topic: 't1', type: 'note', container: 'c0', text: 'Costs', x: 40, y: 40, table: { cols, hcol: true } },
    };
    // a note whose own words hold a long table, typed in Document
    S.containers.c3 = { topic: 't1', name: 'Words', kind: 'board', filter: {} };
    S.pages.p5 = { topic: 't1', name: 'Words', order: 5, containers: ['c3'] };
    const lines = ['| Provider | ' + long + ' |', '| --- | --- |'];
    for (let i = 0; i < 60; i++) lines.push('| Provider ' + i + ' | 2026 |');
    S.boardels.words = { topic: 't1', type: 'note', container: 'c3', text: lines.join('\n'), x: 40, y: 40 };
    for (let i = 0; i < 60; i++)
      S.boardels['r' + i] = {
        topic: 't1',
        type: 'note',
        container: 'c0',
        text: 'Row',
        parent: 'tab',
        at: i,
        cells: { c0: 'Provider ' + i, c1: '2026', c2: 'yes' },
      };
    // a list over that table, and its summary (spec/55)
    const list = { topic: 't1', scope: 'ws', fromTable: 'tab', where: [], show: cols.map((c) => ({ col: c.id })) };
    S.livelists = { ll1: { ...list, name: 'All providers' } };
    ['items', 'containers', 'pages', 'boardels', 'livelists'].forEach((c) => __emit(c));
  };
  // scrolls to the last row, then asks what is on the screen where the header should be
  const look = (sel) => {
    const t = [...document.querySelectorAll(sel)]
      .filter((x) => x.checkVisibility())
      .sort((a, b) => b.rows.length - a.rows.length)[0];
    if (!t) return 'no table';
    const th = t.tHead.rows[0].cells[t.tHead.rows[0].cells.length > 1 ? 1 : 0],
      last = t.tBodies[0].rows[t.tBodies[0].rows.length - 1];
    last.scrollIntoView({ block: 'end' });
    const r = th.getBoundingClientRect(),
      seen = document.elementFromPoint(r.left + Math.min(r.width / 2, 20), r.top + r.height / 2),
      far = last.getBoundingClientRect().top - r.top;
    return (
      (th.contains(seen) ? 'header in sight' : 'header NOT in sight') +
      (far > 200 ? ', rows scrolled' : ', rows did not scroll') +
      (t.closest('.wide') ? ', in a box of its own' : '')
    );
  };
  for (const [name, viewport] of [
    ['computer', { width: 1280, height: 900 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    const p = await b.newPage({ viewport, isMobile: name === 'phone', hasTouch: name === 'phone' });
    p.on('pageerror', (e) => errs.push(e.message));
    await p.addInitScript(() => {
      localStorage.setItem('rb.guide', '1');
      localStorage.setItem(
        'rb.pmode',
        JSON.stringify({ p1: 'document', p5: 'document', p3: 'matrix', p4: 'decision' }),
      );
    });
    await p.goto('file://' + OUT + '/index.html#overview');
    await loaded(p);
    await p.evaluate(seed);
    const say = async (what, sel) => {
      await p.waitForSelector(sel + ' >> visible=true');
      await settle(p);
      console.log(name + ',', what + ':', await p.evaluate(look, sel));
    };
    const open = async (hash) => {
      await closeDialogs(p);
      await settle(p);
      await p.goto('file://' + OUT + '/index.html#' + hash);
      await p.waitForFunction((w) => location.hash.startsWith('#' + w), hash);
      await settle(p);
    };
    await open('rules');
    await say('rules', '#view table');
    await open('data');
    await say('master data', '#view table');
    await open('lists');
    await say('live list', '#view table');
    await p.click('#lllist a:text-is("All providers")');
    await say('list over a table', '#view table.tlList');
    await p.click('#tlsum');
    await p.selectOption('#tlsum-down', { label: 'Provider' });
    await p.waitForFunction(() => document.querySelectorAll('.tlSum tbody tr').length > 40);
    await say('summary', '#view table.tlSum');
    await open('pages-tt1-pp2');
    await say('table section', '.tview table');
    await open('pages-tt1-pp3');
    await p.click('.seg button:text-is("Comparison grid")');
    await say('comparison grid', 'table.cmp');
    await open('pages-tt1-pp4');
    await say('decision table', 'table.dt');
    await open('pages-tt1-pp5');
    await say('a table in the words of a note', '.tk-docel .md table, .tk-docel table');
    await p.evaluate(() => scrollTo(0, 0));
    // found and pressed in one step: a redraw in between leaves a button that is no longer on the page
    await p.evaluate(() => document.querySelector('.tk-docel[data-id="words"] .tk-docedit').click());
    await say('typing in that note', '.tk-docel .inl.rich table');
    console.log(
      name + ', typing: the table fits the page',
      await p.evaluate(() => {
        const ed = document.querySelector('.tk-docel .inl.rich');
        return ed.scrollWidth <= ed.clientWidth + 1;
      }),
    );
    await p.keyboard.press('Escape');
    await p.waitForSelector('.tk-docel .inl.rich', { state: 'detached' });
    await open('pages-tt1-pp1');
    await say('document', '.tk-doc table');
    await p.evaluate(() => __tblView.open('tab'));
    await say('table editor', '#dlg table.tktable');
    const wrap = await p.evaluate(() => {
      const th = document.querySelector('#dlg .tktable thead').rows[0].cells[1];
      return { lines: Math.round(th.getBoundingClientRect().height / 20) > 1, cut: th.scrollWidth > th.clientWidth };
    });
    console.log(name + ', a long header name: wraps', wrap.lines, '| cut off', wrap.cut);
    // a table straight in a window: its header stops at the window's own top edge, over the padding
    console.log(
      name + ', a plain table in a window: gap above the header',
      await p.evaluate(() => {
        const box = document.querySelector('#dlg .tkTableBox'),
          t = box.querySelector('table').cloneNode(true),
          w = document.createElement('div');
        t.className = '';
        w.className = 'scroll';
        w.append(t);
        box.replaceChildren(w);
        t.tBodies[0].rows[59].scrollIntoView({ block: 'end' });
        const top = (e) => e.getBoundingClientRect().top;
        return Math.round(top(t.tHead.rows[0].cells[0]) - top(document.querySelector('#dlg .dbox')));
      }),
    );
    await p.close();
  }
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
