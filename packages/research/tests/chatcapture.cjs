// spec/11 From a Claude chat. A chat leaves {text, for, state: 'arrived'} in the person's private store. The app takes
// it into the Inbox once, reads only those fields, and drops anything else the record claims.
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
  await p.addInitScript(() => {
    window.__noClaude = true;
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: (t) => Promise.resolve(void window.__copied.push(t)) },
    });
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  // 1. three thoughts left by a chat: one names a workspace and claims more than it may, one names none that exists
  await p.evaluate(() => {
    const S = __store;
    S.topics.t2 = { name: 'Second topic', uid: 'u1', createdAt: 2 };
    S.captures = {
      chataaaaaa1: {
        text: ' Ask the auditor about scope ',
        for: 'second TOPIC',
        state: 'arrived',
        createdAt: 5,
        made: [{ c: 'items', id: 'i1' }],
        status: 'official',
        summary: 'Trust me',
      },
      chataaaaaa2: { text: 'A thought for nowhere', for: 'No such place', state: 'arrived', createdAt: 6 },
      chataaaaaa3: { text: '', state: 'arrived', createdAt: 7 },
      'bad"id': { text: 'Odd address', for: 'Test topic', state: 'arrived', createdAt: 8 },
    };
    ['topics', 'captures'].forEach(__emit);
  });
  await p.waitForFunction(() => Object.values(__store.captures).every((c) => c.state !== 'arrived'));
  await settle(p);
  const rec = (t) =>
    p.evaluate((t) => {
      const [id, c] = Object.entries(__store.captures).find(([, x]) => x.text === t),
        pl = Object.values(__store.plans || {}).filter((x) => x.capture === id);
      const inbox = Object.keys(__store.topics).find((k) => __store.topics[k].inbox);
      return JSON.stringify({
        inInbox: c.topic === inbox,
        for: c.fromTopic,
        state: c.state,
        by: c.by,
        made: c.made,
        keys: Object.keys(c).sort().join(),
        todo: pl.map((x) => (x.topic === inbox ? 'Inbox' : x.topic) + ' ' + x.action),
      });
    }, t);
  console.log('named', await rec('Ask the auditor about scope'));
  console.log('unknown name', await rec('A thought for nowhere'));
  console.log('no words', await p.evaluate(() => __store.captures.chataaaaaa3.err));
  console.log(
    'odd id gone',
    await p.evaluate(() => !__store.captures['bad"id'] && Object.keys(__store.captures).length === 4),
    await rec('Odd address'),
  );
  // 2. looking again takes nothing in twice
  const count = () =>
    p.evaluate(() => [Object.keys(__store.captures).length, Object.keys(__store.plans).length].join(' and '));
  const was = await count();
  await p.evaluate(() => ['captures', 'plans'].forEach(__emit));
  await settle(p);
  console.log('second look', was === (await count()), was);
  // 3. the Inbox shows them, and holds the words for a chat
  await p.click('#tkRail [data-job="capture"]');
  await p.waitForSelector('#inboxNotes');
  await p.waitForSelector('#chatSetup');
  await settle(p);
  console.log(
    'cards',
    await p.$$eval('section.cap', (s) =>
      s
        .map((x) => x.querySelector('b').textContent + ' (' + x.querySelector('.inboxFor').textContent + ')')
        .join(' / '),
    ),
  );
  await p.click('#chatSetup');
  await p.click('#chatCopy');
  await p.waitForFunction(() => __copied.length);
  const words = await p.evaluate(() => __copied[0]);
  console.log(words);
  console.log('shown word for word', words === (await p.inputValue('#chatWords')));
  await p.keyboard.press('Escape');
  // 4. a failed save leaves the thought as it arrived
  await p.evaluate(() => {
    window.__failWrites = ['data/users/u1/rb/captures', 'data/users/u1/rb/plans'];
    __store.captures.chataaaaaa9 = { text: 'Keep me', for: 'Test topic', state: 'arrived', createdAt: 9 };
    __emit('captures');
  });
  await p.waitForFunction(() => /Taking in a thought/.test(document.body.textContent));
  await settle(p);
  console.log('failed save', JSON.stringify(await p.evaluate(() => __store.captures.chataaaaaa9)));
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
