// Two-way sync with an Obsidian vault (spec/19). It writes the workspace as a zip of notes and edits them as Obsidian
// would. Then it reads them back and settles a clash. Run by test/app.test.js; prints what tests/expected/vaultsync.txt holds.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');

/** The files of a stored zip, as the app writes it (no compression). */
function unzip(buf) {
  const files = {};
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const size = buf.readUInt32LE(at + 18),
      nl = buf.readUInt16LE(at + 26),
      xl = buf.readUInt16LE(at + 28);
    const name = buf.slice(at + 30, at + 30 + nl).toString('utf8');
    files[name] = buf.slice(at + 30 + nl + xl, at + 30 + nl + xl + size).toString('utf8');
    at += 30 + nl + xl + size;
  }
  return files;
}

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
  const chooseFolder = async (button, dir) => {
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click(button)]);
    await fc.setFiles(dir);
    await p.waitForTimeout(800);
  };
  const items = () =>
    p.evaluate(() =>
      Object.values(__store.items)
        .map((i) => [i.name, i.status, i.owner, i.definition, JSON.stringify(i.props || {})])
        .sort(),
    );

  // A workspace with two items, from the fixture vault.
  await p.goto('file://' + OUT + '/index.html#feeds');
  await p.waitForTimeout(500);
  await p.click('button:text-is("Add a data source")');
  await p.fill('#f_name', 'Vault');
  await p.fill('#f_folders', 'Research, Glossary');
  await p.fill('#f_tags', 'standard, term');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);
  await chooseFolder(
    'tr:has-text("Vault") button:text-is("Choose folder and import")',
    path.join(__dirname, 'fixtures', 'MyVault'),
  );
  console.log('section', await p.isVisible('h2:text-is("Two-way sync with Obsidian")'));

  // The person confirms the standard, so it is official.
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(300);
  await p.click('tr:has-text("ISO/IEC 27001") button:text-is("Confirm")');
  await p.fill('#f_asOf', '2026-12-01');
  await p.check('#f_ok');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);

  // Write: one zip, one note per item.
  await p.goto('file://' + OUT + '/index.html#feeds');
  await p.waitForTimeout(300);
  await p.click('button:text-is("Write to Obsidian (.zip)")');
  await p.waitForTimeout(600);
  const saved = await p.evaluate(() => __saved[__saved.length - 1]);
  const zip = unzip(Buffer.from(saved.data.split(',').map(Number)));
  console.log('zip', saved.filename, JSON.stringify(Object.keys(zip).sort()));
  const iso = Object.keys(zip).find((k) => k.includes('ISO')),
    ac = Object.keys(zip).find((k) => k.includes('Access'));
  console.log(
    'note',
    JSON.stringify(zip[iso].replace(/"tk-(id|workspace)": "[^"]*"|tk-(id|workspace): "[^"]*"/g, '$1')),
  );
  // The board note: the workspace's boards with their layout, for Claude chat. The vault is the owner's own, so items
  // from Obsidian stay in it.
  const board = zip[Object.keys(zip).find((k) => k.endsWith(' board.md'))] || '';
  console.log(
    'board note',
    JSON.stringify(board.split('\n---\n')[0].replace(/tk-made: .*/, 'tk-made: DATE')),
    board.includes('· BOARD'),
    board.includes('ISO/IEC 27001'),
    board.includes('Left out'),
  );
  console.log(
    'remembered',
    await p.evaluate(() => Object.values(__store.items).filter((i) => i.vault && i.vault.hash).length),
  );

  // Obsidian edits: the owner of the standard, a new property and a definition; the app edits the same definition.
  const vault = fs.mkdtempSync(path.join(OUT, 'vault-'));
  for (const [name, text] of Object.entries(zip)) {
    fs.mkdirSync(path.join(vault, path.dirname(name)), { recursive: true });
    fs.writeFileSync(path.join(vault, name), text);
  }
  fs.writeFileSync(
    path.join(vault, iso),
    zip[iso].replace('owner: "ISO"', 'owner: ISO/IEC JTC 1').replace(/\n---\n/, '\nreview: 2027\n---\n'),
  );
  fs.writeFileSync(
    path.join(vault, ac),
    zip[ac].replace('Limiting who can use what.', 'Who may use what, and how.') +
      '\n## Links\n\n- depends on [[NIST CSF]]\n',
  );
  fs.writeFileSync(path.join(vault, 'ThoughtKnot', 'New idea.md'), 'A plain note with no id.\n');
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForTimeout(300);
  await p.click('tr:has-text("Access control") button:text-is("Edit")');
  await p.fill('#f_definition', 'Limiting who can use which systems.');
  await p.click('dialog button[type=submit]');
  await p.waitForTimeout(400);

  // Read: the vault-only edits come in, the official standard needs Confirm again, the definition is a clash.
  await p.goto('file://' + OUT + '/index.html#feeds');
  await p.waitForTimeout(300);
  await chooseFolder('button:text-is("Read changes from the vault")', vault);
  console.log('items', JSON.stringify(await items()));
  console.log('result', await p.textContent('section:has(h2:text-is("Two-way sync with Obsidian")) p.small'));
  console.log(
    'clashes',
    JSON.stringify(
      await p.$$eval('section:has(h3:has-text("Clashes")) tbody tr', (r) =>
        r.map((x) => x.innerText.split('\t').slice(0, 4)),
      ),
    ),
  );
  console.log(
    'links',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.relations)
          .filter((r) => r.by === 'vault')
          .map((r) => [__store.items[r.from].name, r.label, __store.items[r.to].name, r.status]),
      ),
    ),
  );
  console.log('undo offered', await p.isVisible('#toast button:text-is("Undo")'));

  // Reading the same vault again brings nothing new, and keeps the clash.
  await chooseFolder('button:text-is("Read changes from the vault")', vault);
  console.log('again', await p.textContent('#toast'));

  // The person takes Obsidian's definition.
  await p.click('tr:has-text("Access control") button:text-is("Use Obsidian\'s")');
  await p.waitForTimeout(400);
  console.log('settled', JSON.stringify(await items()), await p.isVisible('h3:has-text("Clashes")'));

  // The owner's rule: what came from Obsidian stays inside until the owner clears it.
  const held = () =>
    p.$$eval('section:has(h2:text-is("From Obsidian: kept inside")) tbody tr b', (x) =>
      x.map((b) => b.textContent).sort(),
    );
  console.log('held', JSON.stringify(await held()));
  console.log(
    'provenance',
    JSON.stringify(
      await p.evaluate(() =>
        Object.values(__store.items)
          .filter((i) => i.obsidian)
          .map((i) => [i.name, i.obsidian.fields, i.obsidian.shareOk])
          .sort(),
      ),
    ),
  );
  const exportMd = async () => {
    await p.goto('file://' + OUT + '/index.html#overview');
    await p.waitForTimeout(300);
    await p.click('button:text-is("Export")');
    await p.click('dialog button:text-is("Markdown (.md)")');
    await p.waitForTimeout(400);
    await p.keyboard.press('Escape');
    const md = await p.evaluate(() => __saved[__saved.length - 1].data);
    return [
      md.includes('ISO/IEC 27001'),
      md.includes('Access control'),
      (/\d+ items? from Obsidian left out[^\n]*/.exec(md) || [''])[0],
    ];
  };
  console.log('export before', JSON.stringify(await exportMd()));
  await p.goto('file://' + OUT + '/index.html#feeds');
  await p.waitForTimeout(300);
  await p.click(
    'section:has(h2:text-is("From Obsidian: kept inside")) tr:has-text("Access control") button:text-is("Allow sharing")',
  );
  await p.waitForTimeout(400);
  console.log('held after clearing', JSON.stringify(await held()));
  console.log('export after', JSON.stringify(await exportMd()));
  await p.goto('file://' + OUT + '/index.html#feeds');
  await p.waitForTimeout(300);

  // A data source run over the vault merges ThoughtKnot's own notes instead of importing them again.
  await chooseFolder('tr:has-text("Vault") button:text-is("Choose folder and import")', vault);
  console.log('count', await p.evaluate(() => Object.keys(__store.items).length));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
