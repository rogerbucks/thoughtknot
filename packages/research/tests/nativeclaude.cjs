// Claude's help in the Mac app (spec/64): the page asks through native/store-bridge.js, with no Claude runtime. A mission
// gets its plan that way, and the chat lets Claude use functions of the page. A failure reaches the person in words, and
// an app that cannot ask Claude offers no button.
// Spec section 81: test_research_app_mac_claude proves research_app_mac_claude.
// test_research_app_mac_claude_tools proves research_app_mac_claude_tools.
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
  const errs = [];
  const toMission = async (p) => {
    await loaded(p);
    await settle(p);
    await p.evaluate(() => void (location.hash = '#mission'));
    await settle(p);
  };
  const open = async (before) => {
    const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errs.push(m.text());
    });
    if (before) await p.addInitScript(before);
    await p.goto('file://' + OUT + '/index.html#overview');
    await toMission(p);
    await p.evaluate(() =>
      __tkPut(__tkHome + 'missions/m1', {
        topic: 't1',
        name: 'Plan the garden',
        goal: 'A garden that needs an hour a week.',
        parts: [],
        createdAt: 1,
        rev: 1,
      }),
    );
    await p.waitForFunction(() => /Plan the garden/.test(document.body.innerText));
    await settle(p);
    return p;
  };
  const p = await open();
  const suggest = p.getByRole('button', { name: 'Let Claude suggest a plan', exact: true }).first();
  console.log('--- a mission asks Claude for a plan, and the request reaches the native side');
  await suggest.click();
  await p.waitForFunction(() => __tkClaude.length === 1);
  console.log(
    await p.evaluate(() => {
      const m = __tkClaude[0];
      return [m.tier, 'web ' + m.web, m.images.length + ' pictures', /hour a week/.test(m.turns[0].content)].join(', ');
    }),
  );
  console.log('--- the answer comes back as a draft, and nothing is saved yet');
  await p.evaluate(() =>
    __tkAnswer({
      text: JSON.stringify({
        say: 'Beds first.',
        parts: [
          {
            name: 'Beds',
            about: 'What grows where',
            questions: [
              {
                text: 'Raised or level beds?',
                why: 'It decides what to buy.',
                choices: [{ name: 'Raised' }, { name: 'Level' }],
                suggest: 'Raised',
                sure: 'medium',
                because: 'It drains.',
                known: [],
              },
            ],
          },
        ],
      }),
    }),
  );
  await p.waitForFunction(() => /Raised or level beds/.test(document.body.innerText));
  const kept = () =>
    p.evaluate(() => {
      const all = __tkStore[__tkHome + 'missions'];
      return Object.keys(all).join() + ' with ' + all.m1.parts.length + ' parts';
    });
  console.log(await kept());
  console.log('--- a Claude Code with no sign-in says what to do, and the mission stays as it was');
  await p.goto('about:blank');
  await p.goto('file://' + OUT + '/index.html#overview');
  await toMission(p);
  await p.evaluate(() =>
    __tkPut(__tkHome + 'missions/m1', { topic: 't1', name: 'Plan the garden', goal: 'Small.', parts: [], rev: 1 }),
  );
  await suggest.click();
  await p.waitForFunction(() => __tkClaude.length === 1);
  await p.evaluate(() => __tkAnswer({ error: { code: 'session_expired', message: 'Open Terminal and sign in.' } }));
  await p.waitForFunction(() => /\S/.test(document.querySelector('#toast').innerText));
  console.log('toast: ' + (await p.innerText('#toast')));
  await settle(p);
  console.log('still offered: ' + (await suggest.isVisible()));
  console.log(await kept());
  console.log('--- a big picture is made small enough, and what a web search found comes back');
  const sent = await p.evaluate(async () => {
    const sample = await claude.use('sample'),
      c = document.createElement('canvas'),
      heard = [];
    c.width = 3136;
    c.height = 1000;
    const blob = await new Promise((ok) => c.toBlob(ok));
    const answer = sample('Look', {
      images: [blob],
      webSearch: true,
      modelTier: 'quick',
      onText: (t) => heard.push(t),
    });
    while (!__tkClaude.length) await new Promise((ok) => requestAnimationFrame(ok));
    const m = __tkClaude[0],
      img = new Image();
    img.src = 'data:' + m.images[0].type + ';base64,' + m.images[0].data;
    await img.decode();
    __tkAnswer({ text: 'Seen', sources: [{ url: 'https://example.org/a', title: 'A' }] });
    return { type: m.images[0].type, size: img.width + ' x ' + img.height, answer: await answer, heard };
  });
  console.log(JSON.stringify(sent));
  console.log('--- a request that holds a file that is no picture, or ends with no question, is not sent');
  console.log(
    await p.evaluate(async () => {
      const sample = await claude.use('sample'),
        code = (x) =>
          x.then(
            () => 'sent',
            (e) => e.code,
          );
      return [
        await code(sample('Hi', { images: new Blob(['x'], { type: 'image/png' }) })),
        await code(sample([{ role: 'assistant', content: 'Hi' }])),
        __tkClaude.length + ' waiting',
      ].join(', ');
    }),
  );
  console.log('--- the chat shows the answer as it is written, and Claude adds a question through the page');
  await p.evaluate(() => void (location.hash = '#claude'));
  await p.locator('#chatIn').fill('What should I ask first?');
  await p.locator('#chatSend').click();
  await p.waitForFunction(() => __tkClaude.length === 1);
  const said = () => p.locator('.bub.a').last().innerText();
  console.log(
    await p.evaluate(() => __tkClaude[0].live + ', ' + __tkClaude[0].tools.map((t) => t.name).includes('add_question')),
  );
  await p.evaluate(() => __tkHear('Let me look.'));
  // the host answers in a later step, as the app does, so the words are waited for
  await p.waitForFunction(() => [...document.querySelectorAll('.bub.a')].at(-1).textContent === 'Let me look.');
  console.log(await said());
  const ran = async (name, input) => {
    const n = await p.evaluate(() => __tkRan.length);
    await p.evaluate(([a, b]) => __tkRun(a, b), [name, input]);
    await p.waitForFunction((n) => __tkRan.length > n, n);
    return p.evaluate(() => __tkRan.at(-1));
  };
  const added = await ran('add_question', { text: 'Which way does the garden face?', why: 'Sun' });
  console.log(
    added.result,
    await p.evaluate(() => Object.values(__tkStore[__tkHome + 'questions']).some((q) => /garden face/.test(q.text))),
  );
  console.log(
    'a function that fails: ' + (await ran('add_relationship', { from: 'A', to: 'B', label: 'maps to' })).error,
  );
  await p.evaluate(() => __tkAnswer({ text: 'Let me look. I added one question.' }));
  await p.waitForFunction(() => /added one question/.test(document.body.innerText));
  await settle(p);
  console.log(await said());
  console.log('--- an app that cannot ask Claude, as on an iPhone, offers no such button');
  const q = await open(() => {
    window.__tkNoClaude = true;
  });
  console.log(await q.evaluate(async () => String(await claude.use('sample'))));
  console.log('buttons: ' + (await q.getByRole('button', { name: 'Let Claude suggest a plan', exact: true }).count()));
  console.log('errors', errs);
  await b.close();
})();
