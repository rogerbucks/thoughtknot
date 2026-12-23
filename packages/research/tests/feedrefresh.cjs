// Refreshing a data source (spec/07). Refresh runs a source again. An automatic refresh is off until a person turns it on
// for a source. It adds what is new and never changes a confirmed or edited record. It never brings a deleted one back,
// and it writes nothing when there is no news. In the desktop app a vault is read again with no picker.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
/* the desktop app's file calls over a small disk in memory */
const desktop = () => {
  const disk = (window.__disk = {
    'Vault/Glossary/Alpha.md': 'First words for alpha.',
    'Vault/Glossary/Beta.md': 'First words for beta.',
    'Vault/Glossary/Gamma.md': 'First words for gamma.',
  });
  const norm = (p) => String(p).replace(/^~\//, '').replace(/\/+$/, '');
  window.__desktop = {
    permissions: { state: () => Promise.resolve(window.__may || 'granted') },
    fs: {
      readFile: (p) => (norm(p) in disk ? Promise.resolve(disk[norm(p)]) : Promise.reject(new Error('ENOENT: ' + p))),
      readdir: (p) => {
        const n = norm(p) + '/',
          seen = {};
        Object.keys(disk).forEach((k) => {
          if (!k.startsWith(n)) return;
          const rest = k.slice(n.length).split('/');
          seen[rest[0]] = { name: rest[0], isFile: rest.length === 1, isDirectory: rest.length > 1 };
        });
        return Promise.resolve(Object.values(seen));
      },
    },
  };
  localStorage.setItem('rb.vaultPath.t1', '~/Vault');
};
(async () => {
  const page = fs.readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8');
  fs.writeFileSync(OUT + '/index.html', page.replace('<script>', '<script src="mock.js"></script><script>'));
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(desktop);
  await p.goto('file://' + OUT + '/index.html#feeds');
  await p.waitForFunction(() => window.__store && window.__emit && window.__feeda);
  await p.evaluate(() => {
    const feed = (o) =>
      Object.assign({ topic: 't1', kind: 'term', refresh: 'manual', filters: {}, config: {}, createdAt: 1 }, o);
    __store.feeds = {
      v: feed({ name: 'My vault', type: 'obsidian', config: { vault: 'Vault' }, filters: { folders: ['Glossary'] } }),
      w: feed({ name: 'A page', type: 'web', config: { urls: ['https://a.example/x'], ask: 'terms' }, createdAt: 2 }),
    };
    window.__asked = 0;
    window.__terms = ['Delta'];
    window.__answers = [
      [
        'Pick out terms from this page',
        () => {
          window.__asked++;
          return JSON.stringify({
            items: window.__terms.map((n) => ({
              kind: 'term',
              name: n,
              definition: 'Said ' + window.__asked + ' times.',
            })),
          });
        },
      ],
    ];
    __emit('feeds');
  });
  const row = (n) => 'tr:has-text("' + n + '")';
  await p.waitForSelector(row('My vault') + ' button:text-is("Run")');
  const items = () =>
    p.evaluate(() =>
      Object.values(__store.items)
        .filter((i) => i.fromFeed)
        .map((i) => i.name + ' (' + i.definition + ', ' + i.status + ')')
        .sort()
        .join(' | '),
    );
  const press = async (n, label) => {
    const id = n === 'A page' ? 'w' : 'v',
      was = await p.evaluate((id) => __store.feeds[id].lastRun || 0, id);
    await p.click(row(n) + ' button:text-is("' + label + '")');
    await p.waitForFunction(([id, was]) => (__store.feeds[id].lastRun || 0) > was, [id, was]);
    await p.waitForSelector(row(n) + ' button:text-is("Refresh"):enabled');
    await settle(p);
  };
  // 1. the first run is the person's own; the vault needs no picker here
  await press('My vault', 'Run');
  await press('A page', 'Run');
  console.log('first', await items());
  const picks = () => p.$$eval('.feedauto select', (x) => x.map((s) => s.selectedOptions[0].textContent).join(', '));
  console.log('automatic', await picks());
  // time passes: an hour goes by for this page's clock
  const later = () =>
    p.evaluate(() => {
      const real = Date.now;
      const add = (window.__add = (window.__add || 0) + 61 * 60000);
      window.__now = window.__now || real;
      Date.now = () => window.__now() + add;
    });
  const tick = async () => {
    await p.evaluate(() => __feeda.tick());
    await settle(p);
  };
  // 2. off means off
  await p.evaluate(() => {
    __disk['Vault/Glossary/Epsilon.md'] = 'First words for epsilon.';
    __terms.push('Zeta');
  });
  await later();
  await tick();
  console.log('off: asked Claude', await p.evaluate(() => __asked), 'things', (await items()).split(' | ').length);
  // 3. on: new ones come in. Confirmed, edited and deleted ones are left alone
  await p.evaluate(() => {
    const by = (n) => Object.values(__store.items).find((i) => i.name === n),
      key = (n) => Object.keys(__store.items).find((k) => __store.items[k].name === n);
    Object.assign(by('Alpha'), { status: 'official', rev: by('Alpha').rev + 1 });
    delete __store.items[key('Gamma')];
    __disk['Vault/Glossary/Alpha.md'] = 'New words for alpha.';
    __disk['Vault/Glossary/Beta.md'] = 'New words for beta.';
    __emit('items');
  });
  await settle(p);
  for (const n of ['My vault', 'A page']) await p.selectOption(row(n) + ' .feedauto select', { label: 'Every hour' });
  await settle(p);
  await tick();
  console.log('on', await items());
  console.log(
    'says',
    await p.$$eval('.feedauto', (x) =>
      x.map((e) => e.lastChild.textContent.replace(/^.*?M: |^.*\d: /, '')).join(' | '),
    ),
  );
  // 4. too soon: nothing runs. Later with no news: nothing is written
  const asked = await p.evaluate(() => __asked);
  await tick();
  console.log('too soon: asked again', (await p.evaluate(() => __asked)) - asked);
  const shot = () => p.evaluate(() => JSON.stringify([__store.items, __store.feeds]));
  const was = await shot();
  await later();
  await tick();
  console.log('no news: asked', (await p.evaluate(() => __asked)) - asked, 'data unchanged', was === (await shot()));
  // 5. undo is kept: what the person undid does not come back by itself
  await p.evaluate(() => (__disk['Vault/Glossary/Eta.md'] = 'First words for eta.'));
  await later();
  await tick();
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => !Object.values(__store.items).some((i) => i.name === 'Eta'));
  await settle(p);
  await later();
  await tick();
  console.log('undone stays away', !/Eta/.test(await items()));
  // 6. the person's own Refresh takes the new words, and they are not checked
  await press('My vault', 'Refresh');
  console.log('refresh', await items());
  // 7. without the right to read files, the picker is offered
  await p.evaluate(() => (window.__may = 'prompt'));
  await tick();
  await p.waitForSelector(row('My vault') + ' button:text-is("Choose folder and import")');
  console.log('no access', await p.textContent(row('My vault') + ' button.primary'));
  console.log(errs.length ? 'ERR ' + errs.join(' | ') : 'no page errors.');
  await b.close();
})();
