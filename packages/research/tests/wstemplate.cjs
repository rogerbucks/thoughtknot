// spec/36 workspace templates. A workspace saves as a template, and New workspace starts from it, from a page
// template, from a ready-made set or from nothing. The copy has new ids, keeps its links and its setup, holds no
// to-dos, and starts not checked. Undo takes the whole workspace away.
const { chromium, out: OUT, loaded } = require('./pw.cjs');
const fs = require('fs');
const seed = () => {
  const S = __store;
  const add = (c, o) => {
    S[c] = Object.assign(S[c] || {}, o);
    __emit(c);
  };
  add('topics', {
    w1: {
      name: 'Garden plan',
      createdAt: 5,
      rules: [{ id: 'r1', name: 'Cite it', text: 'Cite every claim.' }],
      reviewers: [],
      w5: { who: 'The gardeners' },
    },
  });
  add('items', {
    wi1: { topic: 'w1', kind: 'term', ref: 'T1', name: 'Soil', status: 'official', createdAt: 1 },
    wi2: { topic: 'w1', kind: 'term', ref: 'T2', name: 'Compost', status: 'official', createdAt: 2 },
  });
  add('relations', { wr1: { topic: 'w1', from: 'wi2', to: 'wi1', label: 'improves', status: 'official' } });
  add('containers', { wc1: { topic: 'w1', name: 'Beds', kind: 'board', filter: {} } });
  add('boardels', { wn1: { topic: 'w1', type: 'note', container: 'wc1', text: 'North bed', x: 10, y: 10 } });
  add('layout', { w1_wc1_wi1: { topic: 'w1', item: 'wi1', container: 'wc1', x: 200, y: 10 } });
  add('pages', {
    wp2: { topic: 'w1', name: 'Tools', parent: 'wp1', at: 1, containers: [] },
    wp1: { topic: 'w1', name: 'Layout', parent: '', at: 2, containers: ['wc1'] },
  });
  add('plans', { wpl1: { topic: 'w1', action: 'Buy seeds', stage: 'Next', pri: 'High' } });
  add('sources', { ws1: { topic: 'w1', ref: 'S1', title: 'A garden book' } });
};
/* what one workspace holds, by its name */
const holds = (name) => {
  const S = __store,
    id = Object.keys(S.topics).find((k) => S.topics[k].name === name);
  if (!id) return name + ': none';
  const of = (c) => Object.keys(S[c] || {}).filter((k) => S[c][k].topic === id),
    n = (c) => c + ' ' + of(c).length,
    its = of('items').map((k) => S.items[k]),
    rel = of('relations').map((k) => S.relations[k])[0];
  return [
    name + ':',
    ['pages', 'containers', 'boardels', 'items', 'layout', 'relations', 'plans', 'sources'].map(n).join(', '),
    '| elements',
    its.map((i) => i.ref + ' ' + i.name + ' ' + i.status).join(', ') || 'none',
    '| link',
    rel ? S.items[rel.from].name + ' ' + rel.label + ' ' + S.items[rel.to].name + ', ' + rel.status : 'none',
    '| rules',
    (S.topics[id].rules || []).map((r) => r.name).join(', ') || 'none',
    '| who',
    (S.topics[id].w5 || {}).who || 'none',
  ].join(' ');
};
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(seed);
  await p.waitForFunction(() => window.__wt && __wt.recs('w1').length === 8);
  const make = async (start, name) => {
    await p.evaluate(() => __wt.open());
    await p.waitForSelector('#dlg[open] #f_start');
    if (start) await p.selectOption('#f_start', { label: start });
    const about = await p.evaluate(
      () => document.querySelector('#f_start').closest('.fld').querySelector('small').textContent,
    );
    await p.fill('#f_name', name);
    await p.click('#dlg button:text-is("Create")');
    await p.waitForFunction(
      (n) => !document.querySelector('#dlg[open]') && Object.values(__store.topics).some((t) => t.name === n),
      name,
    );
    return about;
  };
  // 1. a workspace saves as a template, from its own form
  await p.evaluate(() => __wt.ask('w1'));
  await p.fill('#f_name', 'Any garden');
  await p.click('#dlg button:text-is("Save")');
  // the page itself holds it, not only the store
  await p.waitForFunction(() => __tpl.list('workspace').length === 1);
  console.log(
    'saved',
    await p.evaluate(() => {
      const t = Object.values(__store.templates)[0];
      return t.name + ', ' + t.recs.length + ' things, ' + [...new Set(t.recs.map((r) => r.k))].sort().join(' ');
    }),
  );
  // 2. New workspace offers it beside the ready-made ones
  await p.evaluate(() => __wt.open());
  await p.waitForSelector('#dlg[open] #f_start');
  console.log('offers', await p.$$eval('#f_start option', (os) => os.map((o) => o.textContent).join(' | ')));
  await p.keyboard.press('Escape');
  // 3. the new workspace has its own copy of everything, and opens on its first page
  console.log('about', await make('Yours: Any garden', 'Roof garden'));
  console.log(await p.evaluate(holds, 'Roof garden'));
  await p.waitForFunction(() => /North bed/.test(document.querySelector('#view').textContent));
  console.log('opened', await p.evaluate(() => __store.pages[location.hash.split('-p').pop()].name));
  console.log(
    'its own ids',
    await p.evaluate(() => {
      const t = Object.keys(__store.topics).find((k) => __store.topics[k].name === 'Roof garden');
      const pg = Object.values(__store.pages).filter((x) => x.topic === t);
      const top = pg.find((x) => !x.parent),
        sub = pg.find((x) => x.parent);
      return __store.pages[sub.parent] === top && __store.containers[top.containers[0]].topic === t;
    }),
  );
  console.log(await p.evaluate(holds, 'Garden plan'));
  // 4. one Undo takes the whole workspace away
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => !Object.values(__store.topics).some((t) => t.name === 'Roof garden'));
  console.log(
    'undone',
    await p.evaluate(() => {
      const left = ['pages', 'items', 'boardels', 'containers', 'relations', 'layout'].filter((c) =>
        Object.values(__store[c]).some((o) => !__store.topics[o.topic]),
      );
      return left.join(', ') || 'nothing left behind';
    }),
  );
  // 5. a ready-made start, with a Kanban for the work
  console.log('about', await make('Plan a project', 'Shed'));
  console.log(await p.evaluate(holds, 'Shed'));
  console.log(
    'pages',
    await p.evaluate(() => {
      const t = Object.keys(__store.topics).find((k) => __store.topics[k].name === 'Shed');
      return Object.values(__store.pages)
        .filter((x) => x.topic === t)
        .map((x) => x.name + ' (' + __store.containers[x.containers[0]].kind + ')')
        .join(', ');
    }),
  );
  // 6. nothing: an empty workspace, as before
  console.log('about', await make('', 'Blank'));
  console.log(await p.evaluate(holds, 'Blank'));
  // 7. a template can be renamed and removed, with Undo
  await p.evaluate(() => __wt.open());
  await p.click('#dlg button:has-text("Rename or remove")');
  await p.fill('.wtlist input', 'Small garden');
  await p.keyboard.press('Tab');
  await p.waitForFunction(() => __tpl.list('workspace')[0].name === 'Small garden');
  await p.click('.wtlist button:text-is("Remove")');
  await p.waitForFunction(() => !Object.keys(__store.templates).length);
  console.log('removed', await p.textContent('#toast span'));
  console.log(errs.length ? 'ERR ' + errs.join(' | ') : 'no page errors.');
  await b.close();
})();
