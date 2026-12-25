// spec/65 A challenge argues against an answer. Its points are a draft, those kept stand behind the question, and the
// answer stays as it was.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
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
    if (m.type() === 'error' && !/ERR_|Failed to load/.test(m.text())) errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  const say = (label, x) => console.log(label + ': ' + (typeof x === 'string' ? x : JSON.stringify(x)));
  const press = async (name) => {
    await p.locator('.tk-mi').getByRole('button', { name, exact: true }).first().click();
    await settle(p);
  };
  const shown = (name) => p.locator('.tk-mi').getByRole('button', { name, exact: true }).count();
  const text = (sel) =>
    p.evaluate((s) => document.querySelector(s).innerText.replace(/\n+/g, ' / ').replace(/\s+/g, ' '), sel);
  const kept = () =>
    p.evaluate(() => {
      const q = __store.missions.q1;
      return [q.state, q.pick || '-', (q.against || []).map((x) => x.of + ' > ' + x.text + ' > ' + x.who)];
    });
  const points = [
    { against: 'The wood rots.', because: 'It stands in wet clay.', settle: 'The price of stone.' },
    { against: 'It takes a weekend.', because: 'Six boxes have to be built.' },
    { because: 'No words, so it is dropped.' },
  ];
  await p.evaluate((points) => {
    __store.missions = {
      m1: {
        topic: 't1',
        name: 'Plan the garden',
        goal: 'A garden that needs an hour a week.',
        parts: [{ id: 'p1', name: 'Beds', about: '' }],
        createdAt: 1,
        rev: 1,
      },
      q1: {
        topic: 't1',
        mission: 'm1',
        part: 'p1',
        at: 1,
        text: 'Raised or level beds?',
        state: 'open',
        opts: [
          { id: 'a', name: 'Raised', risk: 'Costs more' },
          { id: 'b', name: 'Level' },
        ],
        known: [],
        createdAt: 2,
        rev: 1,
      },
    };
    __emit('missions');
    window.__answers = [
      ['Argue against', JSON.stringify({ say: 'It is dearer than it looks.', instead: 'Level', points })],
    ];
    __reg.go('mission');
  }, points);
  await settle(p);

  await press('Detail');
  say('with no answer and no suggestion', [
    await shown('Challenge my answer'),
    await shown('Challenge the suggestion'),
  ]);
  await p.evaluate(() => {
    Object.assign(__store.missions.q1, { sug: 'a', who: 'Claude' });
    __emit('missions');
  });
  await settle(p);
  say('with a suggestion', await shown('Challenge the suggestion'));
  await press('Question');
  await p.locator('[data-opt="a"]').click();
  await settle(p);
  await p.locator('.tk-mimain [data-part]').first().click();
  await settle(p);
  await p.locator('.tk-mirow').first().click();
  await settle(p);
  await press('Detail');
  await press('Challenge my answer');
  say('draft', await text('.tk-mimain'));
  say(
    'given',
    await p.evaluate(() => {
      const t = __calls.map((c) => JSON.stringify(c.msgs)).find((x) => /Argue against/.test(x));
      return /\\"answer\\":\\"Raised\\"/.test(t);
    }),
  );
  say('saved yet', await kept());
  await p.locator('.tk-midraft input').nth(1).uncheck();
  await press('Add 1 point');
  say('kept', await kept());
  say('shown', await text('.tk-miagainst'));

  // another answer: the point stays, and says which answer it was about
  await press('Question');
  await p.locator('[data-opt="b"]').click();
  await settle(p);
  await p.locator('.tk-mimain [data-part]').first().click();
  await settle(p);
  await p.locator('.tk-mirow').first().click();
  await settle(p);
  await press('Detail');
  say('after a change', await text('.tk-miagainst'));
  await press('Clear these points');
  say('cleared', await kept());
  await press('Undo');
  say('undone', (await kept())[2].length);

  // nothing strong against it is an answer too
  await p.evaluate(() => {
    window.__answers.unshift(['Argue against', '{"say":"It holds.","points":[]}']);
  });
  await press('Detail');
  await press('Challenge my answer');
  say('nothing strong', await p.textContent('#toast'));
  await p.setViewportSize({ width: 390, height: 844 });
  await settle(p);
  say(
    'phone',
    await p.evaluate(() => ({
      wide: document.documentElement.scrollWidth > innerWidth,
      small: [...document.querySelectorAll('.tk-miagainst button')].filter((e) => e.offsetHeight < 44).length,
    })),
  );
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/challenge.png' });
  say('errors', errs);
  await b.close();
})();
