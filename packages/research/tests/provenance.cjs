const OUT = require('./pw.cjs').out;
const { chromium, settle, setDetails, setWords } = require('./pw.cjs');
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
  const log = (id) =>
    p.evaluate((id) => {
      const d = (__store.provenance || {})[id];
      return d
        ? {
            n: (d.entries || []).length,
            open: d.open,
            last:
              (d.entries || []).slice(-1).map((e) => [
                e.by,
                e.src,
                e.act,
                Object.keys(e.f || {})
                  .sort()
                  .join('+'),
                e.gone || false,
              ])[0] || null,
            signed: (d.signed || []).map((s) => [
              s.by,
              s.how,
              s.summary.changes,
              s.summary.agents.join('+'),
              s.summary.urls.join('+'),
              s.summary.ai,
              s.summary.created && s.summary.created.by,
            ]),
          }
        : null;
    }, id);
  await p.goto('file://' + OUT + '/index.html#data');
  await settle(p);
  // a person's edit
  await p.click('tr:has-text("NIST CSF") button:text-is("Edit")');
  await setDetails(p, { owner: 'NIST', version: '2.0' });
  await p.keyboard.press('Escape');
  console.log('edit', JSON.stringify(await log('items~i1')));
  await p.click('tr:has-text("NIST CSF") button:has-text("History")');
  await settle(p);
  console.log(
    'panel',
    JSON.stringify((await p.textContent('dialog')).replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/g, 'WHEN').slice(0, 260)),
  );
  await p.keyboard.press('Escape');
  // Claude's tool writes are marked AI and name the tool
  await p.goto('file://' + OUT + '/index.html#claude');
  await settle(p);
  await p.evaluate(() => {
    window.__lastReply = '';
  });
  await p.fill('#chatIn', 'model check');
  await p.click('#chatSend');
  await p.waitForFunction(() => window.__lastReply, null, { timeout: 8000 }).catch(() => {});
  await settle(p);
  const ai = await p.evaluate(() =>
    Object.values(__store.provenance || {})
      .filter((d) => (d.entries || []).some((e) => e.src === 'ai'))
      .map((d) => [d.c, d.entries[0].by, d.entries[0].act])
      .sort(),
  );
  console.log('ai', JSON.stringify(ai));
  // the list of changes waiting for sign-off
  await p.goto('file://' + OUT + '/index.html#data');
  await settle(p);
  console.log('to sign off', await p.textContent('button:has-text("Changes to sign off")'));
  // Confirm by a person signs off and condenses
  await p.click('tr:has-text("NIST CSF") button:text-is("Confirm")');
  await settle(p);
  await p.fill('#f_asOf', '2024-02-26');
  await p.fill('#f_url', 'https://www.nist.gov/cyberframework');
  await p.check('#f_ok');
  await p.click('dialog button[type=submit]');
  await settle(p);
  if (await p.isVisible('dialog .ferr')) console.log('confirm error', await p.textContent('dialog .ferr'));
  console.log(
    'confirmed',
    JSON.stringify(await log('items~i1')),
    'verifiedBy',
    await p.evaluate(() => __store.items.i1.verifiedBy),
  );
  // a later edit starts a new log; Sign off in History condenses again and keeps the earlier summary's agents
  await p.click('tr:has-text("NIST CSF") button:text-is("Edit")');
  await setWords(p, ['NIST CSF', 'Checked again.']);
  await p.keyboard.press('Escape');
  console.log('after edit', JSON.stringify(await log('items~i1')));
  await p.click('tr:has-text("NIST CSF") button:has-text("History")');
  await settle(p);
  await p.click('dialog button:text-is("Sign off")');
  await settle(p);
  console.log('signed', JSON.stringify(await log('items~i1')));
  await p.keyboard.press('Escape');
  // runOps writes (a data-source import) are logged with the import activity and source
  await p.goto('file://' + OUT + '/index.html#feeds');
  await settle(p);
  await p.click('button:text-is("Add a data source")');
  await p.fill('#f_name', 'Vault');
  await p.selectOption('#f_kind', 'term');
  await p.fill('#f_folders', 'Research');
  await p.click('dialog button[type=submit]');
  await settle(p);
  const [fc] = await Promise.all([
    p.waitForEvent('filechooser'),
    p.click('tr:has-text("Vault") button:text-is("Choose folder and import")'),
  ]);
  await fc.setFiles(path.join(__dirname, 'fixtures', 'MyVault'));
  // the import reads the files after settle can see no pending work: wait for both items to be logged
  await p.waitForFunction(
    () =>
      Object.values(__store.provenance).filter((d) => d.c === 'items' && d.entries.some((e) => /^Import/.test(e.act)))
        .length >= 2,
  );
  await settle(p);
  console.log(
    'import',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.provenance)
          .filter((d) => d.c === 'items' && d.entries.some((e) => /^Import/.test(e.act)))
          .map((d) => [d.entries[0].act, d.entries[0].urls.length > 0, Object.keys(d.entries[0].f).includes('name')]),
      ),
    ),
  );
  // a delete leaves a tombstone
  const iso = await p.evaluate(() => Object.keys(__store.items).find((k) => __store.items[k].name === 'ISO/IEC 27001'));
  await p.click('#toast button:text-is("Undo")').catch(() => {});
  await settle(p);
  console.log('undo logged', JSON.stringify(await log('items~' + iso)));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
