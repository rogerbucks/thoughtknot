// Performance check by operation count, never time (DEVELOPING.md rule 7). It loads the app with a fixed, large
// workspace over the mock runtime and does a few hot actions. Chrome's precise coverage counts the app's function
// calls for each. The same build and data give the same counts on any machine, busy or
// idle. A count more than 10% over perf/baseline.json fails. `--update` writes new counts after a deliberate change.
const fs = require('fs'),
  path = require('path');
const { chromium, out: OUT, settle } = require('../tests/pw.cjs');
const BASE = path.join(__dirname, 'baseline.json');
const SLACK = 1.1;

/** A fixed workspace set: 4 workspaces, 2,000 items, 2,000 links and 300 board notes. */
function seed() {
  const S = window.__store,
    T = 4,
    N = 2000;
  for (let t = 0; t < T; t++) S.topics['t' + t] = { name: 'Workspace ' + t, createdAt: 1, w5: {} };
  for (let i = 0; i < N; i++)
    S.items['i' + i] = {
      topic: 't' + (i % T),
      kind: 'term',
      name: 'Item ' + i,
      status: 'not checked',
      definition: 'Words '.repeat(30),
    };
  for (let i = 0; i < N; i++)
    S.relations['r' + i] = {
      topic: 't' + (i % T),
      from: 'i' + i,
      to: 'i' + ((i + T) % N),
      label: 'maps to',
      status: 'my link',
    };
  for (let i = 0; i < 300; i++)
    S.boardels['n' + i] = {
      topic: 't0',
      type: 'note',
      text: 'Note ' + i,
      x: (i % 20) * 160,
      y: Math.floor(i / 20) * 90,
      by: 'you',
    };
}

(async () => {
  const html = fs
    .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
    .replace('<script>', '<script src="mock.js"></script><script src="seed.js"></script><script>');
  fs.writeFileSync(OUT + '/index.html', html);
  fs.writeFileSync(OUT + '/seed.js', `(${seed})();`);
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
  const page = 'file://' + OUT + '/index.html';
  /** The app's own function calls since the last count: only the page's script, not the mock or the test helpers. */
  const calls = async () => {
    const { result } = await cdp.send('Profiler.takePreciseCoverage');
    return result
      .filter((s) => s.url === page)
      .reduce((n, s) => n + s.functions.reduce((m, f) => m + f.ranges[0].count, 0), 0);
  };
  const counts = {};
  const step = async (name, act) => {
    await calls();
    await act();
    await settle(p, 4500);
    counts[name] = await calls();
  };
  await step('load', async () => {
    await p.goto(page + '#overview');
    await p.waitForFunction(() => /^#overview-t/.test(location.hash));
  });
  for (const v of ['data', 'map', 'research', 'board']) await step('open ' + v, () => p.goto(page + '#' + v + '-tt0'));
  await step('edit one item', () =>
    p.evaluate(() => {
      __store.items.i1.name = 'Edited';
      __emit('items');
    }),
  );
  await b.close();
  const want = fs.existsSync(BASE) ? JSON.parse(fs.readFileSync(BASE, 'utf8')) : {};
  if (process.argv.includes('--update')) {
    fs.writeFileSync(BASE, JSON.stringify(counts, null, 2) + '\n');
    console.log('perf: baseline written', JSON.stringify(counts));
    return;
  }
  let bad = 0;
  for (const [k, n] of Object.entries(counts)) {
    const was = want[k];
    const over = was && n > was * SLACK;
    if (over || !was) bad++;
    console.log(`${over ? 'SLOWER' : was ? 'ok' : 'NEW'}  ${k}: ${n} calls${was ? ` (baseline ${was})` : ''}`);
  }
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
