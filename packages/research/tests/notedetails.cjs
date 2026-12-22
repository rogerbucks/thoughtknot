// What Claude reads about each piece of a note, Find in the note, and Summarise.
(async () => {
  const { b, errs, start, open, says, body, shows, press, undo, close, fits, settle } =
    await require('./fixtures/note-kit.cjs')();
  const seed = (p) =>
    p.evaluate(() => {
      __store.boardels.a.body = [
        { id: 'b1', t: 'text', text: 'Ask Finance about the budget.' },
        { id: 'b2', t: 'voice', at: 1, secs: 9, p: [{ t: 2, x: 'Nobody owns the exceptions.' }] },
        {
          id: 'b3',
          t: 'image',
          name: 'Whiteboard',
          alt: '',
          nw: 40,
          nh: 20,
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="teal"/></svg>',
        },
      ];
      __emit('boardels');
    });
  const answers = (p) =>
    p.evaluate(() => {
      window.__asked = [];
      const say = (f) => (txt) => {
        __asked.push(txt);
        return f(txt);
      };
      window.__answers = [
        [
          '^You describe the pieces',
          say(() =>
            JSON.stringify([
              { id: 'b1', about: 'A question on money' },
              { id: 'b2', about: 'Exceptions have no owner' },
              { id: 'zz', about: 'Not one of them' },
            ]),
          ),
        ],
        [
          '^Look at this picture from a note',
          say(() => JSON.stringify({ about: 'A sketch of the approval flow', words: 'START > CHECK' })),
        ],
        [
          '^Summarise this note',
          say((t) => 'Exceptions need an owner.\n\n- Ask Finance' + (/legal/i.test(t) ? '\n- Ask Legal' : '')),
        ],
      ];
    });
  const meta = async (p) =>
    (await body(p)).map((x) =>
      x.m ? x.m.about + '/' + (x.m.words || '') + '/' + x.m.by + (x.m.ok ? ' ok' : '') : '-',
    );
  const said = (p) =>
    p.waitForFunction(() => !/reading|Summarising/.test((document.querySelector('#tkNoteSay span') || {}).textContent));

  const { ctx, p } = await start({ init: [() => (window.__limits = { images: { maxCount: 4, maxBytes: 5e6 } })] });
  await seed(p);
  await answers(p);
  await open(p);
  console.log('details wait', await p.locator('.tk-pzdetail:visible').count());
  await press(p, '#tkPzDetails');
  console.log('details show', await p.locator('.tk-pzdetail:visible').count());

  // ---------- typed by a person, then filled in by Claude ----------
  const about = (n) => '.tk-pz:nth-child(' + n + ') [data-k="about"]';
  await p.fill(about(1), 'Budget for the review');
  await p.click('#tkNoteTitle');
  await settle(p);
  console.log('typed', JSON.stringify(await meta(p)));
  await p.click('#tkPzFill');
  await said(p);
  await settle(p);
  console.log('filled in', JSON.stringify(await meta(p)), '|', await says(p));
  console.log(
    'only the empty ones were sent',
    await p.evaluate(() => !/budget/.test(__asked.find((x) => /^You describe/.test(x)))),
  );
  console.log(
    'marked',
    JSON.stringify(
      await p.$$eval('.tk-pzdetail .pill', (x) => x.filter((e) => e.offsetWidth).map((e) => e.textContent)),
    ),
  );
  await press(p, '.tk-pz:nth-child(3) .tk-pzdetail [data-k="ok"]');
  console.log('checked', (await meta(p))[2]);
  await undo(p);
  console.log('undone', (await meta(p))[2]);
  const reads = await p.evaluate(() => __pieces.reads('a', 'p1'));
  console.log(
    'Claude and search read them',
    /approval flow/.test(reads.claude),
    /START > CHECK/.test(reads.search),
    /not checked/.test(reads.claude),
  );

  // ---------- Find ----------
  await press(p, '#tkPzDetails');
  await press(p, '#tkPzFind');
  const found = async (q) => {
    await p.fill('#tkPzQ', q);
    await settle(p);
    const dim = await p.$$eval('.tk-pz', (x) => x.map((e) => (e.classList.contains('tk-pzdim') ? 'faded' : 'found')));
    console.log(
      'find',
      q,
      JSON.stringify(dim),
      await p.innerText('.tk-pzfind span'),
      '| details open',
      await p.locator('.tk-pzdetail:visible').count(),
    );
  };
  await found('exceptions');
  await found('approval');
  await found('zebra');
  await p.fill('#tkPzQ', 'e');
  await p.press('#tkPzQ', 'Enter');
  await p.press('#tkPzQ', 'Enter');
  console.log(
    'Enter goes on',
    await p.evaluate(() => [...document.querySelectorAll('.tk-pzhit')].map((e) => e.getAttribute('aria-label'))),
  );
  await p.press('#tkPzQ', 'Escape');
  console.log(
    'Escape ends it',
    await p.locator('.tk-pzfind, .tk-pzdim, .tk-pzhit').count(),
    '| open',
    await p.isVisible('#tkNote'),
  );

  // ---------- Summarise ----------
  const sum = async () => {
    await p.click('#tkPzSum');
    await said(p);
    await settle(p);
  };
  const last = async () => {
    const x = (await body(p)).pop();
    return x.t + ' ' + x.by + ' ' + x.text.replace(/\n+/g, ' ');
  };
  await sum();
  console.log('summary', await last(), '|', await says(p), '|', JSON.stringify(await shows(p)));
  const old = () => p.isVisible('.tk-pz:last-child .tk-pzinfo :text("The note changed since.")');
  console.log('up to date', !(await old()));
  await p.click('.tk-pz:nth-child(1) .inl.rich');
  await p.keyboard.press('Control+End');
  await p.keyboard.type(' And legal.');
  await p.click('#tkNoteTitle');
  await settle(p);
  console.log('says the note changed', await old());
  await sum();
  console.log('made again in place', (await body(p)).length, await last());
  await undo(p);
  console.log('undone', await last());
  await p.click('.tk-pz:last-child .inl.rich');
  await p.keyboard.press('Control+End');
  await p.keyboard.type(' Mine');
  await p.click('#tkNoteTitle');
  await settle(p);
  await sum();
  console.log(
    'a summary you changed stays',
    (await body(p))
      .slice(3)
      .map((x) => x.by)
      .join(', '),
  );
  await p.evaluate(() => (window.__answers = [['^Summarise', () => Promise.reject(new Error('Claude is busy'))]]));
  await sum();
  console.log('a failure adds nothing', (await body(p)).length, '|', await says(p));
  await close(p);
  await ctx.close();

  // ---------- a phone, without Claude ----------
  const q = (await start({ touch: true, init: [() => (window.__noClaude = 1)] })).p;
  await seed(q);
  await open(q);
  await press(q, '#tkPzDetails');
  console.log('phone fits', await fits(q), '| Claude is not offered', !(await q.isVisible('#tkPzFill')));
  await press(q, '#tkPzSum');
  console.log(await says(q));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
