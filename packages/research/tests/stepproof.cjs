// A step's evidence is picked from a list, and the canvas shows which parts of a method are done (spec/24).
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
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      item = (kind, ref, name, more) => ({ topic: 't1', kind, ref, name, status: 'not checked', ...more }),
      step = (id, text, part, more) => ({ id, text, part, state: 'open', evidence: '', by: 'you', ...more });
    S.items = {
      m1: item('framework', 'F1', 'Harbour framework'),
      a: item('term', 'T1', 'Map the contracts', { definition: 'Every contract and its end date.' }),
      b: item('term', 'T2', 'Check the tides'),
      c: item('term', 'T3', 'Train the crew'),
      d1: item('document', 'D1', 'Contracts register', { code: 'CR' }),
      d2: item('document', 'D2', 'Crew handbook'),
    };
    S.sources = { s1: { topic: 't1', url: 'https://example.org/tides', title: 'Tide tables', owner: 'Port office' } };
    S.questions = {
      q1: { topic: 't1', text: 'When do contracts end?', state: 'answered', result: { finding: 'All end in June.' } },
    };
    S.containers = { c0: { topic: 't1', name: 'Harbour canvas', kind: 'board', filter: {} } };
    S.boardels = {
      n1: { topic: 't1', type: 'note', container: 'c0', text: 'The crew asked for a course.', x: 40, y: 400 },
    };
    S.layout = {};
    ['m1', 'a', 'b', 'c'].forEach((id, i) => {
      S.layout['t1_c0_' + id] = { topic: 't1', item: id, container: 'c0', x: 40 + 280 * i, y: 80 };
    });
    S.pages = {
      p1: { topic: 't1', name: 'Harbour', containers: ['c0'], at: 1 },
      p2: { topic: 't1', name: 'Other', containers: ['c0'], at: 2 },
    };
    S.topics.t1.methods = [
      {
        id: 'u1',
        item: 'm1',
        role: 'follow',
        page: 'p1',
        by: 'you',
        steps: [
          step('s1', 'Map the contracts', 'a'),
          step('s2', 'Check the tides', 'b'),
          step('s3', 'Train the crew', 'c'),
        ],
      },
    ];
    ['items', 'sources', 'questions', 'containers', 'boardels', 'layout', 'pages', 'topics'].forEach(__emit);
  });
  await settle(p);
  const refs = (n) => p.evaluate((i) => (__store.topics.t1.methods[0].steps[i - 1].refs || []).join(), n);
  const until = (fn, arg) => p.waitForFunction(fn, arg).then(() => settle(p));
  const chips = (n) =>
    p.$$eval(
      'tr.mstep:nth-child(' + n + ') .ev-chip',
      (x) => x.map((e) => e.firstChild.textContent).join('; ') || 'none',
    );
  const rows = () =>
    p.$$eval('#evdlg .ev-row', (x) => x.map((e) => e.children[0].textContent + ' (' + e.children[1].textContent + ')'));
  const marks = () =>
    p.$$eval('#view svg.board .drag', (x) =>
      x.map((g) => g.dataset.id + ': ' + ((g.querySelector('.stm text') || {}).textContent || 'no mark')).join(' | '),
    );
  const goPage = async (id) => {
    await p.evaluate((i) => (location.hash = '#pages-tt1-p' + i), id);
    await p.waitForSelector('#view svg.board .drag[data-id="a"]');
    await settle(p);
  };

  await goPage('p1');
  console.log('nothing done', await marks());
  await p.evaluate(() => (location.hash = '#methods-tt1'));
  await p.waitForSelector('tr.mstep');
  await settle(p);

  // likely matches first, with the reason, then everything else; a press adds at once and the list stays open
  await p.click('button[aria-label="Pick evidence for step 1"]');
  const all = await rows();
  console.log('first', all[0]);
  console.log('listed', all.length, await p.textContent('#evdlg [role=status]'));
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/evidence.png' });
  await p.click('#evdlg [data-ref="item:d1"]');
  await until(() => (__store.topics.t1.methods[0].steps[0].refs || []).length === 1);
  await p.fill('#evdlg input', 'june');
  console.log('typed june', (await rows()).join());
  await p.press('#evdlg input', 'Enter');
  await until(() => (__store.topics.t1.methods[0].steps[0].refs || []).length === 2);
  await p.fill('#evdlg input', 'nothing like it');
  console.log('no match', await p.textContent('#evdlg [role=status]'));
  await p.fill('#evdlg input', '');
  console.log('picked', await p.$$eval('#evdlg [aria-pressed=true] b', (x) => x.map((e) => e.textContent).join('; ')));
  await p.click('#dlg button:text-is("Close")');
  await settle(p);
  console.log('step 1', await chips(1));

  // taking one off, with Undo in the same place
  await p.click('.ev-x[aria-label^="Remove Contracts register"]');
  await until(() => __store.topics.t1.methods[0].steps[0].refs.length === 1);
  console.log('taken off', await chips(1));
  await p.click('#toast button:text-is("Undo")');
  await until(() => __store.topics.t1.methods[0].steps[0].refs.length === 2);
  console.log('undone', await refs(1));

  // Claude names what shows a step is done; it cannot confirm
  const tool = (n, a) =>
    p.evaluate(
      ([n, a]) =>
        Promise.resolve()
          .then(() => __methods.tool(n, a))
          .catch((e) => 'refused: ' + e.message),
      [n, a],
    );
  const record = (evidenceFrom) =>
    tool('record_step', { method: 'Harbour framework', step: 2, state: 'done', evidenceFrom });
  console.log('nothing named', await record([]));
  console.log('unknown', await record(['Moon tables']));
  console.log('by address', await record(['https://example.org/tides']));
  await settle(p);
  console.log('step 2', await chips(2));
  const got = JSON.parse(await tool('get_methods', {}));
  console.log('claude reads', JSON.stringify(got[0].steps.map((s) => s.evidenceFrom)));

  // a renamed item shows its new name; a deleted one says so
  await p.evaluate(() => {
    __store.items.d1.name = 'Register of contracts';
    __emit('items');
  });
  await settle(p);
  console.log('renamed', await chips(1));
  await p.evaluate(() => {
    delete __store.items.d1;
    __emit('items');
  });
  await settle(p);
  console.log('deleted', await chips(1));

  // the canvas: step 1 done and confirmed by a person, step 2 done by Claude, step 3 open
  await p.selectOption('select[aria-label="State of step 1"]', 'done');
  await until(() => __store.topics.t1.methods[0].steps[0].state === 'done');
  await p.click('tr.mstep:nth-child(1) button:text-is("Confirm")');
  await until(() => __store.topics.t1.methods[0].steps[0].checked);
  await goPage('p1');
  console.log('page', await marks());
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/marks.png' });
  console.log('says why', await p.textContent('#view .drag[data-id="b"] > title'));
  await goPage('p2');
  console.log('other page', await marks());
  console.log('errors', errs.length, errs.slice(0, 2).join(' / '));
  await b.close();
})();
