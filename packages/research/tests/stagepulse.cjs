// Stage motion in a workflow (spec/20). A step that is done sends a dot along its arrow, and the next step lights up.
// Another change of status lights up the step alone. The words are always said. Reduced motion shows no dot.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  const page = fs.readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8');
  fs.writeFileSync(OUT + '/index.html', page.replace('<script>', '<script src="mock.js"></script><script>'));
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  // writes down each dot and each step that lights up, so a slow machine misses none
  await p.addInitScript(() => {
    window.__seen = [];
    new MutationObserver((ms) =>
      ms.forEach((m) => {
        m.addedNodes.forEach((n) => {
          if (n.classList && n.classList.contains('wf-dot') && !window.__seen.includes('dot'))
            window.__seen.push('dot');
        });
        if (m.attributeName === 'data-reached' && m.target.hasAttribute('data-reached'))
          window.__seen.push('lit ' + m.target.getAttribute('data-id'));
      }),
    ).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-reached'] });
  });
  await p.goto('file://' + OUT + '/index.html#pages');
  await p.waitForFunction(() => window.__store && window.__emit);
  await p.evaluate(() => {
    const S = __store,
      it = (n, name, status) => ({
        topic: 't1',
        kind: 'term',
        ref: 'T' + n,
        name,
        status: 'not checked',
        props: { stage: status, actor: 'Ana' },
        createdAt: n,
      });
    S.items = { s1: it(1, 'Draft', 'Doing'), s2: it(2, 'Check', 'Waiting'), s3: it(3, 'Send', 'Waiting') };
    S.relations = {
      r1: { topic: 't1', from: 's1', to: 's2', label: 'next', status: 'my link' },
      r2: { topic: 't1', from: 's2', to: 's3', label: 'next', status: 'my link' },
    };
    S.containers = { l1: { topic: 't1', name: 'Steps', kind: 'list', filter: {} } };
    S.pages = { p1: { topic: 't1', name: 'Steps', containers: ['l1'], at: 1 } };
    ['items', 'relations', 'containers', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(() => /p1$/.test(location.hash));
  await p.evaluate(() => __reg.setPageViewOf('p1', 'workflow'));
  await p.waitForSelector('svg.wf .wf-step[data-id="s3"]');
  await settle(p);
  const set = async (id, status) => {
    await p.evaluate(
      ([id, status]) => {
        window.__seen = [];
        const i = __store.items[id];
        __store.items[id] = Object.assign({}, i, { props: Object.assign({}, i.props, { stage: status }) });
        __emit('items');
      },
      [id, status],
    );
    await p.waitForSelector('svg.wf .wf-step[data-id="' + id + '"][data-status="' + status + '"]');
  };
  const said = () => p.evaluate(() => document.getElementById('motionSay').textContent);
  const seen = () => p.evaluate(() => window.__seen.join(', ') || 'nothing');
  // 1. done: the dot runs, and the next step lights up when it arrives
  await set('s1', 'Done');
  await p.waitForFunction(() => window.__seen.includes('lit s2') && !document.querySelector('.wf-dot'));
  console.log('done', await seen(), '| said', await said());
  // 2. another status: only that step lights up
  await set('s2', 'Doing');
  await p.waitForFunction(() => window.__seen.includes('lit s2'));
  await settle(p);
  console.log('doing', await seen(), '| said', await said());
  // 3. a change of name alone does nothing
  await p.evaluate(() => {
    window.__seen = [];
    __store.items.s3 = Object.assign({}, __store.items.s3, { name: 'Post' });
    __emit('items');
  });
  await p.waitForFunction(() => /Post/.test(document.querySelector('svg.wf').textContent));
  await settle(p);
  console.log('new name', await seen());
  // 4. reduced motion: the words, and no movement
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await set('s2', 'Done');
  await settle(p);
  console.log('reduced', await seen(), '| said', await said());
  console.log(errs.length ? 'ERR ' + errs.join(' | ') : 'no page errors.');
  await b.close();
})();
