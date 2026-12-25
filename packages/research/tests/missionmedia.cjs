// spec/65 Pictures, drawings and typed pieces on a mission's question, its choices and an answer.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, read, settle } = require('./pw.cjs');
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
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  const say = (label, x) => console.log(label + ': ' + (typeof x === 'string' ? x : JSON.stringify(x)));
  const shot = async (n) => process.env.SHOTS && p.screenshot({ path: process.env.SHOTS + '/' + n + '.png' });
  await p.evaluate(() => {
    const q = (id, at, text, opts) => ({
      topic: 't1',
      mission: 'm1',
      part: 'a',
      at,
      text,
      why: '',
      opts: opts.map((n, i) => ({ id: id + 'o' + i, name: n, says: '', good: '', risk: '' })),
      known: [],
      state: 'open',
      createdAt: at,
      rev: 1,
    });
    __store.missions = {
      m1: {
        topic: 't1',
        name: 'Paint the shed',
        goal: '',
        parts: [{ id: 'a', name: 'Colour', about: '' }],
        createdAt: 1,
        rev: 1,
      },
      q1: q('q1', 1, 'Which blue?', ['Light', 'Dark']),
      q2: q('q2', 2, 'Where does the sign go?', []),
    };
    __emit('missions');
    __reg.go('mission');
  });
  await settle(p);
  const notes = () =>
    p.evaluate(() =>
      Object.values(__store.boardels || {})
        .filter((e) => e.mq)
        .map((e) => [e.mq, e.mqr, e.mqo || '', e.container, e.text, (e.body || []).map((x) => x.t).join()].join(' ')),
    );
  const picture = async (colour) =>
    Buffer.from(
      await p.evaluate((c) => {
        const cv = document.createElement('canvas');
        [cv.width, cv.height] = [600, 300];
        const g = cv.getContext('2d');
        g.fillStyle = c;
        g.fillRect(0, 0, 600, 300);
        return cv.toDataURL('image/png').split(',')[1];
      }, colour),
      'base64',
    );
  const photo = async (name, colour) => {
    const pick = p.waitForEvent('filechooser', { timeout: 5000 });
    await p.click('#tkPzAdd');
    await (await pick).setFiles({ name, mimeType: 'image/png', buffer: await picture(colour) });
    await p.waitForFunction(() => /added/i.test((document.querySelector('#tkNoteSay span') || {}).textContent));
    await settle(p);
    await p.keyboard.press('Escape');
    await settle(p);
  };
  // a picture on the question, and one on a choice
  await p.click('.tk-mizoom [data-lv="3"]');
  await settle(p);
  await p.locator('.tk-mimain [data-add="ask"]').click();
  await photo('shed.png', '#8a6d3b');
  await p.locator('[data-if="q1o1"] [data-add="choice"]').click();
  await photo('dark.png', '#12306b');
  say('kept', await notes());
  await shot('media-detail');
  await p.click('.tk-mizoom [data-lv="2"]');
  await settle(p);
  say(
    'shown',
    await p.$$eval('.tk-mimain .tk-minote', (l) => l.map((x) => [x.dataset.role, x.querySelectorAll('img').length])),
  );
  await shot('media-question');
  await p.click('[data-opt="q1o1"]');
  await settle(p);

  // a recording, a file and a film on the next question
  await p.evaluate(() => {
    const at = 5;
    __store.boardels = __store.boardels || {};
    __store.boardels.n9 = {
      topic: 't1',
      type: 'note',
      container: '~mission',
      mq: 'q2',
      mqr: 'ask',
      text: '',
      x: 0,
      y: 0,
      body: [
        { id: 'bv', t: 'voice', at, secs: 4, p: [{ x: 'It must be seen from the gate.', t: 1 }] },
        { id: 'bf', t: 'file', at, name: 'walk.mp4', type: 'video/mp4', bytes: 9000, asset: 'z', src: '/_blob/z' },
      ],
      createdAt: 5,
      rev: 1,
    };
    __emit('boardels');
  });
  await settle(p);
  say(
    'pieces',
    await p.$eval('.tk-minote', (e) => [e.innerText.replace(/\n+/g, ' / '), e.querySelector('video').controls]),
  );
  await shot('media-pieces');
  await p.locator('.tk-minote').getByRole('button', { name: 'Play' }).click();
  await settle(p);
  say('plays in its note', await p.textContent('#tkNoteTitle'));
  say('offered there', await p.$$eval('#tkNoteParts > *', (l) => l.length));
  await shot('media-play');
  await p.keyboard.press('Escape');
  await settle(p);

  // an answer that is a drawing with words
  await p.click('#tkMiElse');
  await p.click('#tkMiAttach');
  await settle(p);
  say('opens', await p.textContent('#tkNoteTitle'));
  await p.keyboard.type('Above the door');
  // the first words save the note, which draws its sketch again
  await settle(p);
  const box = await read(p, '#tkNote svg.tk-sk', (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.x, y: r.y };
  });
  await p.mouse.move(box.x + 40, box.y + 40);
  await p.mouse.down();
  await p.mouse.move(box.x + 160, box.y + 60, { steps: 5 });
  await p.mouse.up();
  await settle(p);
  await shot('media-editor');
  await p.keyboard.press('Escape');
  await settle(p);
  say('answer kept', (await notes()).slice(3));
  say('not yet the answer', await p.evaluate(() => __store.missions.q2.state));
  await shot('media-answer');
  await p.click('#tkMiUseNote');
  await settle(p);
  say(
    'answered',
    await p.evaluate(() => [__store.missions.q2.state, document.querySelector('.tk-mimain h2').textContent]),
  );
  // search finds the words and opens the question; no canvas shows the note
  await p.evaluate(() =>
    __missions.open(Object.keys(__store.boardels).find((i) => __store.boardels[i].mqr === 'answer')),
  );
  await settle(p);
  say('opened from its note', await p.textContent('.tk-mimain h2'));
  await p.evaluate(() => __reg.go('map'));
  await settle(p);
  say('on the canvas', await p.evaluate(() => /Above the door/.test(document.getElementById('view').textContent)));
  // a deleted question takes its notes, and Undo brings them back
  await p.evaluate(() => __reg.go('mission'));
  await settle(p);
  await p.click('.tk-mizoom [data-lv="3"]');
  await settle(p);
  await p.locator('.tk-mimain').getByRole('button', { name: 'Delete question' }).click();
  await settle(p);
  say('left', (await notes()).length);
  await p.click('#tkMiUndo');
  await settle(p);
  say('back', (await notes()).length);
  say('errors', errs);
  await b.close();
})();
