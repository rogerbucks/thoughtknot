// spec/08 Confirmed changes for GitHub. Only what the person confirmed, and has not changed since, may be handed over.
// The app builds the request, shows it word for word and copies it. It sends nothing itself.
const { chromium, out: OUT, settle } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [],
    out = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) out.push(r.url());
  });
  await p.addInitScript(() => {
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: (t) => Promise.resolve(void window.__copied.push(t)) },
    });
  });
  await p.goto('file://' + OUT + '/index.html#data');
  await p.waitForFunction(() => window.__store && window.__emit);
  await p.evaluate(() => {
    const S = __store,
      item = (o) => Object.assign({ topic: 't1', kind: 'framework', status: 'official', updatedAt: 1000 }, o),
      signed = (c, id, how, by, at) => ({
        topic: 't1',
        c,
        rid: id,
        entries: [],
        open: false,
        signed: [{ by, how, at, rev: 1, summary: { changes: 1, agents: ['u1'], urls: [], from: [], fields: [] } }],
      });
    S.topics.t1.name = 'Secret project';
    S.items = {
      a: item({ ref: 'F1', name: 'Alpha rule', definition: 'Use ``` marks with care.', owner: 'ISO', version: '2' }),
      b: item({ ref: 'F2', name: 'Beta rule', note: 'Second.' }),
      c: item({ ref: 'F3', name: 'Changed rule', updatedAt: 9000 }),
      d: item({ ref: 'F4', name: 'Other person rule' }),
      e: item({ ref: 'F5', name: 'Old rule' }),
      f: item({ ref: 'F6', name: 'Signed off rule' }),
      g: item({ ref: 'F7', name: 'Draft rule', status: 'not checked' }),
      v: item({ ref: 'F8', name: 'Vault rule', obsidian: { at: 1 } }),
      w: item({ ref: 'F9', name: 'Naming rule', note: 'Follows the Vault rule.' }),
    };
    S.relations = { r1: { topic: 't1', from: 'a', to: 'b', label: 'depends on', status: 'official', updatedAt: 1000 } };
    S.questions = {
      q1: {
        topic: 't1',
        text: 'Which edition is current?',
        state: 'answered',
        fstatus: 'official',
        updatedAt: 1000,
        result: { finding: 'The second.', sources: [{ url: 'https://example.org/2', title: 'Two' }] },
      },
    };
    S.decisions = { d1: { topic: 't1', question: 'Pick one?', options: [], status: 'decided', updatedAt: 1000 } };
    S.provenance = {
      'items~a': signed('items', 'a', 'Confirmed', 'u1', 5000),
      'items~b': signed('items', 'b', 'Confirmed', 'u1', 4000),
      'items~c': signed('items', 'c', 'Confirmed', 'u1', 5000),
      'items~d': signed('items', 'd', 'Confirmed', 'u2', 5000),
      'items~f': signed('items', 'f', 'Signed off', 'u1', 5000),
      'items~g': signed('items', 'g', 'Confirmed', 'u1', 5000),
      'items~v': signed('items', 'v', 'Confirmed', 'u1', 5000),
      'items~w': signed('items', 'w', 'Confirmed', 'u1', 5000),
      'relations~r1': signed('relations', 'r1', 'Confirmed', 'u1', 3000),
      'questions~q1': signed('questions', 'q1', 'Confirmed', 'u1', 2000),
      'decisions~d1': signed('decisions', 'd1', 'Decided', 'u1', 5000),
    };
    ['topics', 'items', 'relations', 'questions', 'decisions', 'provenance'].forEach(__emit);
  });
  await p.waitForSelector('tr:has-text("Alpha rule")');
  await settle(p);
  const open = async () => {
    await p.evaluate(() => window.__ghOpen());
    await p.waitForSelector('#ghText');
    await settle(p);
  };
  const list = () =>
    p.evaluate(() =>
      [...document.querySelectorAll('#ghReady li')]
        .map((l) => (l.querySelector('input').checked ? '[x] ' : '[ ] ') + l.innerText.replace(/\s+/g, ' ').trim())
        .join(' | '),
    );
  // 1. what may go, and what stays with its reason
  await open();
  console.log('ready', await list());
  await p.click('#ghStay summary');
  console.log(
    'stay\n' +
      (await p.evaluate(() =>
        [...document.querySelectorAll('#ghStay li')]
          .map((l) => '  ' + [...l.children].map((x) => x.textContent).join(': '))
          .join('\n'),
      )),
  );
  // 2. the request, word for word
  await p.fill('#ghRepo', 'not a repository');
  console.log('wrong name', await p.isDisabled('#ghCopy'), '|', await p.textContent('#ghMsg'));
  await p.fill('#ghRepo', 'someone/notes');
  const text = await p.inputValue('#ghText');
  console.log(text);
  console.log(
    'leaks',
    ['Secret project', 'Vault', 'Draft rule', 'Changed rule', 'Pick one', 'u1']
      .filter((w) => text.includes(w))
      .join() || 'none',
  );
  // 3. a record that changes while the dialog is open stops the copy
  await p.evaluate(() => {
    __store.items.b.note = 'Edited elsewhere.';
    __store.items.b.updatedAt = 8000;
    __emit('items');
  });
  await settle(p);
  await p.click('#ghCopy');
  await settle(p);
  console.log('changed: copied', await p.evaluate(() => __copied.length), '| ready', await list());
  // 4. copying marks the changes, and Undo takes that back
  await p.fill('#ghRepo', 'someone/notes');
  await p.click('#ghCopy');
  await p.waitForFunction(() => (__store.topics.t1.github || {}).sent);
  await settle(p);
  console.log('sent', JSON.stringify(await p.evaluate(() => __store.topics.t1.github)));
  console.log('copied has Beta', (await p.evaluate(() => __copied[0])).includes('Edited elsewhere'));
  await open();
  console.log('next time', await list(), '| copy off', await p.isDisabled('#ghCopy'));
  await p.keyboard.press('Escape');
  await p.click('#toast button');
  await p.waitForFunction(() => !Object.keys(__store.topics.t1.github.sent).length);
  console.log('undo', JSON.stringify(await p.evaluate(() => __store.topics.t1.github)));
  // 5. a new Confirm of a handed-over record is offered again
  await p.evaluate(() => {
    __store.topics.t1.github = { repo: 'someone/notes', sent: { 'items~a': 5000 } };
    __store.provenance['items~a'].signed[0].at = 7000;
    ['topics', 'provenance'].forEach(__emit);
  });
  await settle(p);
  await open();
  console.log('confirmed again', (await list()).split(' | ')[0]);
  console.log('outside calls', out.length);
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
