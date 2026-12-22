// Scratch notes: a private area outside any workspace; File into… moves notes and what hangs off them in one change
// with Undo; Claude only suggests a home; Break down sends a note to an Inbox; the 7-day nudge; a thought kept as one.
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
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  p.on('dialog', (d) => {
    errs.push('dialog ' + d.type());
    d.dismiss();
  });
  // open the context menu on a board box and pick an entry; a late redraw can close the menu, so try again
  const menuPick = async (id, item) => {
    const box = `svg.board .drag[data-id="${id}"]`;
    for (let i = 0; i < 4; i++) {
      // a redraw can replace the box between finding it and clicking it, so wait until it shows and the page is still
      await p.waitForSelector(box);
      await settle(p);
      const hit = await p.click(box, { button: 'right', position: { x: 8, y: 8 }, force: true, timeout: 5000 }).then(
        () => true,
        () => false,
      );
      if (!hit) continue;
      if (
        await p.click(`#ctxmenu .ctxi:text-is("${item}")`, { timeout: 3000 }).then(
          () => true,
          () => false,
        )
      )
        return;
    }
    throw new Error('no menu entry ' + item);
  };
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    window.__answers = [['You suggest where loose research notes belong', '{"to":"c:c1","why":"It is about audits."}']];
    __store.containers = { c1: { topic: 't1', name: 'Audit board', kind: 'board', filter: {} } };
    __store.pages = {
      p1: { topic: 't1', name: 'Audits', parent: '', at: 1, containers: ['c1'] },
      p2: { topic: 't1', name: 'Empty page', parent: '', at: 2, containers: [] },
    };
    __store.boardels = {
      e1: { topic: 't1', type: 'note', container: 'c1', text: 'Already here', x: 40, y: 40, h: 60 },
    };
    ['containers', 'pages', 'boardels'].forEach(__emit);
  });
  await p.waitForFunction(() => /Inbox/.test(document.querySelector('#scrSide')?.textContent || ''));
  console.log('side bar', await p.textContent('#scrSide'));

  // opening it makes the private Scratch record, kept out of the workspace lists
  await p.click('#scrSide a:text-is("Notes")');
  await p.waitForFunction(() => Object.values(__store.topics).some((t) => t.scratch));
  await p.waitForSelector('svg.board');
  const sid = await p.evaluate(() => Object.keys(__store.topics).find((k) => __store.topics[k].scratch));
  console.log(
    'made',
    await p.evaluate((sid) => {
      const t = __store.topics[sid],
        pg = Object.values(__store.pages).filter((x) => x.topic === sid);
      return [
        t.name,
        t.scratch,
        pg.map((x) => x.name + ':' + (x.containers[0] === 'main' ? 'main' : 'own board')).join(' '),
      ].join(' | ');
    }, sid),
  );
  console.log('in workspace picker', await p.$$eval('#topicSel option', (o) => o.map((x) => x.textContent).join(',')));
  console.log('address names it', await p.evaluate((sid) => location.hash.indexOf('t' + sid) > 0, sid));

  // seed: a group of two notes linked to each other, one linked to a note left behind, a comment, a to-do, a drawing
  await p.evaluate((sid) => {
    const old = Date.now() - 8 * 24 * 3600 * 1000,
      el = (o) => Object.assign({ topic: sid, container: 'main', by: 'you', createdAt: Date.now() }, o);
    Object.assign(__store.boardels, {
      n1: el({ type: 'note', text: 'Ask Alex for the ISO 27001 audit report', x: 100, y: 100 }),
      n2: el({ type: 'note', text: 'Cloud audit evidence', x: 360, y: 100 }),
      n3: el({ type: 'note', text: 'Old idea to keep', x: 100, y: 400, createdAt: old }),
      g1: el({ type: 'group', label: 'Audit', members: ['n1', 'n2'] }),
      l1: el({ type: 'link', from: 'n1', to: 'n2', label: 'needs' }),
      l2: el({ type: 'link', from: 'n2', to: 'n3', label: 'see' }),
      k1: el({ type: 'ink', pts: [500, 500, 540, 520], col: 'ink', w: 3 }),
    });
    __store.comments = Object.assign(__store.comments || {}, {
      m1: { topic: sid, target: 'n1', text: 'Due Friday', uid: 'u1' },
    });
    __store.plans = Object.assign(__store.plans || {}, {
      a1: { topic: sid, action: 'Email Alex', at: { k: 'el', id: 'n1' }, status: 'Open', pri: 'Medium' },
    });
    ['boardels', 'comments', 'plans'].forEach(__emit);
  }, sid);
  await p.waitForSelector('svg.board .drag[data-id="g1"]');
  console.log('count', await p.textContent('#scrCount'));
  console.log('nudge', await p.textContent('#scrNudge span'));
  console.log(
    'share refused',
    await p.evaluate(() => {
      document.querySelector('#shareBtn')?.click();
      return document.querySelector('#toast').textContent;
    }),
  );

  // File into… from the context menu on the group
  await p.click('svg.board .drag[data-id="g1"]', { button: 'right', position: { x: 8, y: 8 }, force: true });
  console.log('menu', await p.$$eval('#ctxmenu .ctxi', (x) => x.map((y) => y.textContent).join(' | ')));
  await p.click('#ctxmenu .ctxi:text-is("File into…")');
  await p.waitForSelector('dialog #f_to');
  console.log(
    'places',
    await p.$$eval('dialog #f_to option', (o) => o.map((x) => x.value + '=' + x.textContent.trim()).join(' / ')),
  );
  await p.click('#scrAsk');
  await p.waitForSelector('#scrUse');
  console.log('suggestion', await p.textContent('#scrSuggest'));
  console.log('nothing moved yet', await p.evaluate(() => __store.boardels.n1.topic !== 't1'));
  await p.click('#scrUse');
  console.log('picked', await p.inputValue('dialog #f_to'));
  await p.click('dialog .btn.primary');
  await p.waitForFunction(() => __store.boardels.n1.topic === 't1');
  const where = () =>
    p.evaluate(() => {
      const e = __store.boardels;
      return ['n1', 'n2', 'g1', 'l1', 'l2', 'n3']
        .map((k) => k + ':' + (e[k] ? (e[k].topic === 't1' ? 't1/' + e[k].container : 'scratch') : 'gone'))
        .concat([
          'm1:' + (__store.comments.m1.topic === 't1' ? 't1' : 'scratch'),
          'a1:' + (__store.plans.a1.topic === 't1' ? 't1' : 'scratch'),
        ])
        .join(' ');
    });
  console.log('filed', await where());
  console.log(
    'placed below',
    await p.evaluate(() => [__store.boardels.n1.x, __store.boardels.n1.y, __store.boardels.n2.x].join(',')),
  );
  console.log('toast', await p.textContent('#toast span'));
  console.log(
    'provenance',
    await p.evaluate(() => Object.keys(__store.provenance || {}).some((k) => /^boardels~n1/.test(k))),
  );
  await p.click('#toast button');
  await p.waitForFunction(() => __store.boardels.n1.topic !== 't1' && !!__store.boardels.l2);
  console.log('undone', await where());

  // File into a page with no board gives it one
  await menuPick('n3', 'File into…');
  await p.selectOption('dialog #f_to', 'p:p2');
  await p.click('dialog .btn.primary');
  await p.waitForFunction(() => __store.boardels.n3.topic === 't1');
  console.log(
    'new board',
    await p.evaluate(() => {
      const c = __store.pages.p2.containers[0];
      return [
        __store.containers[c].name,
        __store.boardels.n3.container === c,
        __store.boardels.l2 ? 'link kept' : 'link removed',
      ].join(' | ');
    }),
  );
  await p.click('#toast button');
  await p.waitForFunction(() => __store.boardels.n3.topic !== 't1' && __store.pages.p2.containers.length === 0);
  console.log('undone page', await p.evaluate(() => Object.keys(__store.containers).length));

  // Archive and back
  await menuPick('n3', 'Archive');
  await p.waitForFunction((sid) => __store.boardels.n3.container === __store.topics[sid].archive, sid);
  await p.waitForFunction(
    () => /2 not filed/.test(document.querySelector('#scrCount')?.textContent) && !document.querySelector('#scrNudge'),
  );
  console.log('archived', await p.textContent('#scrCount'), '| nudge gone', true);
  await p.click('#scrSide a:text-is("Archive")');
  await p.waitForSelector('svg.board .drag[data-id="n3"]');
  await menuPick('n3', 'Back to the Inbox');
  await p.waitForFunction(() => __store.boardels.n3.container === 'main');
  await p.waitForFunction(() => /3 not filed/.test(document.querySelector('#scrCount')?.textContent));
  console.log('back', await p.textContent('#scrCount'));
  // the note dialog offers File into… too
  await p.click('#scrSide a:text-is("Notes")');
  await menuPick('n3', 'Edit note');
  await p.waitForSelector('dialog[open] #scrFileBtn', { timeout: 5000 });
  await p.click('dialog[open] #scrFileBtn');
  await p.waitForFunction(() => /File into/.test(document.querySelector('dialog[open] h2')?.textContent || ''));
  console.log('note dialog File into', await p.textContent('dialog[open] h2'));
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('dialog[open]'));

  // Break down refuses a group that holds a drawing, so nothing is lost
  await p.click('#scrSide a:text-is("Notes")');
  await p.waitForSelector('svg.board .drag[data-id="n3"]');
  await p.evaluate((sid) => {
    __store.boardels.g2 = {
      topic: sid,
      container: 'main',
      type: 'group',
      label: 'Mixed',
      members: ['n3', 'k1'],
      by: 'you',
      createdAt: Date.now(),
    };
    __emit('boardels');
  }, sid);
  await p.waitForSelector('svg.board .drag[data-id="g2"]');
  await menuPick('g2', 'Break down…');
  await p.waitForFunction(() => /Only text notes/.test(document.querySelector('#toast').textContent));
  console.log(
    'mixed refused',
    await p.evaluate(() => !!__store.boardels.k1 && !document.querySelector('dialog[open]')),
  );
  await p.evaluate(() => {
    delete __store.boardels.g2;
    __emit('boardels');
  });
  // Break down sends the text to a workspace's Inbox, and the scratch note goes
  await p.click('#scrSide a:text-is("Notes")');
  await p.waitForSelector('svg.board .drag[data-id="n3"]');
  await menuPick('n3', 'Break down…');
  await p.click('dialog .btn.primary');
  await p.waitForFunction(() => !__store.boardels.n3);
  console.log(
    'inbox',
    await p.evaluate(
      (sid) =>
        Object.values(__store.captures || {})
          .map((c) => [c.fromTopic, c.topic === sid ? 'in the Inbox' : c.topic, c.via, c.state, c.text].join(' | '))
          .join(' / '),
      sid,
    ),
  );
  await p.click('#toast button');
  await p.waitForFunction(() => !!__store.boardels.n3 && !Object.keys(__store.captures || {}).length);
  console.log('break down undone', true);

  // + Thought: keep it as a scratch note instead of the Inbox
  await p.click('#scrSide a:text-is("Notes")');
  await p.keyboard.press('Alt+n');
  await p.waitForSelector('#capScratch');
  await p.fill('#capText', 'A loose thought');
  await p.click('#capScratch');
  await p.waitForFunction(
    (sid) => Object.values(__store.boardels).some((e) => e.topic === sid && e.text === 'A loose thought'),
    sid,
  );
  await p.waitForFunction(() => /4 not filed/.test(document.querySelector('#scrCount')?.textContent));
  console.log('kept', await p.textContent('#scrCount'));

  // drag a note onto a page in the side bar: it is filed there, with Undo
  await p.click('#scrSide a:text-is("Notes")');
  const lid = await p.evaluate(
    (sid) =>
      Object.keys(__store.boardels).find(
        (k) => __store.boardels[k].topic === sid && __store.boardels[k].text === 'A loose thought',
      ),
    sid,
  );
  await p.waitForSelector(`svg.board .drag[data-id="${lid}"]`);
  await settle(p);
  const from = await p.$eval(`svg.board .drag[data-id="${lid}"]`, (e) => {
    e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect();
    return { x: r.left + 10, y: r.top + 10 };
  });
  const to = await p.$eval('#sidebody .trow[data-key="p:p1"]', (e) => {
    e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await p.mouse.move(from.x, from.y);
  await p.mouse.down();
  await p.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await p.mouse.move(to.x, to.y, { steps: 5 });
  console.log('page marked', await p.$eval('#sidebody .trow[data-key="p:p1"]', (e) => !!e.style.outline));
  await p.mouse.up();
  await p.waitForFunction((id) => __store.boardels[id].topic === 't1', lid);
  console.log(
    'dropped on Audits',
    await p.evaluate((id) => __store.boardels[id].container, lid),
    '|',
    await p.textContent('#toast span, #toast'),
  );
  await p.click('#toast button');
  await p.waitForFunction((id) => __store.boardels[id].topic !== 't1', lid);
  console.log('drop undone', true);

  // Search over all workspaces finds notes in the Inbox
  await p.goto('file://' + OUT + '/index.html#search-tt1');
  await p.waitForSelector('#srchq');
  await p.selectOption('#view label:has-text("Where") select', 'app');
  await p.fill('#srchq', 'loose thought');
  await p.waitForFunction(() => /A loose thought/.test(document.querySelector('#view .sqres')?.textContent || ''));
  console.log(
    'search finds it',
    await p.$$eval('#view .sqres li', (r) => r.map((x) => x.textContent.trim()).join(' / ')),
  );
  await p.click('#view .sqres a');
  await p.waitForSelector(`#view svg.board .drag[data-id="${lid}"]`);
  console.log('opens it in the Inbox', await p.evaluate((sid) => location.hash.indexOf('t' + sid) > 0, sid));

  // a thought in the Inbox can be kept as a scratch note instead of broken down
  await p.selectOption('#topicSel', 't1');
  await p.goto('file://' + OUT + '/index.html#inbox-tt1');
  await p.waitForSelector('#capAuto');
  await p.uncheck('#capAuto');
  await p.waitForFunction(() => !document.querySelector('#capAuto').checked);
  await p.evaluate(() => {
    __store.captures = {
      c9: { topic: 't1', text: 'Thought from the walk', via: 'typed', state: 'new', made: [], createdAt: 5 },
    };
    __emit('captures');
  });
  await p.waitForSelector('section.cap[data-id="c9"] button:text-is("Keep as a note")');
  await p.click('section.cap[data-id="c9"] button:text-is("Keep as a note")');
  await p.waitForFunction(() => !__store.captures.c9);
  console.log(
    'thought kept',
    await p.evaluate(
      (sid) => Object.values(__store.boardels).some((e) => e.topic === sid && e.fromCapture === 'c9'),
      sid,
    ),
  );

  console.log('errors', JSON.stringify(errs));
  await b.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
