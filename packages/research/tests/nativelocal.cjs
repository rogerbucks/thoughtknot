// spec/65 and spec/64: in the Mac app a model on that Mac can do a mission's jobs in Claude's place. The page runs over
// native/store-bridge.js. A chosen model that is gone never falls back to Claude.
// Spec section 81: test_research_app_local_ai proves research_app_local_ai.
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
  const say = (label, x) => console.log(label + ': ' + (typeof x === 'string' ? x : JSON.stringify(x)));
  const press = async (name, scope = '.tk-mi') => {
    await p.locator(scope).getByRole('button', { name, exact: true }).first().click();
    await settle(p);
  };
  const asked = async () => {
    await p.waitForFunction(() => __tkClaude.length === 1);
    return p.evaluate(() => [__tkClaude[0].model || 'Claude', __tkClaude[0].json, __tkClaude[0].web]);
  };
  const answer = async (o) => {
    await p.evaluate((x) => __tkAnswer(x.error ? x : { text: JSON.stringify(x) }), o);
    await settle(p);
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

  // with no model on this Mac, the list says how to get one
  await press('Which AI helps');
  await p.waitForSelector('.tk-miwho select');
  say('none', [await p.locator('.tk-miwho option').allTextContents(), await p.locator('.tk-miwho a').count()]);
  await press('Close', '#dlg');
  await p.evaluate(() => (window.__tkModels = ['small:1b']));
  await press('Which AI helps');
  await p.waitForSelector('.tk-miwho select');
  say('one', await p.locator('.tk-miwho select').first().locator('option').allTextContents());
  await p.locator('.tk-miwho select').first().selectOption('small:1b');
  await settle(p);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/who.png' });
  await press('Close', '#dlg');

  // the model is named on the button, in the question about a private note, and on what it suggested
  await press('Let small:1b suggest more');
  const ask = 'dialog.tk-mayask[open]';
  say('private', [
    await p.locator(ask + ' h2').textContent(),
    await p
      .locator(ask + ' p')
      .first()
      .textContent(),
    (await p.locator(ask + ' select').count()) + ' lasting answers',
  ]);
  await press('Allow', ask);
  say('asked', await asked());
  say('given the note', await p.evaluate(() => /beds flood in June/.test(__tkClaude[0].turns[0].content)));
  await answer({
    say: 'Water next.',
    parts: [{ name: 'Water', questions: [{ text: 'Who waters it?', choices: [] }] }],
  });
  say('draft', await p.textContent('.tk-miwhere'));
  await press('Drop it');

  // the challenge was not given to it, so Claude does that
  await p.locator('.tk-mimain [data-part]').first().click();
  await settle(p);
  await p.locator('.tk-mirow').first().click();
  await settle(p);
  await press('Detail');
  await press('Challenge my answer');
  say('private for Claude', await p.locator(ask + ' h2').textContent());
  await press('Go on without', ask);
  say('asked', await asked());
  await answer({ say: 'It holds.', points: [] });
  // a web search is Claude's, after the app's own question about the service
  await press('Look it up on the web');
  say('web', await p.locator('dialog[open] h2').first().textContent());
  await p.locator('dialog[open] .frow .primary').first().click();
  say('asked', await asked());
  await answer({ facts: [] });

  // the model is gone: the request still names it, and the failure is said in words. Claude is not asked instead
  await p.evaluate(() => (window.__tkModels = []));
  await press('Let small:1b suggest choices');
  await press('Allow', ask);
  say('asked', await asked());
  await answer({ error: { code: 'upstream_error', message: 'small:1b does not answer on this Mac.' } });
  say('gone', [await p.textContent('#toast'), await p.evaluate(() => __tkClaude.length)]);
  await press('Mission');
  await press('Which AI helps');
  await p.waitForSelector('.tk-miwho select');
  say('listed', await p.locator('.tk-miwho select').first().locator('option').allTextContents());
  await p.setViewportSize({ width: 390, height: 844 });
  await settle(p);
  say(
    'phone width',
    await p.evaluate(() => ({
      wide: dlg.scrollWidth > dlg.clientWidth,
      small: [...document.querySelectorAll('.tk-miwho select')].filter((e) => e.offsetHeight < 44).length,
    })),
  );
  say('errors', errs);
  await b.close();
})();
