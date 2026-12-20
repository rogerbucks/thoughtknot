// Capture (stream V): speak or type a thought, the Inbox keeps it raw with a .Plan to-do,
// and the background queue breaks it down into not-checked records that Undo can take back.
const OUT = require('./pw.cjs').out;
const { chromium } = require('./pw.cjs');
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
  await p.goto('file://' + OUT + '/index.html#inbox');
  await p.waitForTimeout(600);
  console.log(
    'tab',
    await p.$$eval('#tabs a', (x) => x.filter((a) => a.getAttribute('href') === '#inbox').map((a) => a.textContent)),
  );
  // background off first, so the raw record and its to-do can be seen before any breakdown
  await p.uncheck('#capAuto');
  await p.waitForTimeout(300);
  await p.click('#capBtn');
  await p.waitForTimeout(200);
  console.log('mic', await p.isVisible('#capMic'));
  await p.click('#capMic');
  await p.waitForTimeout(100);
  console.log('listening', await p.getAttribute('#capMic', 'aria-pressed'), await p.textContent('#capMic'));
  await p.evaluate(() => {
    __dictSay(' Thinking about cloud audit evidence, CCM and NIST CSF.');
    __dictSay(" Ask the auditor for last year's report.");
  });
  console.log('text', JSON.stringify(await p.inputValue('#capText')));
  await p.click('#capSave');
  await p.waitForTimeout(500);
  const caps = () =>
    p.evaluate(() =>
      Object.values(__store.captures || {}).map((c) => [c.state, c.via, c.text.length, (c.made || []).length]),
    );
  console.log(
    'saved',
    JSON.stringify(await caps()),
    'dialog open',
    await p.evaluate(() => document.getElementById('dlg').open),
  );
  console.log(
    'plan',
    JSON.stringify(
      await p.evaluate(() => Object.values(__store.plans || {}).map((x) => [x.action, x.where, !!x.capture])),
    ),
  );
  console.log(
    'badge',
    await p.textContent('#tabs a[href="#inbox"]'),
    'calls',
    await p.evaluate(() => window.__caps || 0),
  );
  // background on: the queue breaks it down
  await p.check('#capAuto');
  await p.waitForTimeout(1500);
  console.log('after', JSON.stringify(await caps()), 'calls', await p.evaluate(() => window.__caps || 0));
  const st = await p.evaluate(() => {
    const s = __store,
      by = (c) => Object.values(s[c] || {}).filter((x) => x.cap);
    return {
      pages: by('pages').map((x) => x.name),
      items: by('items').map((x) => [x.name, x.status, x.ref]),
      layout: by('layout').length,
      questions: by('questions').map((x) => x.text),
      plans: Object.values(s.plans).map((x) => [x.action.slice(0, 30), x.by || 'you']),
      notes: by('boardels').map((x) => [
        x.text,
        x.container === Object.values(s.pages).find((p) => p.cap).containers[0],
      ]),
      official: Object.values(s.items).filter((x) => x.cap && x.status === 'official').length,
    };
  });
  console.log('made', JSON.stringify(st));
  // .Plan anchors: the to-do points at the capture; the review also covers the pages it made
  console.log(
    'anchors',
    JSON.stringify(
      await p.evaluate(() => {
        const s = __store,
          pg = Object.keys(s.pages).find((k) => s.pages[k].cap),
          r = Object.values(s.plans).find((x) => x.capture);
        return [r.at.k, r.at.id === Object.keys(s.captures)[0], (r.also || []).map((a) => [a.k, a.id === pg])];
      }),
    ),
    'inbox badge',
    await p.$$eval('section.cap .pbd', (x) => x.map((y) => y.textContent)),
  );
  await p.goto('file://' + OUT + '/index.html#plan');
  await p.waitForTimeout(500);
  console.log(
    'plan where',
    await p.$$eval('#view td', (x) => x.map((y) => y.textContent).filter((t) => /Thought|Inbox/.test(t))),
  );
  await p.goto('file://' + OUT + '/index.html#nav');
  await p.waitForTimeout(500);
  console.log(
    'page badge',
    await p.evaluate(() => {
      const b = [...document.querySelectorAll('#view li')].find((li) => /Audit evidence/.test(li.textContent));
      return b && b.querySelector('.pbd') ? b.querySelector('.pbd').textContent : 'none';
    }),
  );
  await p.goto('file://' + OUT + '/index.html#inbox');
  await p.waitForTimeout(500);
  console.log(
    'card',
    await p.$$eval('section.cap p.small', (x) => x.map((y) => y.textContent.replace(/ · .*/, ' · (time)'))),
  );
  console.log('badge after', JSON.stringify(await p.textContent('#tabs a[href="#inbox"]')));
  // you edit one item; Undo keeps it and removes the rest
  await p.evaluate(() => {
    const s = __store,
      id = Object.keys(s.items).find((k) => s.items[k].name === 'CCM');
    s.items[id].note = 'Mine now';
    s.items[id].updatedAt = Date.now() + 5;
    __emit('items');
  });
  await p.waitForTimeout(300);
  await p.click('button:text-is("Undo breakdown")');
  await p.waitForTimeout(600);
  console.log('undo', await p.textContent('#toast'), JSON.stringify(await caps()));
  console.log(
    'left',
    JSON.stringify(
      await p.evaluate(() => {
        const s = __store;
        return ['pages', 'items', 'questions', 'boardels', 'layout'].map(
          (c) => c + ':' + Object.values(s[c] || {}).filter((x) => x.cap).length,
        );
      }),
    ),
    'original kept',
    await p.evaluate(() => Object.values(__store.captures)[0].text.startsWith('Thinking about')),
  );
  // a capture written by another route (Claude chat or the Claude app) is picked up
  await p.evaluate(() => {
    __store.captures.ext1 = {
      topic: 't1',
      text: 'From my phone: look at CSA STAR.',
      via: 'claude-app',
      by: 'claude',
      state: 'new',
      createdAt: 2,
    };
    __emit('captures');
  });
  await p.waitForTimeout(1500);
  console.log(
    'external',
    JSON.stringify(
      await p.evaluate(() => {
        const c = __store.captures.ext1;
        return [
          c.state,
          (c.made || []).length,
          Object.values(__store.plans)
            .filter((x) => x.capture === 'ext1')
            .map((x) => x.action.slice(0, 20)),
        ];
      }),
    ),
  );
  // a failure keeps the words and offers to run again
  await p.evaluate(() => {
    window.__capFail = true;
    __store.captures.ext2 = {
      topic: 't1',
      text: 'Second thought.',
      via: 'chat',
      by: 'claude',
      state: 'new',
      createdAt: 3,
    };
    __emit('captures');
  });
  await p.waitForTimeout(1200);
  console.log(
    'failed',
    JSON.stringify(
      await p.evaluate(() => [__store.captures.ext2.state, __store.captures.ext2.err, __store.captures.ext2.text]),
    ),
  );
  // without dictation the dialog still works by typing
  const p2 = await b.newPage();
  await p2.addInitScript(() => {
    window.__noDict = true;
  });
  await p2.goto('file://' + OUT + '/index.html#inbox');
  await p2.waitForTimeout(600);
  await p2.keyboard.press('Alt+n');
  await p2.waitForTimeout(200);
  console.log(
    'no dictation: mic',
    await p2.isVisible('#capMic'),
    'hint',
    await p2.textContent('#dlg p.small.mute:not(#capLive)'),
  );
  // no store-only field (_home) is ever saved into a record, Undo restores included
  console.log(
    'saved _home',
    await p.evaluate(() =>
      Object.keys(__store).reduce(
        (n, c) => n + Object.values(__store[c]).filter((o) => o && typeof o === 'object' && '_home' in o).length,
        0,
      ),
    ),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
