// spec/65: what a model on this Mac wrote from a private note is as private as the note. Claude gets it only with a yes,
// and the model can talk a question over in a conversation of its own.
// Spec section 81: test_research_app_local_private proves research_app_local_private.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
const fs = require('fs');
const path = require('path');
(async () => {
  for (const f of ['tests/native-host.js', 'native/store-bridge.js'])
    fs.copyFileSync(path.join(__dirname, '..', f), path.join(OUT, path.basename(f)));
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="native-host.js"></script><script src="store-bridge.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => {
    window.__tkModels = ['small:1b'];
    /* with these two the page offers its own test reads */
    window.__calls = [];
    window.__store = {};
    localStorage.setItem('rb.missionai', JSON.stringify({ suggest: 'small:1b', discuss: 'small:1b' }));
  });
  const say = (label, x) => console.log(label + ': ' + (typeof x === 'string' ? x : JSON.stringify(x)));
  const press = async (name, scope = '.tk-mi') => {
    await p.locator(scope).getByRole('button', { name, exact: true }).first().click();
    await settle(p);
  };
  const ask = 'dialog.tk-mayask[open]';
  const asksAbout = () => p.locator(ask + ' li b').allTextContents();
  /* who is asked, and which of the private words went along */
  const sent = async () => {
    await p.waitForFunction(() => __tkClaude.length === 1);
    return p.evaluate(() => {
      const t = JSON.stringify(__tkClaude[0].turns);
      return {
        to: __tkClaude[0].model || 'Claude',
        question: t.includes('How will the wet beds drain'),
        part: t.includes('Drainage'),
        own: t.includes('Raised or level beds'),
      };
    });
  };
  const answer = async (o) => {
    await p.evaluate((x) => __tkAnswer({ text: typeof x === 'string' ? x : JSON.stringify(x) }), o);
    await settle(p);
  };
  const open = async (part) => {
    await press('Mission');
    await p.locator('.tk-mimain [data-part]').nth(part).click();
    await settle(p);
    await p.locator('.tk-mirow').first().click();
    await settle(p);
    await press('Detail');
  };
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await settle(p);
  await p.evaluate(() => {
    __tkPut(__tkHome + 'items/h1', {
      topic: 't1',
      kind: 'document',
      ref: 'D1',
      name: 'Garden diary',
      definition: 'The beds flood in June.',
      status: 'not checked',
      ext: { ref: 'obsidian://open?vault=Home&file=Garden%20diary', feed: 'f', hash: '1' },
    });
    __tkPut(__tkHome + 'missions/m1', {
      topic: 't1',
      name: 'Plan the garden',
      goal: 'A garden that needs an hour a week.',
      parts: [{ id: 'p1', name: 'Beds', about: '' }],
      createdAt: 1,
      rev: 1,
    });
    __tkPut(__tkHome + 'missions/q1', {
      topic: 't1',
      mission: 'm1',
      part: 'p1',
      at: 1,
      text: 'Raised or level beds?',
      state: 'answered',
      pick: 'a',
      opts: [
        { id: 'a', name: 'Raised' },
        { id: 'b', name: 'Level' },
      ],
      known: [],
      createdAt: 2,
      rev: 1,
    });
    location.hash = '#mission';
  });
  await p.waitForFunction(() => /Plan the garden|Raised or level/.test(document.body.innerText));
  await settle(p);
  await press('Mission');

  // the model reads the note and writes a part and a question from it
  await press('Let small:1b suggest more');
  await press('Allow', ask);
  await sent();
  await answer({
    say: 'Drain first.',
    parts: [
      {
        name: 'Drainage',
        about: 'The wet beds near the fence.',
        questions: [{ text: 'How will the wet beds drain each June?', choices: [{ name: 'Ditch' }, { name: 'Pipe' }] }],
      },
    ],
  });
  await press('Add 1 question');

  // Claude is asked about the person's own question. Without a yes, the part and the question stay out
  await open(0);
  await press('Challenge my answer');
  say('asks about', await asksAbout());
  await press('Go on without', ask);
  say('without', await sent());
  await answer({ say: 'It holds.', points: [] });
  await press('Challenge my answer');
  await press('Allow', ask);
  say('with a yes', await sent());
  await answer({ say: 'It holds.', points: [] });

  // about the written question itself nothing can be left out, so nothing goes
  await open(1);
  say('told', await p.textContent('#tkMiPriv'));
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/private.png' });
  await press('Look it up on the web');
  await press('Go on without', ask);
  await p.waitForFunction(() => /Nothing was sent/.test(document.getElementById('toast').textContent));
  say('stopped', [await p.textContent('#toast'), await p.evaluate(() => __tkClaude.length)]);

  // the same words are found when they are used elsewhere in the app
  say(
    'found elsewhere',
    await p.evaluate(() =>
      JSON.parse(window.__missions.asks('Please improve: How will the wet beds drain each June')).map((x) => x.name),
    ),
  );

  // the model talks it over. Claude then starts a conversation of its own
  const discuss = async (who, text) => {
    await press('Discuss');
    await p.fill('#tkMiOwn', text);
    await press('Ask ' + who, '#dlg');
    await press('Allow', ask);
    return sent();
  };
  say('talk', await discuss('small:1b', 'What is cheapest?'));
  await answer('A ditch costs least on that slope.');
  say('says', await p.locator('#tkTalkLog .bub').allTextContents());
  say('picks', await p.locator('#tkTalk .tk-talkpicks button').allTextContents());
  await press('Close', '#tkTalk');
  await p.evaluate(() => localStorage.removeItem('rb.missionai'));
  say('talk', await discuss('Claude', 'And what lasts?'));
  say('kept apart', await p.evaluate(() => !/ditch costs least/.test(JSON.stringify(__tkClaude[0].turns))));
  await answer('A pipe.');
  await press('Close', '#tkTalk');

  // once the note is no longer private, neither are the words
  await p.evaluate(() => {
    const at = __tkHome + 'items/h1';
    __tkPut(at, {
      topic: 't1',
      kind: 'document',
      ref: 'D1',
      name: 'Garden diary',
      definition: 'The beds flood in June.',
      status: 'not checked',
    });
  });
  await p.waitForFunction(() => !document.getElementById('tkMiPriv'));
  say('cleared', await p.evaluate(() => !document.getElementById('tkMiPriv')));
  say('errors', errs);
  await b.close();
})();
