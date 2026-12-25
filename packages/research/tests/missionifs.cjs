// spec/65 What if: other answers without changing the real ones, and the whole mission in one picture.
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
  const p = await b.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_|Failed to load/.test(m.text())) errs.push(m.text());
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  const say = (label, x) => console.log(label + ': ' + (typeof x === 'string' ? x : JSON.stringify(x)));
  const shot = async (n) =>
    process.env.SHOTS && p.screenshot({ path: process.env.SHOTS + '/' + n + '.png', fullPage: true });
  const press = async (name, scope = '.tk-mi') => {
    await p.locator(scope).getByRole('button', { name, exact: true }).first().click();
    await settle(p);
  };
  const real = () =>
    p.evaluate(() =>
      Object.keys(__store.missions)
        .filter((k) => __store.missions[k].mission)
        .sort()
        .map((k) => __store.missions[k].pick || __store.missions[k].own || '-')
        .join(' '),
    );
  const ifs = () =>
    p.evaluate(() =>
      (__store.missions.m1.ifs || []).map((x) =>
        [
          x.name,
          Object.keys(x.picks)
            .sort()
            .map((k) => k + '=' + (x.picks[k].pick || x.picks[k].own))
            .join(),
          x.note,
          x.who || 'you',
        ].join(' > '),
      ),
    );
  const picture = () =>
    p.$eval('.tk-mipic', (svg) => {
      const [, , w, hh] = svg.getAttribute('viewBox').split(' ').map(Number);
      const out = [...svg.querySelectorAll('text')].filter((t) => {
        const r = t.getBBox();
        return r.x < 0 || r.y < 0 || r.x + r.width > w || r.y + r.height > hh;
      }).length;
      return [...svg.querySelectorAll('text')].map((t) => t.textContent).join(' / ') + ' | outside: ' + out;
    });
  const head = () => p.textContent('.tk-mimain h2');

  await p.evaluate(() => {
    const q = (part, at, text, opts, more) =>
      Object.assign(
        {
          topic: 't1',
          mission: 'm1',
          part,
          at,
          text,
          why: '',
          known: [],
          opts: opts.map((n) => ({
            id: n.toLowerCase().replace(/ /g, ''),
            name: n,
            says: '',
            good: 'Good of ' + n,
            risk: 'Risk of ' + n,
          })),
          state: 'open',
          createdAt: at,
          rev: 1,
        },
        more,
      );
    __store.missions = {
      m1: {
        topic: 't1',
        name: 'Plan the garden',
        goal: 'A garden that needs an hour a week.',
        parts: [
          { id: 'a', name: 'Beds', about: '' },
          { id: 'b', name: 'Water', about: '' },
        ],
        createdAt: 1,
        rev: 1,
      },
      q1: q('a', 1, 'Raised or level beds?', ['Raised', 'Level'], { state: 'answered', pick: 'raised' }),
      q2: q('a', 2, 'Which plants come first?', ['Herbs', 'Roses'], { state: 'parked' }),
      q3: q('b', 3, 'Who waters it?', ['Me', 'A timer'], { state: 'answered', pick: 'me' }),
      q4: q('b', 4, 'Where does the water come from?', ['The tap', 'A tank']),
    };
    __emit('missions');
    window.__saves = [];
    window.claude = Object.assign(window.claude || {}, {});
    const use = window.claude.use;
    window.claude.use = (n) =>
      n === 'downloads'
        ? Promise.resolve({
            save: (f) =>
              createImageBitmap(f.data).then((i) => {
                __saves.push(f.filename + ' ' + f.data.type + ' ' + (i.width > 1000));
                return {};
              }),
          })
        : use
          ? use.call(window.claude, n)
          : Promise.resolve(null);
    window.__answers = [
      [
        'Suggest 2 to 4 likely',
        JSON.stringify({
          say: 'Two things to watch.',
          ifs: [
            {
              name: 'A dry summer',
              about: 'No rain for two months.',
              follows: 'The tap alone costs too much.',
              changes: [
                { question: 'Who waters it?', choice: 'A timer' },
                { question: 'Who waters it?', choice: 'Nobody' },
                { question: 'Where does the water come from?', choice: 'a tank' },
              ],
            },
            { name: 'You move house', about: 'The garden is sold.', follows: '', changes: [] },
          ],
        }),
      ],
      [
        'Say what follows from it',
        JSON.stringify({
          follows: 'Level beds flood, so water less.',
          changes: [{ question: 'Who waters it?', choice: 'A timer', because: 'It can wait for dry soil.' }],
        }),
      ],
    ];
    __reg.go('mission');
  });
  await settle(p);
  await press('Mission');
  await press('See it in one picture');
  say('picture', await picture());
  await shot('pic');
  await press('Save as a picture');
  await p.waitForFunction(() => __saves.length);
  say('saved', await p.evaluate(() => __saves));

  // a choice tried out: the real answer stays
  await press('Mission');
  await p.locator('.tk-mimain [data-part="a"]').click();
  await settle(p);
  await p.locator('.tk-mirow').first().click();
  await press('Detail');
  // the store tells of the save late, and the screen does not wait for it
  await p.evaluate(() => (window.__late = ['missions']));
  await press('Try it: Level');
  say('at once', await head());
  await p.evaluate(() => {
    window.__late = null;
    __emit('missions');
  });
  await settle(p);
  say('trying', [await head(), await picture()]);
  await shot('if');
  say('differs', await p.$$eval('.tk-midiff li', (l) => l.map((x) => x.innerText.replace(/\n+/g, ' / '))));
  await press('Try other answers');
  say('marked', await p.$$eval('.tk-miopt', (l) => l.map((x) => x.innerText.replace(/\n+/g, ' / '))));
  say('no editing', await p.locator('#tkMiPark').isDisabled());
  await press('Part');
  await p.locator('.tk-mirow').nth(1).click();
  await settle(p);
  await press('Roses');
  say('kept apart', [await real(), await ifs()]);
  await press('Undo');
  say('undone', await ifs());

  // what follows from it, as a draft
  await press('See the difference');
  await press('Ask Claude what follows');
  say('follows', await p.$$eval('.tk-midraft li', (l) => l.map((x) => x.innerText.replace(/\n+/g, ' / '))));
  say(
    'Claude was told',
    await p.evaluate(
      () =>
        /"what_if":\{"name":"Level"/.test(__calls[__calls.length - 1].msgs) &&
        /"now":"Raised"/.test(__calls[__calls.length - 1].msgs),
    ),
  );
  await press('Add 2 lines');
  say('added', [await ifs(), await p.textContent('.tk-minoteof')]);
  await press('Use these answers');
  say('used', [await real(), await p.locator('.tk-misc').count()]);
  await press('Undo');
  say('and back', await real());

  // likely what ifs from Claude; a choice that is not there is dropped
  await press('Mission');
  await press('Let Claude suggest what ifs');
  say('suggested', await p.$$eval('.tk-midraft li', (l) => l.map((x) => x.innerText.replace(/\n+/g, ' / '))));
  await p.locator('.tk-midraft input').nth(1).uncheck();
  await press('Add 1 what if');
  say('list', await p.$$eval('[data-if-id]', (l) => l.map((x) => x.innerText.replace(/\n+/g, ' / '))));
  await p.locator('[data-if-id]').nth(1).click();
  await settle(p);
  await shot('if-dry');
  await press('Delete what if');
  say('deleted', [await head(), (await ifs()).length]);
  await press('Undo');
  say('back', (await ifs()).length);
  await press('Add a what if');
  await p.fill('#f_name', 'The budget is halved');
  await press('Add', '#dlg');
  say('by hand', [
    await head(),
    await p.locator('.tk-mimain').getByRole('button', { name: 'Use these answers' }).count(),
  ]);

  // the picture on a phone, and in the dark
  await p.setViewportSize({ width: 390, height: 844 });
  await p.emulateMedia({ colorScheme: 'dark' });
  await press('Leave');
  await press('See it in one picture');
  await settle(p);
  say(
    'phone',
    await p.evaluate(() => ({
      wide: document.documentElement.scrollWidth > innerWidth,
      small: [...document.querySelectorAll('.tk-mi button, .tk-mi summary')].filter(
        (e) => e.offsetParent && e.offsetHeight < 44,
      ).length,
      scale:
        document.querySelector('.tk-mipic').getBoundingClientRect().width /
          +document.querySelector('.tk-mipic').getAttribute('width') >
        0.95,
    })),
  );
  await shot('phone-pic');
  say('errors', errs);
  await b.close();
})();
