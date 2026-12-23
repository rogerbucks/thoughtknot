// Obsidian sync in place (spec/19): in the installed desktop app, the workspace syncs with a vault folder on disk, with
// no zip. A fake disk stands in for the person's vault. Sync reads the vault's changes first, then writes notes back.
// It never writes over a note with a clash to choose, nor a note that is not ThoughtKnot's.
// Run by tests/run-scenarios.mjs; prints what tests/expected/vaultfolder.txt holds.
const OUT = require('./pw.cjs').out;
const { chromium, settle } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path');

/* The desktop app's file calls over an in-memory disk, as the installed app's full access gives them. */
function fakeDesktop(state) {
  const disk = (window.__disk = {});
  const norm = (p) => String(p).replace(/^~\//, '/disk/').replace(/\/+$/, '');
  const err = (code) => Promise.reject(new Error(code + ': ' + 'fake disk'));
  window.__writes = 0;
  window.__desktop = {
    permissions: { state: () => Promise.resolve(state), manage: () => Promise.resolve() },
    fs: {
      readFile: (p) => (norm(p) in disk ? Promise.resolve(disk[norm(p)]) : err('ENOENT')),
      writeFile: (p, d) => {
        window.__writes++;
        disk[norm(p)] = String(d);
        return Promise.resolve();
      },
      exists: (p) => {
        const n = norm(p);
        return Promise.resolve(n in disk || Object.keys(disk).some((k) => k.startsWith(n + '/')));
      },
      mkdir: () => Promise.resolve(),
      rename: (a, b) => {
        if (!(norm(a) in disk)) return err('ENOENT');
        disk[norm(b)] = disk[norm(a)];
        delete disk[norm(a)];
        return Promise.resolve();
      },
      readdir: (p) => {
        const n = norm(p) + '/',
          seen = {};
        Object.keys(disk).forEach((k) => {
          if (!k.startsWith(n)) return;
          const rest = k.slice(n.length).split('/');
          seen[rest[0]] = seen[rest[0]] || {
            name: rest[0],
            isFile: rest.length === 1,
            isDirectory: rest.length > 1,
            isSymbolicLink: (window.__links || []).includes(n + rest[0]),
          };
        });
        return Object.keys(seen).length ? Promise.resolve(Object.values(seen)) : err('ENOENT');
      },
    },
  };
}

(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const open = async (state) => {
    const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    if (state) await p.addInitScript(fakeDesktop, state);
    await p.goto('file://' + OUT + '/index.html#feeds');
    await settle(p);
    return p;
  };
  const section = 'section:has(h2:text-is("Sync with your vault folder"))';

  // In a browser, the section says where it works and offers the zip instead.
  const web = await open(null);
  console.log('browser', await web.textContent(section + ' p.small'));
  await web.close();

  // In the desktop app without full access, it says what to allow.
  const denied = await open('denied');
  console.log('denied', await denied.textContent(section + ' p.small'));
  await denied.close();

  const p = await open('granted');
  await p.evaluate(() => {
    const S = __store;
    S.items.i2 = {
      topic: 't1',
      kind: 'framework',
      name: 'Zero trust',
      definition: 'Trust nothing by default.',
      status: 'not checked',
    };
    S.items.i3 = {
      topic: 't1',
      kind: 'framework',
      name: 'Access control',
      definition: 'Limit who uses what.',
      status: 'not checked',
    };
    __emit('items');
  });
  await settle(p);
  const files = () => p.evaluate(() => Object.keys(window.__disk).sort());
  const disk = (re) =>
    p.evaluate((r) => {
      const k = Object.keys(window.__disk).find((x) => new RegExp(r).test(x));
      return k ? window.__disk[k] : null;
    }, re);
  const defs = () =>
    p.evaluate(() =>
      Object.values(__store.items)
        .map((i) => [i.name, i.definition || null, i.vault ? !!i.vault.hash : false])
        .sort(),
    );

  // A path that leaves the home folder is refused before anything is written.
  await p.fill('#vfPath', '~/../etc');
  await p.click(section + ' button:text-is("Sync now")');
  await settle(p);
  console.log('bad path', await p.textContent(section + ' p.small'), 'writes', await p.evaluate(() => window.__writes));

  // First sync: one note per item, and the board note, straight into the vault's ThoughtKnot folder.
  await p.fill('#vfPath', '~/Vault');
  await p.click(section + ' button:text-is("Sync now")');
  await settle(p);
  console.log('first', await p.textContent(section + ' p.small'));
  console.log('files', JSON.stringify(await files()));
  console.log(
    'no temp files',
    (await files()).every((f) => !f.endsWith('.tk-tmp')),
  );
  console.log('remembered', JSON.stringify(await defs()));

  // Obsidian edits two notes. The app edits one of them too, and a third item.
  await p.evaluate(() => {
    const d = window.__disk;
    const k = (s) => Object.keys(d).find((x) => x.includes(s));
    d[k('Zero trust')] = d[k('Zero trust')].replace('Trust nothing by default.', 'Verify every request.');
    d[k('Access control')] = d[k('Access control')].replace('Limit who uses what.', 'Who may use what.');
    __store.items.i3.definition = 'Limit access to systems.';
    __store.items.i3.updatedAt = 50;
    __store.items.i1.definition = 'A cyber security framework.';
    __store.items.i1.updatedAt = 50;
    __emit('items');
    // a note of the person's own in the ThoughtKnot folder stays as it is
    d['/disk/Vault/ThoughtKnot/Test topic/My own note.md'] = '# Mine\n';
  });
  await settle(p);
  await p.click(section + ' button:text-is("Sync now")');
  await settle(p);
  console.log('second', await p.textContent(section + ' p.small'));
  console.log('items', JSON.stringify(await defs()));
  console.log('clashes', await p.locator('tr:has(button:text-is("Keep the app\'s"))').count());
  console.log('zero trust note', (await disk('Zero trust')).includes('Verify every request.'));
  console.log('nist note', (await disk('NIST CSF')).includes('A cyber security framework.'));
  console.log('clash note kept', (await disk('Access control')).includes('Who may use what.'));
  console.log('own note', JSON.stringify(await disk('My own note')));

  // The person keeps the app's definition; the next sync writes it to the vault.
  await p.click('tr:has-text("Access control") button:text-is("Keep the app\'s")');
  await settle(p);
  await p.click(section + ' button:text-is("Sync now")');
  await settle(p);
  console.log('third', await p.textContent(section + ' p.small'));
  console.log('settled note', (await disk('Access control')).includes('Limit access to systems.'));

  // Nothing changed: a sync writes nothing.
  const before = await p.evaluate(() => window.__writes);
  await p.click(section + ' button:text-is("Sync now")');
  await settle(p);
  console.log(
    'again',
    await p.textContent(section + ' p.small'),
    'writes',
    (await p.evaluate(() => window.__writes)) - before,
  );
  // A folder in the vault that is a link could lead outside it: nothing is written through it.
  await p.evaluate(() => {
    window.__links = ['/disk/Vault/ThoughtKnot/Test topic/Frameworks and sources'];
    __store.items.i4 = {
      topic: 't1',
      kind: 'framework',
      name: 'Least privilege',
      definition: 'Only what is needed.',
      status: 'not checked',
    };
    __emit('items');
  });
  await settle(p);
  const linked = await p.evaluate(() => window.__writes);
  await p.click(section + ' button:text-is("Sync now")');
  await settle(p);
  console.log(
    'linked folder',
    await p.textContent(section + ' p.small'),
    'writes',
    (await p.evaluate(() => window.__writes)) - linked,
    'new note',
    (await disk('Least privilege')) === null,
  );
  console.log('path kept', await p.evaluate(() => localStorage.getItem('rb.vaultPath.t1')));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
