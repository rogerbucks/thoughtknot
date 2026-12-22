// The Inbox workspace. Older captures and the Scratch area move in once, after a backup.
// Each capture names the workspace it is for. The Capture badge counts what waits. A note's menu offers File into…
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
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => {
    localStorage.setItem('rb.ui', '2');
    localStorage.setItem('rb.guide', '1');
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);

  // data from before the Inbox: a Scratch area with notes, and thoughts captured in two workspaces
  await p.evaluate(() => {
    const S = __store;
    S.topics.t2 = { name: 'Second topic', uid: 'u1', createdAt: 2 };
    S.topics.s1 = {
      name: 'Scratch notes',
      scratch: true,
      uid: 'u1',
      page: 'sp1',
      archive: 'sc1',
      archivePage: 'sp2',
      createdAt: 3,
    };
    S.pages = Object.assign(S.pages || {}, {
      sp1: { topic: 's1', name: 'Scratch notes', parent: '', at: 1, containers: ['main'] },
      sp2: { topic: 's1', name: '.Archive', parent: 'sp1', at: 2, containers: ['sc1'] },
    });
    S.containers = Object.assign(S.containers || {}, {
      sc1: { topic: 's1', name: 'Archive', kind: 'board', filter: {} },
    });
    S.boardels = Object.assign(S.boardels || {}, {
      n1: { topic: 's1', type: 'note', container: 'main', text: 'Loose idea', x: 40, y: 40, h: 60, createdAt: 4 },
      n2: { topic: 's1', type: 'note', container: 'main', text: 'Another one', x: 40, y: 140, h: 60, createdAt: 4 },
    });
    S.captures = {
      c1: { topic: 't1', text: 'Thought for the test topic', via: 'typed', state: 'failed', made: [], createdAt: 5 },
      c2: { topic: 't2', text: 'Thought for the second topic', via: 'typed', state: 'done', made: [], createdAt: 6 },
    };
    ['topics', 'pages', 'containers', 'boardels', 'captures'].forEach(__emit);
  });
  await p.waitForFunction(() => __store.captures.c1.topic === 's1' && __store.captures.c2.topic === 's1');
  console.log(
    'moved',
    await p.evaluate(() =>
      [
        __store.topics.s1.name,
        __store.topics.s1.inbox,
        __store.pages.sp1.name,
        Object.keys(__store.captures)
          .sort()
          .map((k) => k + ':' + __store.captures[k].fromTopic)
          .join(' '),
      ].join(' | '),
    ),
  );
  console.log('backup first', await p.evaluate(() => Object.keys(__store.backup || {}).some((k) => k !== 'index')));
  await p.waitForFunction(() => /moved into your Inbox/.test(document.querySelector('#toast')?.textContent || ''));
  console.log('toast', await p.textContent('#toast span, #toast'));
  // running again finds nothing to move
  const revs = () => p.evaluate(() => [__store.captures.c1.rev, __store.topics.s1.rev].join());
  const before = await revs();
  await p.evaluate(() => ['topics', 'captures'].forEach(__emit));
  await settle(p);
  console.log('second pass changes nothing', (await revs()) === before);

  // the Capture badge in Test topic: its waiting thought plus the notes not filed yet
  await p.waitForSelector('#tkRail [data-job="capture"] .tk-badge');
  console.log('capture badge', await p.textContent('#tkRail [data-job="capture"] .tk-badge'));

  // Capture opens the Inbox workspace: every thought, each with the workspace it is for
  await p.click('#tkRail [data-job="capture"]');
  await p.waitForSelector('#inboxNotes');
  console.log('opens the Inbox', await p.evaluate(() => /-ts1/.test(location.hash)));
  console.log('notes card', await p.textContent('#inboxNotes b'), '|', await p.textContent('#inboxNotes .row .mute'));
  console.log(
    'cards',
    await p.$$eval('section.cap', (s) =>
      s.map((x) => x.getAttribute('data-id') + '=' + x.querySelector('.inboxFor').textContent).join(' / '),
    ),
  );
  await p.click('section.cap[data-id="c1"] button:text-is("Change workspace…")');
  await p.waitForSelector('dialog[open] #f_to');
  await p.selectOption('#f_to', 't2');
  await p.click('dialog[open] .btn.primary');
  await p.waitForFunction(() => __store.captures.c1.fromTopic === 't2');
  await p.waitForFunction(() =>
    /Second/.test(document.querySelector('section.cap[data-id="c1"] .inboxFor')?.textContent || ''),
  );
  console.log('changed to', await p.textContent('section.cap[data-id="c1"] .inboxFor'));
  await p.click('#toast button');
  await p.waitForFunction(() => __store.captures.c1.fromTopic === 't1');
  console.log('undone', true);

  // a new thought from Test topic lands in the Inbox, for Test topic
  await p.waitForFunction(
    () => {
      if (/^#overview-tt1/.test(location.hash) && document.querySelector('#tkTop')) return true;
      location.hash = '#overview-tt1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await p.keyboard.press('Alt+n');
  await p.waitForSelector('#capText');
  await p.fill('#capText', 'A new thought');
  await p.click('#capSave');
  await p.waitForFunction(() => Object.values(__store.captures).some((c) => c.text === 'A new thought'));
  console.log(
    'new thought',
    await p.evaluate(() => {
      const c = Object.values(__store.captures).find((x) => x.text === 'A new thought');
      const pl = Object.values(__store.plans || {}).find((x) => x.capture && __store.captures[x.capture] === c);
      return [c.topic, c.fromTopic, pl ? pl.topic : 'no to-do'].join(' | ');
    }),
  );

  // a note in the Inbox: its menu offers File into…
  await p.click('#tkRail [data-job="capture"]');
  await p.click('#inboxNotes button:text-is("Open the notes")');
  await p.waitForSelector('#view svg.board .drag[data-id="n1"]');
  await settle(p);
  const box = await p.$eval('#view .drag[data-id="n1"]', (e) => {
    e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect();
    return { x: r.left + 20, y: r.top + 15 };
  });
  await p.mouse.click(box.x, box.y);
  await p.waitForSelector('#tkElMenu');
  await p.click('#tkElMenu [aria-label="More actions"]');
  await p.waitForSelector('#tkStrip[data-key="actions"]');
  await p.click('#tkStrip [aria-label="File into…"]');
  await p.waitForSelector('dialog[open] #f_to');
  console.log('File into from the menu', await p.textContent('dialog[open] h2, dialog[open] h3'));

  console.log('errors', JSON.stringify(errs));
  await b.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
