// The store not answering: a refused collection still lets start-up finish, and the banner and the console name it.
// A collection that is slow to answer is named until it answers.
const OUT = require('./pw.cjs').out;
const { chromium, settle } = require('./pw.cjs');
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
  const open = async (setup) => {
    const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
    const logs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (/ThoughtKnot store/.test(m.text())) logs.push(m.text());
    });
    await p.addInitScript(setup);
    await p.goto('file://' + OUT + '/index.html#overview');
    return { p, logs };
  };
  const banner = (p) => p.evaluate(() => document.querySelector('#banner').textContent);

  // relations refuses to be read
  const a = await open(() => {
    window.__failReads = ['relations'];
  });
  await a.p.waitForFunction(() => /Could not read your relations/.test(document.querySelector('#banner').textContent));
  await settle(a.p);
  console.log('refused:', await banner(a.p));
  console.log('refused, workspaces still read', await a.p.evaluate(() => !!__store_answer().loaded.topics));
  console.log('refused, start-up finished', await a.p.evaluate(() => __store_answer().ready === true));
  console.log('refused, not marked loaded', await a.p.evaluate(() => !__store_answer().loaded.rels));
  console.log('refused, logged:', a.logs.join(' | '));
  await a.p.close();

  // plans never answers, and the wait is shortened so the test needs no long pause
  const c = await open(() => {
    window.__silentReads = ['plans'];
    window.__storeWait = 200;
  });
  await c.p.waitForFunction(() => /has not answered yet/.test(document.querySelector('#banner').textContent));
  console.log('silent:', await banner(c.p));
  console.log('silent, logged:', c.logs.join(' | '));
  console.log('silent, start-up not finished', await c.p.evaluate(() => !__store_answer().ready));
  await c.p.close();

  // a store that answers shows no banner
  const d = await open(() => {});
  await d.p.waitForFunction(() => window.__store_answer && __store_answer().ready === true);
  await settle(d.p);
  console.log('answered, banner:', JSON.stringify(await banner(d.p)));
  await d.p.close();
  console.log('errors', errs.length ? errs.join('; ') : 'none');
  await b.close();
})();
