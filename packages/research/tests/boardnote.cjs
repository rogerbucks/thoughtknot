// A board saved as a ThoughtKnot board note (spec/23): places, trust words, links, and Obsidian records held back.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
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
  await p.goto('file://' + OUT + '/index.html#overview');
  // seed only once the app has loaded its workspace, or its first load can replace the seeded records
  await p.waitForSelector('#sidebody a:text-is("Overview")');
  await p.evaluate(() => {
    const S = __store;
    S.items.i2 = { topic: 't1', kind: 'framework', name: "CSF 'Govern'", status: 'official' };
    S.items.i3 = {
      topic: 't1',
      kind: 'document',
      name: 'Vault note',
      status: 'not checked',
      ext: { ref: 'obsidian://open?vault=V&file=x' },
    };
    S.relations = {
      r1: { topic: 't1', from: 'i1', to: 'i2', label: 'maps to', status: 'official' },
      r2: { topic: 't1', from: 'i2', to: 'i3', label: 'cites', status: 'my link' },
    };
    S.layout = {
      t1_i1: { topic: 't1', item: 'i1', x: 100, y: 100 },
      t1_i2: { topic: 't1', item: 'i2', x: 400, y: 100, w: 220 },
      t1_i3: { topic: 't1', item: 'i3', x: 100, y: 400 },
    };
    S.boardels = {
      n1: { topic: 't1', type: 'note', text: 'Ask about\nscope', x: 600, y: 400, by: 'claude' },
      k1: { topic: 't1', type: 'link', container: 'main', from: 'i1', to: 'n1', label: 'see', by: 'you' },
    };
    ['items', 'relations', 'layout', 'boardels'].forEach(__emit);
  });
  await p.waitForTimeout(500);
  await p.click('button:text-is("Export")');
  await p.fill('#bnClass', 'Bad: label');
  await p.click('dialog button:has-text("Board note for Claude chat")');
  await p.waitForTimeout(200);
  console.log('bad label refused', (await p.evaluate(() => __saved.length)) === 0);
  await p.fill('#bnClass', 'Public');
  await p.click('dialog button:has-text("Board note for Claude chat")');
  await p.waitForTimeout(300);
  const sv = await p.evaluate(() => __saved[__saved.length - 1]);
  console.log('file', sv.filename);
  console.log(sv.data.replace(/tk-made: \S+/, 'tk-made: DATE'));
  await p.keyboard.press('Escape');
  await p.click('button:text-is("Export")');
  console.log('label remembered', await p.inputValue('#bnClass'));
  console.log('nothing written', await p.evaluate(() => Object.keys(__store.layout).length));
  console.log('errors', errs);
  await b.close();
})();
