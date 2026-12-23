const OUT = require('./pw.cjs').out;
const { chromium, settle } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#feeds');
  await settle(p);
  console.log('tab', await p.$$eval('#tabs a', (x) => x.some((a) => a.textContent === 'Data sources')));
  await p.click('button:text-is("Add a data source")');
  await p.fill('#f_name', 'Vault');
  await p.selectOption('#f_kind', 'term');
  await p.fill('#f_folders', 'Research, Glossary');
  await p.fill('#f_exclude', 'Daily');
  await p.fill('#f_tags', 'standard, term');
  await p.click('dialog button[type=submit]');
  await settle(p);
  const last = () => p.evaluate(() => (Object.values(__store.feeds || {})[0] || {}).lastRun || 0);
  const run = async () => {
    const was = await last();
    const [fc] = await Promise.all([
      p.waitForEvent('filechooser'),
      p.click('tr:has-text("Vault") button:text-is("Choose folder and import")'),
    ]);
    await fc.setFiles(path.join(__dirname, 'fixtures', 'MyVault'));
    // reading the files is no timer, so settle alone can come back before the import has saved
    await p.waitForFunction((t) => (Object.values(__store.feeds)[0].lastRun || 0) > t, was);
    await settle(p);
  };
  await run();
  const items = () =>
    p.evaluate(() =>
      Object.values(__store.items)
        .filter((i) => i.fromFeed)
        .map((i) => [i.kind, i.ref, i.name, i.code || '', i.status, (i.aka || []).join('/'), i.definition, i.ext.ref])
        .sort(),
    );
  console.log('items', JSON.stringify(await items()));
  console.log(
    'links',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.relations || {}).map((r) => [
          __store.items[r.from] && __store.items[r.from].name,
          r.label,
          __store.items[r.to] && __store.items[r.to].name,
          r.by,
        ]),
      ),
    ),
  );
  console.log(
    'sources',
    JSON.stringify(await p.evaluate(() => Object.values(__store.sources || {}).map((s) => s.url))),
  );
  console.log(
    'props',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.items)
          .filter((i) => i.fromFeed && i.props && Object.keys(i.props).length)
          .map((i) => [i.name, i.props]),
      ),
    ),
  );
  console.log('result', await p.evaluate(() => Object.values(__store.feeds)[0].lastResult));
  console.log(
    'undo offered',
    await p.isVisible('#toast button:text-is("Undo")'),
    'revs',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.items)
          .filter((i) => i.fromFeed)
          .map((i) => i.rev),
      ),
    ),
  );
  // re-run: nothing changes
  await run();
  console.log('rerun', await p.evaluate(() => Object.values(__store.feeds)[0].lastResult));
  // web source
  await p.click('button:text-is("Add a data source")');
  await p.fill('#f_name', 'CSA pages');
  await p.selectOption('#f_type', 'web');
  await p.fill('#f_urls', 'http://insecure.example');
  await p.click('dialog button[type=submit]');
  await settle(p);
  console.log('http refused', await p.textContent('dialog .ferr'));
  await p.fill('#f_urls', 'https://cloudsecurityalliance.org/research');
  await p.click('dialog button[type=submit]');
  await settle(p);
  await p.click('tr:has-text("CSA pages") button:text-is("Run")');
  await settle(p);
  console.log(
    'web items',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.items)
          .filter((i) => i.fromFeed && /CSA|Shared/.test(i.note))
          .map((i) => [i.kind, i.name, i.status, i.url]),
      ),
    ),
    'picks',
    await p.evaluate(() => window.__picks),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
