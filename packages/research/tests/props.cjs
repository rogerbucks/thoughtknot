const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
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
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(500);
  // a typed field first, so one property lines up with it
  await p.click('button:text-is("Data model")');
  await p.waitForTimeout(200);
  await p.click('dialog tr:has-text("Frameworks") button:has-text("Fields")');
  await p.waitForTimeout(200);
  await p.fill('#f_label', 'Risk');
  await p.selectOption('#f_type', 'select');
  await p.fill('#f_options', 'Low, High');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(500);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  const edit = async (t) => {
    await p.click('tr:has-text("NIST CSF") button:text-is("Edit")');
    await p.waitForTimeout(200);
    await p.fill('#f_props', t);
    await p.click('dialog button[type=submit]');
    await p.waitForTimeout(400);
    return (await p.isVisible('dialog .ferr')) ? await p.textContent('dialog .ferr') : 'saved';
  };
  console.log('bad line', await edit('just words'));
  await p.keyboard.press('Escape');
  console.log('own box', await edit('owner: Someone'));
  await p.keyboard.press('Escape');
  console.log('twice', await edit('pages: 1\npages: 2'));
  await p.keyboard.press('Escape');
  console.log('typed checked', await edit('risk: Medium'));
  await p.keyboard.press('Escape');
  console.log(
    'ok',
    await edit(
      '# a comment\nrisk: High\npages: 55\nreviewed: true\nsectors: [energy, "health, care"]\nauditors:\n  - Alex\n  - Sam\nnote on: "a: b"',
    ),
  );
  console.log('stored', JSON.stringify(await p.evaluate(() => [__store.items.i1.f, __store.items.i1.props])));
  console.log('row line', await p.textContent('tr:has-text("NIST CSF") .small.mono'));
  await p.click('tr:has-text("NIST CSF") button:text-is("Edit")');
  await p.waitForTimeout(200);
  console.log('round trip', JSON.stringify(await p.inputValue('#f_props')));
  await p.keyboard.press('Escape');
  await p.waitForTimeout(200);
  // make a property a typed field
  await p.click('button:text-is("Data model")');
  await p.waitForTimeout(200);
  await p.click('dialog tr:has-text("Frameworks") button:has-text("Fields")');
  await p.waitForTimeout(200);
  console.log(
    'in use',
    JSON.stringify(
      await p.$$eval('dialog tr', (r) => r.map((x) => x.textContent).filter((t) => /Make a field/.test(t))),
    ),
  );
  await p.click('dialog tr:has-text("pages") button:text-is("Make a field")');
  await p.waitForTimeout(700);
  console.log(
    'promoted',
    JSON.stringify(
      await p.evaluate(() => [
        (__store.topics.t1.model.fields.framework || []).map((f) => [f.id, f.type]),
        __store.items.i1.f,
        Object.keys(__store.items.i1.props),
      ]),
    ),
  );
  console.log('revs', JSON.stringify(await p.evaluate(() => [__store.topics.t1.rev, __store.items.i1.rev])));
  await p.keyboard.press('Escape');
  await p.click('#toast button:text-is("Undo")');
  await p.waitForTimeout(600);
  console.log(
    'undone',
    JSON.stringify(
      await p.evaluate(() => [
        (__store.topics.t1.model.fields.framework || []).map((f) => f.id),
        __store.items.i1.f,
        Object.keys(__store.items.i1.props),
      ]),
    ),
  );
  await p.click('button:text-is("Data model")');
  await p.waitForTimeout(200);
  await p.click('dialog tr:has-text("Frameworks") button:has-text("Fields")');
  await p.waitForTimeout(200);
  await p.click('dialog tr:has-text("pages") button:text-is("Make a field")');
  await p.waitForTimeout(700);
  await p.keyboard.press('Escape');
  // table columns
  await p.evaluate(() => {
    const S = __store;
    S.containers = { k1: { topic: 't1', name: 'All items', kind: 'table', filter: {} } };
    S.pages = { p1: { topic: 't1', name: 'Summary', containers: ['k1'], at: 1 } };
    ['containers', 'pages'].forEach(__emit);
  });
  await p.goto('file://' + OUT + '/index.html#pages');
  // wait for the row itself: a fixed pause raced the first render on a busy CI runner
  await p.waitForSelector('.tview tr:has-text("NIST CSF") td');
  console.log('heads', JSON.stringify(await p.$$eval('.tview th', (x) => x.map((t) => t.textContent))));
  console.log(
    'cells',
    JSON.stringify(await p.$$eval('.tview tr:has-text("NIST CSF") td', (x) => x.map((t) => t.textContent))),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
