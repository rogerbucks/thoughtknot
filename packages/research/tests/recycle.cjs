// Recycle bin and version history. Versions on save, compare side by side and restore a version.
// Deletes kept in the bin as one batch, restore from the bin, delete for good, and deletes inside a journaled change.
const OUT = require('./pw.cjs').out;
const { chromium, loaded } = require('./pw.cjs');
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
  const vers = () =>
    p.evaluate(() =>
      Object.values(__store.versions || {})
        .filter((v) => v.key === 'items~i1')
        .sort((a, b) => a.rev - b.rev)
        .map((v) => [v.rev, v.act, (v.fields || []).join('+'), v.data.owner || '']),
    );
  const bin = () =>
    p.evaluate(() =>
      Object.values(__store.bin || {})
        .map((x) => [x.c, x.rid, x.label])
        .sort(),
    );
  const dlgText = async () => (await p.textContent('dialog')).replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/g, 'WHEN');
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    __store.items.i2 = { topic: 't1', kind: 'framework', name: 'ISO 27001', status: 'not checked', rev: 1 };
    __store.relations = { r1: { topic: 't1', from: 'i1', to: 'i2', label: 'maps to', status: 'not checked', rev: 1 } };
    ['items', 'relations'].forEach(__emit);
  });
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForSelector('tr:has-text("NIST CSF")');
  const edit = async (owner) => {
    await p.click('tr:has-text("NIST CSF") button:text-is("Edit")');
    await p.waitForSelector('#f_owner');
    await p.fill('#f_owner', owner);
    await p.click('dialog button[type=submit]');
    await p.waitForFunction((o) => (__store.items.i1 || {}).owner === o, owner);
    await p.waitForTimeout(150);
  };
  // two quick edits by the same person fold into one version, after the earlier version
  await edit('NIST');
  await edit('NIST, US');
  console.log('folded', JSON.stringify(await vers()));
  // with folding off, each edit is its own version
  await p.evaluate(() => {
    __ver.VER.join = 0;
  });
  await edit('National Institute');
  console.log('versions', JSON.stringify(await vers()));
  // the History dialog opens the version list; compare the two newest side by side
  await p.click('tr:has-text("NIST CSF") button:has-text("History")');
  await p.click('dialog button:text-is("Version history")');
  await p.waitForSelector('dialog .verlist');
  console.log('list', JSON.stringify((await dlgText()).slice(0, 330)));
  await p.click('dialog button:text-is("Compare picked")');
  await p.waitForSelector('dialog .vercell');
  console.log(
    'compare',
    JSON.stringify(
      await p.evaluate(() => ({
        rows: [...document.querySelectorAll('dialog tbody tr')].map((r) => r.firstChild.textContent),
        del: [...document.querySelectorAll('dialog .verdel')].map((x) => x.textContent.trim()).filter(Boolean),
        ins: [...document.querySelectorAll('dialog .verins')].map((x) => x.textContent.trim()).filter(Boolean),
      })),
    ),
  );
  // restore the older of the two: saved as a new version, with Undo
  await p.click('dialog button:has-text("Restore version")');
  await p.waitForFunction(() => (__store.items.i1 || {}).owner === 'NIST, US');
  await p.waitForTimeout(200);
  console.log('restored', await p.evaluate(() => __store.items.i1.owner), JSON.stringify((await vers()).slice(-1)));
  // delete the element: it and its relationship go to the bin as one batch
  await p.click('tr:has-text("NIST CSF") button:text-is("Delete")');
  await p.click('dialog button:text-is("Delete")');
  await p.waitForFunction(() => !__store.items.i1);
  await p.waitForTimeout(200);
  const batches = await p.evaluate(() => new Set(Object.values(__store.bin || {}).map((x) => x.batch)).size);
  console.log('bin', JSON.stringify(await bin()), 'batches', batches);
  // the Recycle bin view lists it and puts it back
  await p.goto('file://' + OUT + '/index.html#bin');
  await p.waitForSelector('.binrow');
  console.log(
    'view',
    JSON.stringify((await p.textContent('.binrow')).replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/g, 'WHEN')),
  );
  await p.click('.binrow button:text-is("Restore")');
  await p.waitForFunction(() => !!__store.items.i1 && !!__store.relations.r1);
  await p.waitForTimeout(200);
  console.log(
    'back',
    JSON.stringify(
      await p.evaluate(() => [
        __store.items.i1.owner,
        __store.relations.r1.label,
        Object.keys(__store.bin || {}).length,
      ]),
    ),
  );
  // delete again, then delete for good: the bin copy and the versions go
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForSelector('tr:has-text("NIST CSF")');
  await p.click('tr:has-text("NIST CSF") button:text-is("Delete")');
  await p.click('dialog button:text-is("Delete")');
  await p.waitForFunction(() => !__store.items.i1);
  await p.goto('file://' + OUT + '/index.html#bin');
  await p.waitForSelector('.binrow');
  await p.click('.binrow button:text-is("Delete for good")');
  await p.click('dialog button:text-is("Delete for good")');
  await p.waitForSelector('.empty');
  await p.waitForTimeout(300);
  console.log('gone', JSON.stringify(await bin()), JSON.stringify(await vers()));
  // a delete inside a journaled change keeps its copy in the same change; Undo removes the copy
  const j = await p.evaluate(async () => {
    const path = __ver.pPath('items') + '/i2';
    const data = Object.assign({}, __store.items.i2);
    const log = await __ver.runOps([{ del: path, undo: { set: path, data } }], 'Delete test');
    const kept = Object.values(__store.bin || {}).map((x) => [x.rid, x.label]);
    await __ver.undoOps(log);
    return { kept, back: !!__store.items.i2, left: Object.keys(__store.bin || {}).length };
  });
  console.log('journaled', JSON.stringify(j));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
