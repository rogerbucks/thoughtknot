// spec/65 A mission: one question at a time, four levels to zoom between, and answers that only a person gives.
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
  const shot = async (n) => process.env.SHOTS && p.screenshot({ path: process.env.SHOTS + '/' + n + '.png' });
  const press = async (name, scope = '#view') => {
    await p.locator(scope).getByRole('button', { name, exact: true }).first().click();
    await settle(p);
  };
  const form = async (values, button) => {
    for (const [id, v] of Object.entries(values)) await p.fill('#f_' + id, v);
    await press(button, '#dlg');
  };
  const at = () =>
    p.evaluate(() => {
      const m = document.querySelector('.tk-mimain');
      return m
        ? [
            document.querySelector('.tk-mizoom [aria-current]').textContent,
            m.querySelector('h2').textContent,
            (m.querySelector('.tk-mileft') || {}).textContent || '',
          ].join(' | ')
        : 'no mission';
    });
  const qs = () =>
    p.evaluate(() =>
      Object.values(__store.missions || {})
        .filter((q) => q.mission)
        .map((q) => [q.text, q.state, (q.opts.find((o) => o.id === q.pick) || {}).name || q.own || ''].join(' > ')),
    );

  // made by hand, from Home
  await p.evaluate(() => __reg.go('home'));
  await settle(p);
  await press('Start a mission');
  await form({ name: 'Plan the garden', goal: 'A garden that needs an hour a week.' }, 'Start');
  say('started', await at());
  await press('Add a part');
  await form({ name: 'Beds', about: 'What grows where' }, 'Add');
  say('part', await at());
  await press('Add a question');
  await form(
    {
      text: 'What should the front bed hold?',
      why: 'It decides what to buy.',
      opts: 'Herbs: near the kitchen\nRoses\nRoses',
      known: 'It gets sun until noon.',
    },
    'Add',
  );
  say('question', await at());
  say('choices', await p.$$eval('.tk-miopt', (l) => l.map((x) => x.innerText.replace(/\n+/g, ' / '))));
  await press('Part');
  await press('Add a question');
  await form({ text: 'Who waters it?', opts: 'Me\nA timer' }, 'Add');
  await press('Mission');
  await press('Add a part');
  await form({ name: 'Tools', about: '' }, 'Add');
  await press('Add a question');
  await form({ text: 'Which spade?', opts: 'The old one' }, 'Add');
  await shot('question');

  // zoom, with keys too
  await press('Zoom in');
  say('detail', await at());
  await shot('detail');
  await p.keyboard.press('-');
  await p.keyboard.press('-');
  await settle(p);
  say('keys', await at());
  await press('Mission');
  await shot('whole');
  await p.locator('.tk-mimain [data-part]').first().click();
  await settle(p);
  say('into a part', await at());
  await p.locator('.tk-mirow').first().click();
  await settle(p);

  // answering goes on to the next question, and Undo comes back
  await press('Herbs near the kitchen');
  say('answered', await at());
  await press('Undo');
  say('undone', [await at(), (await qs())[0]]);
  await press('Herbs near the kitchen');
  await press('Park');
  say('parked', await at());
  await p.click('#tkMiTalk');
  await press('Use as my answer', '#dlg');
  say('empty answer', await p.textContent('#dlg .ferr'));
  await p.fill('#tkMiOwn', 'Borrow one from next door');
  await press('Use as my answer', '#dlg');
  say('own words', await at());
  say('left', await p.textContent('.tk-midone'));
  await press('Bring them back');
  say('back', await at());
  await press('Discuss');
  await p.fill('#tkMiOwn', 'What does a timer cost?');
  await p.evaluate(() => {
    window.__answers = [['timer cost', 'About 30 dollars.']];
  });
  await press('Ask Claude', '#dlg');
  await p.waitForFunction(() => /30 dollars/.test(document.getElementById('tkTalk').textContent));
  say(
    'Claude was told',
    await p.evaluate(() => {
      const t = JSON.stringify(__calls[__calls.length - 1].msgs);
      return [/Who waters it/.test(t), /A timer/.test(t), __calls[__calls.length - 1].tools.length];
    }),
  );
  say('asking changed nothing', (await qs())[1]);
  await press('A timer', '#tkTalk');
  say('chosen after asking', await at());
  say('saved', await qs());

  // Claude may not change it, and it is not in what is shared
  const id = await p.evaluate(() => Object.keys(__store.missions).find((k) => __store.missions[k].mission));
  say('Claude', await p.evaluate((i) => __missions.asClaude('missions', i, { state: 'open' }), id));
  say('shared', await p.evaluate(() => __missions.shared().filter((c) => /mission/.test(c)).length));

  // Home names the next question, from any workspace
  await p.evaluate(() => __missions.zoom(1));
  await settle(p);
  await p.locator('.tk-mirow').first().click();
  await press('Zoom in');
  await press('Delete question');
  say('deleted', await qs());
  await press('Undo');
  say('and back', (await qs()).length);
  await p.evaluate(() => __reg.go('home'));
  await settle(p);
  say('home', await p.$eval('.tk-mihome', (e) => e.innerText.replace(/\n+/g, ' / ')));
  await shot('home');
  await p.click('[data-mission]');
  await settle(p);
  say('opened again', await at());
  await press('Delete mission');
  say('gone', await p.evaluate(() => Object.keys(__store.missions).length));

  // a phone: no sideways scroll, and every control is 44 pixels high
  await p.click('#toast button');
  await settle(p);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.click('[data-mission]');
  await settle(p);
  for (const level of ['Mission', 'Part', 'Question', 'Detail']) {
    await press(level);
    await shot('phone-' + level);
    say(
      'phone ' + level,
      await p.evaluate(() => ({
        wide: document.documentElement.scrollWidth > innerWidth,
        small: [...document.querySelectorAll('.tk-mi button')].filter((e) => e.offsetParent && e.offsetHeight < 44)
          .length,
        under: document.querySelector('.tk-mibar').getBoundingClientRect().bottom === innerHeight,
      })),
    );
  }
  say('errors', errs);
  await b.close();
})();
