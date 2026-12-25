// spec/65 Claude suggests a plan, choices and facts as a draft. Private notes and attachments are asked about each time,
// and the person can have the answer remembered for one note or a folder.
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
  const press = async (name, scope = '.tk-mi') => {
    await p.locator(scope).getByRole('button', { name, exact: true }).first().click();
    await settle(p);
  };
  const main = () =>
    p.evaluate(() => document.querySelector('.tk-mimain').innerText.replace(/\n+/g, ' / ').replace(/\s+/g, ' '));
  const qs = () =>
    p.evaluate(() =>
      Object.values(__store.missions || {})
        .filter((q) => q.mission)
        .map((q) =>
          [q.text, q.opts.length, (q.opts.find((o) => o.id === q.sug) || {}).name || '-', q.known.join()].join(' > '),
        )
        .sort(),
    );
  const ask = 'dialog.tk-mayask[open]';
  const asked = async () =>
    (await p.locator(ask).count()) ? (await p.locator(ask + ' li b').allTextContents()).join(', ') : 'no';
  const answer = async (button, remember) => {
    if (remember) await p.selectOption(ask + ' select', remember);
    await press(button, ask);
  };
  // the words Claude was given last, by this feature's own requests
  const given = (words) =>
    p.evaluate((list) => {
      const t = JSON.stringify(
        __calls.filter((c) => /plan a mission|Look at this picture/.test(JSON.stringify(c.msgs))).pop(),
      );
      return list.map((w) => w + (t.includes(w) ? ' yes' : ' no')).join(', ');
    }, words);
  const calls = () => p.evaluate(() => __calls.filter((c) => /plan a mission/.test(JSON.stringify(c.msgs))).length);

  await p.evaluate(() => {
    const note = (name, file, definition) => ({
      topic: 't1',
      kind: 'document',
      ref: 'D' + name.length,
      name,
      definition,
      status: 'not checked',
      ext: { ref: 'obsidian://open?vault=Home&file=' + encodeURIComponent(file), feed: 'f', hash: '1' },
    });
    __store.items = {
      o1: {
        topic: 't1',
        kind: 'document',
        ref: 'D1',
        name: 'Garden soil',
        definition: 'The soil is clay.',
        status: 'not checked',
      },
      h1: note('Garden diary', 'Outside/Garden diary', 'The beds flood in June.'),
      h2: note('Garden budget', 'Money/Year/Garden budget', 'Four hundred is left.'),
    };
    __store.missions = {
      m1: {
        topic: 't1',
        name: 'Plan the garden',
        goal: 'A garden that needs an hour a week.',
        parts: [],
        createdAt: 1,
        rev: 1,
      },
    };
    ['items', 'missions'].forEach(__emit);
    const q = (text, known) => ({
      text,
      why: 'It decides what to buy.',
      choices: [
        { name: 'Raised', means: 'In boxes', gain: 'Stays dry', risk: 'Costs more' },
        { name: 'Level', means: 'In the ground', gain: 'Cheap', risk: 'Can flood' },
      ],
      suggest: 'Raised',
      sure: 'medium',
      because: 'The beds flood.',
      known,
    });
    window.__answers = [
      [
        'Suggest a plan',
        JSON.stringify({
          say: 'Beds first, then water.',
          parts: [
            {
              name: 'Beds',
              about: 'What grows where',
              questions: [
                q('Raised or level beds?', [
                  { fact: 'The soil is clay.', note: 'Garden soil' },
                  { fact: 'It rains daily.', note: 'Nowhere' },
                ]),
                q('Which beds come first?', []),
              ],
            },
            { name: 'Water', about: '', questions: [q('Who waters it?', [])] },
          ],
        }),
      ],
      [
        'Suggest choices',
        JSON.stringify({
          say: '',
          question: {
            choices: [{ name: 'Raised' }, { name: 'Both', means: 'Half and half' }],
            suggest: 'Both',
            sure: 'low',
            because: 'It is a start.',
          },
        }),
      ],
      [
        'Search the web',
        () => ({
          text: JSON.stringify({
            facts: [
              { fact: 'Clay drains slowly.', title: 'Soils', url: 'https://soil.example/clay' },
              { fact: 'Made up.', title: 'None', url: 'https://nowhere.example/' },
            ],
          }),
          sources: [{ url: 'https://soil.example/clay', title: 'Soils' }],
        }),
      ],
      ['Look at this picture', '{"about":"a wet lawn","words":""}'],
      ['What about the picture', 'I see.'],
    ];
    __reg.go('mission');
  });
  await settle(p);

  // private notes are named first. Going on without them leaves them out, and one answer is remembered for its folder
  await press('Let Claude suggest a plan');
  say('asked', await asked());
  await shot('may-ask');
  await p.keyboard.press('Escape');
  await settle(p);
  say('closed', [await calls(), await p.textContent('#toast')]);
  await press('Let Claude suggest a plan');
  await answer('Go on without', 'never dir');
  say('given', await given(['The soil is clay', 'beds flood in', 'Four hundred']));

  // a draft: nothing is saved until it is added, and a fact that names no note is dropped
  say('draft', await main());
  await shot('draft');
  say('saved yet', await p.evaluate(() => Object.keys(__store.missions).length));
  await press('Mission');
  say('kept aside', await p.textContent('.tk-miwaits'));
  await press('Look');
  await p.locator('.tk-midraft input').nth(1).uncheck();
  await press('Add 2 questions');
  say('added', await qs());
  await press('Undo');
  say('undone', [await qs(), await p.evaluate(() => __store.missions.m1.parts.length)]);

  // the folder answered Never is not asked about again; the other one is, until it is allowed
  await press('Let Claude suggest a plan');
  say('asked again', await asked());
  await answer('Allow', 'allow note');
  say('given', await given(['beds flood in', 'Four hundred']));
  await press('Add 3 questions');
  await press('Let Claude suggest more');
  say('asked a third time', await asked());
  say('nothing new', await p.textContent('#toast'));

  // choices for one question, with the suggestion on it
  await p.locator('.tk-mimain [data-part]').first().click();
  await settle(p);
  await p.locator('.tk-mirow', { hasText: 'Raised or level' }).click();
  await settle(p);
  say('suggested', await main());
  await press('Detail');
  await press('Let Claude suggest choices');
  say('choices', await main());
  await press('Add 1 choice');
  say('now', (await qs())[0]);

  // facts from the web: the question alone is sent, and a fact without a page from the search is dropped
  await press('Detail');
  await press('Look it up on the web');
  say('facts', await main());
  say('given', await given(['Raised or level', 'an hour a week', 'soil is clay']));
  await press('Add 1 fact');
  say('page', await p.$eval('.tk-miknown a', (a) => a.href));

  // an attachment is private as well
  await p.evaluate(() => {
    const q = Object.keys(__store.missions).find((k) => /^Raised/.test(__store.missions[k].text));
    __store.boardels = {
      n1: {
        topic: 't1',
        type: 'note',
        container: '~mission',
        mq: q,
        mqr: 'ask',
        text: 'Look at the lawn',
        x: 0,
        y: 0,
        createdAt: 5,
        rev: 1,
      },
    };
    __emit('boardels');
  });
  await settle(p);
  // nothing that Claude reads by itself holds it
  say(
    'read by itself',
    await p.evaluate(() =>
      [__missions.reads(), __missions.asks('Say: Look at the lawn today')].map((x) => /look at the lawn/i.test(x)),
    ),
  );
  const talk = async () => {
    await press('Discuss');
    await p.fill('#tkMiOwn', 'What about the picture?');
    await press('Ask Claude', '#dlg');
  };
  const told = () =>
    p.evaluate(() => {
      const mine = __calls.map((c) => JSON.stringify(c.msgs)).filter((t) => /think through one choice/.test(t));
      const t = mine[mine.length - 1];
      return [/Look at the lawn/.test(t), /You cannot see them/.test(t)];
    });
  await talk();
  say('asked', await asked());
  await answer('Go on without');
  say('told', await told());
  await press('Close', '#tkTalk');
  await talk();
  await answer('Allow', 'allow dir');
  say('told', await told());
  await press('Close', '#tkTalk');
  say('not kept', await p.evaluate(() => Object.keys(__store.comments || {}).length));

  // the list shows every answer, and changes it
  await press('Mission');
  await press('What Claude may read');
  await p.evaluate(() => document.querySelectorAll('.tk-may details').forEach((d) => (d.open = true)));
  const list = () =>
    p.$$eval('.tk-may select', (l) =>
      l.map((s) => s.getAttribute('aria-label').slice(16) + ': ' + s.selectedOptions[0].text),
    );
  say('list', await list());
  await shot('may-list');
  await p.getByLabel('Claude may read Garden diary').focus();
  await p.getByLabel('Claude may read Garden diary').selectOption('never');
  await settle(p);
  say('focus stays', await p.evaluate(() => document.activeElement.getAttribute('aria-label')));
  await press('Close', '#dlg');

  // words that name a private note stop when it is set to Never
  await p.evaluate(() => {
    window.__answers.unshift(['Garden diary say', 'No.']);
  });
  await p.locator('.tk-mimain [data-part]').first().click();
  await settle(p);
  await p.locator('.tk-mirow').first().click();
  await press('Discuss');
  await p.fill('#tkMiOwn', 'What does Garden diary say?');
  const before = await p.evaluate(() => __calls.length);
  await press('Ask Claude', '#dlg');
  say('never', [await p.evaluate((n) => __calls.length - n, before), await p.textContent('#toast')]);
  await press('Close', '#tkTalk');
  await p.evaluate(() => __reg.go('settings'));
  await settle(p);
  say('in Settings', await p.locator('#tkMayOpen').textContent());

  // a phone
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => __reg.go('mission'));
  await settle(p);
  await press('Mission');
  await press('What Claude may read');
  const fits = (scope) =>
    p.evaluate((s) => {
      const box = document.querySelector(s);
      return {
        wide: box.scrollWidth > box.clientWidth || document.documentElement.scrollWidth > innerWidth,
        small: [...box.querySelectorAll('.tk-may select, .tk-mimain button, .tk-midraft label')].filter(
          (e) => e.offsetParent && e.offsetHeight < 44,
        ).length,
      };
    }, scope);
  say('phone list', await fits('#dlg'));
  await shot('phone-may');
  await press('Close', '#dlg');
  await p.locator('.tk-mimain [data-part]').first().click();
  await settle(p);
  await p.locator('.tk-mirow').first().click();
  await press('Detail');
  await p.evaluate(() => {
    window.__answers.unshift([
      'Suggest choices',
      JSON.stringify({ question: { choices: [{ name: 'Neither', means: 'Leave it as it is' }] } }),
    ]);
  });
  await press('Let Claude suggest choices');
  say('phone draft', await fits('.tk-mi'));
  await shot('phone-draft');
  await press('Drop it');
  say('dropped', await p.locator('.tk-miwaits').count());
  say('errors', errs);
  await b.close();
})();
