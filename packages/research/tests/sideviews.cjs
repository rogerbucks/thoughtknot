// The side bar is the only navigation: every view the app has must be reachable from it, Search and Inbox included.
const { chromium, out: OUT } = require('./pw.cjs');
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
  const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  // seed only once the app has loaded its workspace, or its first load can replace the seeded records
  await p.waitForSelector('#sidebody a:text-is("Overview")');
  await p.evaluate(() => {
    __store.containers = { c1: { topic: 't1', name: 'Loose table', kind: 'table', filter: {} } };
    __emit('containers');
  });
  await p.waitForSelector('#sidebody a:text-is("Containers")');
  const links = await p.$$eval('#sidebody a', (x) => x.map((a) => a.textContent));
  for (const t of ['Search', 'Inbox', 'Data sources']) console.log('side bar has', t, links.includes(t));
  // Every view in the app: the top tabs list them all, so each tab's label must be a side bar link too.
  const missing = await p.evaluate(() => {
    const side = [...document.querySelectorAll('#sidebody a')].map((a) => a.textContent);
    return [...document.querySelectorAll('#tabs a')]
      .map((a) => a.firstChild && a.firstChild.textContent.trim())
      .filter((t) => t && !side.includes(t));
  });
  console.log('views missing from the side bar', JSON.stringify(missing));
  await p.click('#sidebody a:text-is("Search")');
  await p.waitForFunction(() => location.hash.startsWith('#search'));
  console.log(
    'Search opens',
    await p.evaluate(() => location.hash.split('-')[0]),
    'marked here',
    await p.textContent('#sidebody a.here'),
  );
  await p.click('#sidebody a:text-is("Inbox")');
  await p.waitForFunction(() => location.hash.startsWith('#inbox'));
  console.log(
    'Inbox opens',
    await p.evaluate(() => location.hash.split('-')[0]),
    'marked here',
    await p.textContent('#sidebody a.here'),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
