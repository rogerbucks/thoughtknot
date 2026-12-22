// spec/48 smart templates: each one is made of ordinary notes, links and groups. Its meaning follows where notes sit.
// Table and Document read it. Picked boxes save as a template, and private or held-back content stays where it is.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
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
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store;
    S.topics.t8 = { name: 'Other subject', createdAt: 8 };
    S.topics.t9 = { name: 'Client work', client: 'Acme', createdAt: 9 };
    S.containers = { c0: { topic: 't1', name: 'Ideas', kind: 'board', filter: {} } };
    S.boardels = { a: { topic: 't1', type: 'note', container: 'c0', text: 'Already here', x: 40, y: 40 } };
    S.layout = {};
    S.pages = { p1: { topic: 't1', name: 'Ideas', containers: ['c0'], at: 1 } };
    ['topics', 'containers', 'boardels', 'layout', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="a"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  await settle(p);
  const count = () =>
    p.evaluate(() => {
      const n = {};
      Object.values(__store.boardels).forEach((e) => (n[e.type] = (n[e.type] || 0) + 1));
      return ['note', 'group', 'link'].map((t) => t + ' ' + (n[t] || 0)).join(', ');
    });
  const top = (title) =>
    p.evaluate(
      (t) =>
        Object.keys(__store.boardels).find((k) => {
          const e = __store.boardels[k];
          return e.smart && e.smart.k && e.label === t;
        }),
      title,
    );
  const read = (id) =>
    p.evaluate((x) => {
      const r = __smart.read(x);
      return [r.cols.join(' / ')].concat(r.rows.map((y) => y.cells.join(' / '))).join(' | ');
    }, id);
  const idOf = (text) =>
    p.evaluate((t) => Object.keys(__store.boardels).find((k) => __store.boardels[k].text === t), text);
  const type = async (from, to) => {
    const id = await idOf(from);
    await p.evaluate(
      ([i, t]) => {
        __store.boardels[i].text = t;
        __emit('boardels');
      },
      [id, to],
    );
    await settle(p);
    return id;
  };

  // 1. the gallery, from Tools
  console.log('before', await count());
  const gallery = async () => {
    await p.keyboard.press('Escape');
    await p.click('#tkDockTools');
    await p.click('#tkStrip [data-tool="template"]');
    await p.waitForSelector('dialog[open] .sm-card');
  };
  await gallery();
  console.log('gallery', (await p.$$eval('.sm-card b', (l) => l.map((x) => x.textContent))).join(', '));
  await p.click('.sm-card:has-text("2x2")');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.smart && e.smart.k === 'm2'));
  await settle(p);
  console.log('2x2', await count());
  const m2 = await top('Effort and impact');
  console.log(
    'clear of the old note',
    await p.evaluate((id) => {
      const r = (x) => document.querySelector('#view .drag[data-id="' + x + '"] rect').getBoundingClientRect();
      const g = r(id),
        n = r('a');
      return g.left >= n.right || g.top >= n.bottom || g.right <= n.left || g.bottom <= n.top;
    }, m2),
  );
  console.log('starters say nothing', await read(m2));

  // 2. meaning follows place
  const idea = await type('Low effort, high impact', 'Reuse the login page');
  console.log('read', await read(m2));
  await p.evaluate((id) => {
    const E = Object.values(__store.boardels),
      zone = (l) => E.find((e) => e.type === 'group' && e.label === l);
    zone('Quick wins').members = [];
    zone('Big bets').members.push(id);
    __emit('boardels');
  }, idea);
  await settle(p);
  console.log('moved', await read(m2));

  // 3. the next step: in its part, linked, one Undo
  await gallery();
  await p.click('.sm-card:has-text("Cause and effect")');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.smart && e.smart.k === 'cause'));
  await settle(p);
  const cause = await top('Cause and effect');
  await type('What went wrong?', 'Reports are late');
  await type('Which step failed?', 'Three sign-offs');
  const was = await count();
  const zone = await p.evaluate(() =>
    Object.keys(__store.boardels).find((k) => __store.boardels[k].label === 'Process'),
  );
  await p.$eval('.sm-add[data-sm="' + zone + '"]', (e) => e.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await p.waitForFunction(() => document.activeElement && document.activeElement.classList.contains('inl'));
  await p.keyboard.type('No cover on leave');
  await p.keyboard.press('Control+Enter');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.text === 'No cover on leave'));
  await settle(p);
  console.log('cause', await read(cause));
  console.log('counts', was, 'then', await count());

  // a real drag: the note takes the part's meaning, and the emptied part stays
  const drag = async (id, zone) => {
    const at = (sel, fx, fy) =>
      p.evaluate(
        ([q, x, y]) => {
          const e = document.querySelector(q);
          e.scrollIntoView({ block: 'center', inline: 'center' });
          const r = e.getBoundingClientRect();
          return { x: r.left + r.width * x, y: r.top + r.height * y };
        },
        [sel, fx, fy],
      );
    await at('#view .drag[data-id="' + zone + '"] > rect', 0.5, 0.5);
    await settle(p);
    const to = await p.$eval('#view .drag[data-id="' + zone + '"] > rect', (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.left + r.width * 0.55, y: r.top + r.height * 0.6 };
    });
    const from = await p.$eval('#view .drag[data-id="' + id + '"] > rect', (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await p.mouse.move(from.x, from.y);
    await p.mouse.down();
    await p.mouse.move(from.x + 12, from.y + 12);
    await p.mouse.move(to.x, to.y, { steps: 4 });
    await p.mouse.up();
  };
  const groupId = (l) =>
    p.evaluate((x) => Object.keys(__store.boardels).find((k) => __store.boardels[k].label === x), l);
  await p.keyboard.press('Escape');
  const who = await type('Who was involved?', 'New staff');
  const people = await groupId('People');
  await drag(who, zone);
  await p.waitForFunction(([z, i]) => __store.boardels[z].members.includes(i), [zone, who]);
  await settle(p);
  console.log('dragged', await read(cause));
  console.log(
    'emptied part stays',
    await p.evaluate(
      (z) => __store.boardels[z].members.length + ' ' + !!document.querySelector('#view .drag[data-id="' + z + '"]'),
      people,
    ),
  );

  // 4. a tree reads its answers, also for a branch linked by hand
  await gallery();
  await p.click('.sm-card:has-text("Decision tree")');
  await p.waitForFunction(() => Object.values(__store.boardels).some((e) => e.smart && e.smart.k === 'tree'));
  await settle(p);
  const tree = await top('Decision tree');
  await type('What is the question?', 'Is the data sensitive?');
  const yes = await type('What happens if yes?', 'Is it held here?');
  await type('What happens if no?', 'Use the public cloud');
  await p.evaluate((from) => {
    __store.boardels.hand = { topic: 't1', type: 'note', container: 'c0', text: 'Ask the owner', x: 2000, y: 2000 };
    __store.boardels.handl = { topic: 't1', type: 'link', container: 'c0', from, to: 'hand', label: 'No' };
    __emit('boardels');
  }, yes);
  await settle(p);
  console.log('tree', await read(tree));

  // 5. Document and Table
  await p.evaluate(() => __smart.show('p1', 'document'));
  await p.waitForSelector('.tk-doc h4');
  console.log('document', (await p.$$eval('.tk-doc h3, .tk-doc h4', (l) => l.map((x) => x.textContent))).join(', '));
  console.log('answers', (await p.$$eval('.tk-smbranch li', (l) => l.map((x) => x.textContent))).join(', '));
  await p.evaluate(() => __smart.show('p1', 'smart'));
  await p.waitForSelector('.tk-smart table');
  console.log('tables', (await p.$$eval('.tk-smart h2', (l) => l.map((x) => x.textContent))).join(', '));
  await p.evaluate(() => __smart.show('p1', 'whiteboard'));
  await p.waitForSelector('#view svg.board');

  // 6. an arrangement of one's own: saved, used again with its meaning, taken back
  const own = await p.evaluate((id) => __smart.save([id], { cid: 'c0', filter: {} }), tree);
  await p.waitForFunction((id) => __smart.own().some((t) => t.id === id), own);
  const n0 = await count();
  await gallery();
  console.log('yours', (await p.$$eval('.sm-own input', (l) => l.map((x) => x.value))).join(', '));
  await p.click('.sm-own button:has-text("Use")');
  await p.waitForFunction(
    () => Object.values(__store.boardels).filter((e) => e.smart && e.smart.k === 'tree').length === 2,
  );
  await settle(p);
  const copy = await p.evaluate(
    (t) => Object.keys(__store.boardels).find((k) => k !== t && (__store.boardels[k].smart || {}).k === 'tree'),
    tree,
  );
  console.log('used', n0, 'then', await count());
  console.log('copy', await read(copy));
  await p.evaluate(() => __elm.undo());
  await p.waitForFunction((id) => !__store.boardels[id], copy);
  console.log('undone', await count());

  // 7. what may be used where
  console.log(
    'where',
    await p.evaluate(() =>
      [
        ['t1', 't8'],
        ['t9', 't8'],
        ['t8', 't9'],
        ['t1', 'none'],
      ]
        .map((x) => x.join(' to ') + ': ' + (__smart.why(...x) || 'yes'))
        .join(' | '),
    ),
  );
  // a template that holds an Obsidian item is held back from sharing
  console.log('held before', await p.evaluate((id) => __smart.held(id), own));
  await p.evaluate(() => {
    __store.templates.vault = {
      topic: 't1',
      name: 'From the vault',
      what: 'element',
      recs: [{ k: 'items', id: 'v1', d: { topic: 't1', kind: 'term', name: 'Kept inside', obsidian: { at: 1 } } }],
    };
    __emit('templates');
  });
  await p.waitForFunction(() => __smart.own().some((t) => t.id === 'vault'));
  console.log('held from the vault', await p.evaluate(() => __smart.held('vault')));
  // so is a copy of a note that points at one, and a clearance does not travel
  await p.evaluate(() => {
    __store.items.v2 = {
      topic: 't1',
      kind: 'term',
      ref: 'T90',
      name: 'Cleared',
      obsidian: { at: 1, shareOk: { by: 'u1' } },
    };
    __store.items.v3 = { topic: 't1', kind: 'term', ref: 'T91', name: 'Held', obsidian: { at: 1 } };
    __store.boardels.vn = { topic: 't1', type: 'note', container: 'c0', text: 'About it', x: 9, y: 9, itemIds: ['v3'] };
    ['items', 'boardels'].forEach(__emit);
  });
  await p.waitForFunction(() => !!__elm.of('vn') && !!__elm.of('v2'));
  console.log(
    'taken along',
    await p.evaluate(() =>
      ['v2', 'vn']
        .map(
          (id) =>
            id + ' marked ' + !!__smart.rec(id).obsidian + ', cleared ' + !!(__smart.rec(id).obsidian || {}).shareOk,
        )
        .join(', '),
    ),
  );
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
