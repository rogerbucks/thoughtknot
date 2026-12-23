// spec/12 integrity rule 7: a rule about who may change what holds for a many-record change as it does for one save.
const { chromium, loaded, settle, out: OUT } = require('./pw.cjs');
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
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.waitForFunction(() => __subs.ready());
  await p.evaluate(() => {
    const S = __store;
    const step = { id: 's1', text: 'Step', part: '', state: 'open', evidence: '', by: 'you' };
    const use = { id: 'm1', item: 'i1', role: 'lens', page: '', by: 'you', addedAt: 1, steps: [step] };
    const probe = {
      id: 'p1',
      lens: 'time',
      type: 'question',
      quad: 'uu',
      text: 'What then?',
      state: 'new',
      by: 'claude',
    };
    Object.assign(S.topics.t1, { methods: [use], probes: [probe] });
    // u1 reads this vocabulary and may not change it
    const roles = { owners: ['u2'], editors: [], viewers: ['u1'] };
    S.topics.v1 = { name: 'Their words', vocab: { version: '1', roles } };
    S.topics.v2 = { name: 'Vault words', vocab: { version: '1' } };
    Object.assign(S.items, {
      c1: { topic: 'v1', kind: 'term', name: 'Risk', status: 'not checked' },
      c2: { topic: 'v2', kind: 'term', name: 'Risk', status: 'not checked' },
      th: { topic: 't1', kind: 'thesis', name: 'It works', verdict: { state: 'open', by: 'you', at: 1 } },
      ob: { topic: 't1', kind: 'term', name: 'From the vault', obsidian: { at: 1, fields: [] } },
      k1: { topic: 't1', kind: 'term', name: 'One', status: 'not checked' },
      k2: { topic: 't1', kind: 'term', name: 'Two', status: 'official', verifiedAt: '2026-12-01' },
    });
    // each is a kind of the other, which breaks a link rule
    S.relations = {
      r1: { topic: 't1', from: 'k1', to: 'k2', label: 'is a kind of', status: 'my link' },
      r2: { topic: 't1', from: 'k2', to: 'k1', label: 'is a kind of', status: 'my link' },
    };
    S.outputs = { o1: { topic: 't1', title: 'Report', builtFrom: { items: { ob: 1 } }, publishable: false } };
    ['topics', 'items', 'relations', 'outputs'].forEach(__emit);
    window.root = 'data/users/u1/rb/';
    // the same change twice: as one save, and as a step of a many-record change
    window.both = async (src, c, id, f) => {
      const say = (job) =>
        job.then(
          () => 'saved',
          (e) => 'refused, ' + e.message.split('. ')[0].replace(/\.$/, ''),
        );
      const run = (fn) => say(src === 'you' ? fn() : __rb.asSrc(src, fn));
      const old = JSON.parse(JSON.stringify(__store[c][id]));
      const one = await run(() => __rb.patch(c, id, JSON.parse(JSON.stringify(f))));
      __store[c][id] = JSON.parse(JSON.stringify(old));
      const op = {
        upd: root + c + '/' + id,
        data: JSON.parse(JSON.stringify(f)),
        undo: { set: root + c + '/' + id, data: old },
      };
      const many = await run(() => __ver.runOps([op], 'Test change'));
      const left = JSON.parse(JSON.stringify(__store[c][id]));
      __store[c][id] = old;
      __emit(c);
      return { one, many, left };
    };
  });
  await p.waitForFunction(() => __subs.has('items', 'k2') && __subs.has('outputs', 'o1'));
  const both = async (what, src, c, id, f) => {
    const r = await p.evaluate((a) => both(...a), [src, c, id, f]);
    await settle(p);
    console.log(what + ':', r.one === r.many ? 'both ' + r.one : 'ONE ' + r.one + ' | MANY ' + r.many);
    return r.left;
  };
  const step = {
    id: 's1',
    text: 'Step',
    part: '',
    state: 'done',
    evidence: '',
    by: 'you',
    checked: { by: 'u1', at: 1 },
  };
  const methods = [{ id: 'm1', item: 'i1', role: 'lens', page: '', by: 'you', addedAt: 1, steps: [step] }];
  const probes = [
    { id: 'p1', lens: 'time', type: 'question', quad: 'uu', text: 'What then?', state: 'accepted', by: 'claude' },
  ];
  const vhealth = { fixes: [], dismissed: ['x'], applied: [] };
  const verdict = { state: 'held', by: 'claude', at: 2 };
  // 1. what only a person decides
  await both('Claude settles a thesis', 'ai', 'items', 'th', { verdict: { ...verdict, state: 'proved' } });
  await both('Claude confirms a step', 'ai', 'topics', 't1', { methods });
  await both('Claude accepts a proposal', 'ai', 'topics', 't1', { probes });
  await both('Claude dismisses a vocabulary finding', 'ai', 'topics', 't1', { vhealth });
  await both('Claude releases a vocabulary', 'ai', 'topics', 'v2', { vocab: { version: '1', released: true } });
  const shareOk = { obsidian: { at: 1, fields: [], shareOk: { by: 'u1', at: 2 } } };
  await both('Claude clears vault content', 'ai', 'items', 'ob', shareOk);
  // 2. what a reader of a vocabulary may not change
  await both('a reader edits a concept', 'you', 'items', 'c1', { definition: 'Mine' });
  await both('a reader adds a crosswalk link', 'you', 'relations', 'r1', { topic: 'v1', label: 'maps to' });
  // 3. a Confirm while a link rule is broken. Moving an item that is official already is not a Confirm.
  await both('Confirm with a broken link', 'you', 'items', 'k1', { status: 'official', verifiedAt: '2026-12-02' });
  const moved = await p.evaluate(() =>
    __ver
      .runOps(
        [
          {
            set: root + 'items/k2',
            data: { ...__store.items.k2, note: 'Moved' },
            undo: { set: root + 'items/k2', data: __store.items.k2 },
          },
        ],
        'Move',
      )
      .then(
        () => 'saved, ' + __store.items.k2.status,
        (e) => 'refused, ' + e.message,
      ),
  );
  console.log('an official item moved:', moved);
  // 4. writing built from vault content is stored as internal
  const out = await both('writing from vault content marked publishable', 'you', 'outputs', 'o1', {
    publishable: true,
  });
  console.log('stored as publishable:', out.publishable);
  // 5. a person may do all of it
  await settle(p);
  await both('a person settles a thesis', 'you', 'items', 'th', {
    verdict: { ...verdict, state: 'proved', by: 'you' },
  });
  await both('a person confirms a step', 'you', 'topics', 't1', { methods });
  await both('a person clears vault content', 'you', 'items', 'ob', shareOk);
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
