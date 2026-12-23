// A sketch inside a note (spec/47): drawing, rubbing out, Undo, the time of a stroke, and where the sketch shows.
(async () => {
  const kit = await require('./fixtures/note-kit.cjs')();
  const { b, errs, start, open, says, body, press: push, fits, settle } = kit;
  const sketch = (p, id = 'a') =>
    p.evaluate((i) => {
      const l = ((__store.boardels[i] || {}).body || []).filter((x) => x.t === 'sketch');
      const say = (x) => (x.h ? 'highlighter' : 'pen') + (x.cue ? ' at ' + x.cue.t + 's' : '');
      return l.map((b) => b.s.length + ' strokes: ' + b.s.map(say).join(', ')).join(' | ') || 'no sketch';
    }, id);
  const draw = async (p, pts, quick) => {
    const r = await p.evaluate(() => document.querySelector('#tkNote .tk-facepad').getBoundingClientRect().toJSON());
    /* the room grows with the drawing, so heights are parts of how high it was at first */
    p.high = p.high || r.height;
    const at = pts.map(([x, y]) => [r.x + x * r.width, r.y + y * p.high]);
    await p.mouse.move(...at[0]);
    await p.mouse.down();
    for (const q of at.slice(1)) await p.mouse.move(...q, { steps: 4 });
    await p.mouse.up();
    if (!quick) await settle(p);
  };
  const press = async (p, name) => {
    await p.click(`#tkNote .tk-skbar >> role=button[name="${name}"]`);
    await settle(p);
  };

  const { p } = await start({ init: [() => (window.__limits = { images: { maxCount: 4, maxBytes: 5e6 } })] });
  await open(p);
  await p.click('#tkPzSketch');
  await settle(p);
  console.log('open and empty:', await sketch(p));
  const bar = await p.$$eval('.tk-skbar button', (x) => x.map((e) => e.getAttribute('aria-label') || e.textContent));
  console.log('tools:', bar.join(', '));
  /* three strokes with no wait between them */
  await draw(
    p,
    [
      [0.1, 0.3],
      [0.4, 0.3],
    ],
    true,
  );
  await draw(
    p,
    [
      [0.1, 0.5],
      [0.4, 0.5],
    ],
    true,
  );
  await draw(
    p,
    [
      [0.1, 0.7],
      [0.4, 0.7],
    ],
    true,
  );
  await settle(p);
  console.log('three quick strokes:', await sketch(p));
  await press(p, 'Highlighter');
  await draw(p, [
    [0.1, 0.4],
    [0.6, 0.4],
  ]);
  console.log('highlighter:', await sketch(p));
  await press(p, 'Eraser');
  await draw(p, [
    [0.25, 0.65],
    [0.25, 0.9],
  ]);
  console.log('rubbed in the middle:', await sketch(p));
  await press(p, 'Undo the last stroke');
  console.log('undone:', await sketch(p));

  // ---------- a broad brush is rubbed at its edge ----------
  const before = await p.evaluate(() => {
    const n = __store.boardels.a,
      old = n.body;
    n.body = old.map((x) =>
      x.t === 'sketch' ? { ...x, s: x.s.map((k, i) => (i ? k : { ...k, tip: 'chalk', w: 90 })) } : x,
    );
    n.rev = (n.rev || 0) + 1;
    __emit('boardels');
    return old;
  });
  await settle(p);
  await press(p, 'Eraser');
  /* just out of reach of a plain line of that width, and well on the chalk */
  const spot = await p.evaluate(() => {
    const r = document.querySelector('#tkFace path.ink.chalk').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, h: r.height };
  });
  await p.mouse.move(spot.x, spot.y - 60);
  await p.mouse.down();
  const reach = await p.evaluate(() => document.querySelector('.inkrub').getBoundingClientRect().width / 2);
  await p.mouse.up();
  await settle(p);
  const y = spot.y - reach - spot.h * 0.35;
  await p.mouse.move(spot.x - 1, y);
  await p.mouse.down();
  await p.mouse.move(spot.x + 1, y);
  await p.mouse.up();
  await settle(p);
  console.log('chalk, rubbed at its edge:', await sketch(p));
  /* the rub put the drawing together again: half the width of chalk is 1.2 times the width that is kept */
  console.log(
    'all of the chalk is inside its drawing:',
    await p.evaluate(() =>
      __store.boardels.a.body
        .filter((x) => x.t === 'sketch' && x.on)
        .every((b) =>
          b.s
            .filter((k) => k.tip === 'chalk')
            .every((k) => k.p.every((v, i) => v >= 1.2 * k.w - 1 && v <= (i % 2 ? 1000 * b.h : 1000) - 1.2 * k.w + 1)),
        ),
    ),
    await p.evaluate(() => JSON.stringify(__store.boardels.a.body).split('"chalk"').length - 1),
  );
  await p.evaluate((old) => {
    const n = __store.boardels.a;
    n.body = old;
    n.rev += 1;
    __emit('boardels');
  }, before);
  await settle(p);

  // ---------- someone else draws meanwhile ----------
  await press(p, 'Pen');
  await p.evaluate(() => {
    const n = __store.boardels.a,
      k = n.body.findIndex((x) => x.t === 'sketch'),
      more = { i: 'theirs', c: '#15803D', w: 4, p: [700, 100, 900, 100] };
    n.body = n.body.map((x, i) => (i === k ? { ...x, s: [...x.s, more] } : x));
    n.rev = (n.rev || 0) + 1;
    __emit('boardels');
  });
  await settle(p);
  await draw(p, [
    [0.6, 0.7],
    [0.9, 0.7],
  ]);
  console.log('with one from someone else:', await sketch(p));
  await press(p, 'Undo the last stroke');
  const has = () => p.evaluate(() => JSON.stringify(__store.boardels.a.body).includes('theirs'));
  console.log('Undo keeps theirs:', await sketch(p), await has());

  // ---------- while the note listens ----------
  await p.evaluate(() => __at(0));
  await p.click('#tkPzTalk');
  await p.evaluate(() => __at(7));
  await draw(p, [
    [0.6, 0.6],
    [0.9, 0.8],
  ]);
  await p.click('#tkPzTalk');
  await settle(p);
  console.log('timed:', await sketch(p));
  await press(p, 'Done');
  console.log('put away:', !(await p.isVisible('#tkNote .tk-skbar')));

  // ---------- the replay, and what Claude reads ----------
  const later = () => p.locator('#tkFace path.ink.tk-tllater').count();
  await p.click('#tkPzPlay');
  await p.waitForSelector('#tkPzReplay:not([hidden])');
  console.log('replay starts with strokes still to come:', (await later()) > 0);
  await p.waitForSelector('#tkPzReplay', { state: 'hidden' });
  console.log('at its end:', await later());
  await p.evaluate(() => {
    window.__answers = [
      ['^You describe the pieces', () => '[]'],
      ['^Look at this picture', () => '{"about":"Three lines","words":"PLAN"}'],
    ];
  });
  await push(p, '#tkPzDetails');
  await p.click('#tkPzFill');
  await p.waitForFunction(() => __store.boardels.a.body.some((x) => x.t === 'sketch' && x.m));
  await settle(p);
  const m0 = (await body(p)).find((x) => x.t === 'sketch').m;
  console.log('Claude looked:', m0.about, '/', m0.words, '/', m0.by, '|', await says(p));
  await push(p, '#tkPzDetails');

  // ---------- where it shows ----------
  await p.evaluate(() => __pieces.copy('a'));
  await settle(p);
  const copy = await p.evaluate(() => Object.keys(__store.boardels).find((k) => k !== 'a'));
  console.log('a copy:', await sketch(p, copy));
  await p.click('#dlg .dhead button:has-text("Close")');
  await p.waitForSelector('#dlg:not([open])', { state: 'attached' });
  await p.evaluate(() => {
    [...document.querySelectorAll('.pmodes button')].find((x) => x.textContent === 'Document').click();
  });
  await p.waitForSelector('.tk-docel svg.tk-sk');
  console.log('in the document:', await p.locator('.tk-docel[data-id="a"] svg.tk-sk path.ink').count(), 'strokes');
  console.log('errors', errs.length ? errs.join(' | ') : 'none');

  // ---------- a phone ----------
  const m = await start({ touch: true });
  await open(m.p);
  await m.p.tap('#tkPzSketch');
  await settle(m.p);
  const cdp = await m.ctx.newCDPSession(m.p);
  await m.p.locator('#tkNote .tk-facepad').scrollIntoViewIfNeeded();
  const r = await m.p.locator('#tkNote .tk-facepad').boundingBox();
  const send = (type, q) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: q ? [{ x: q[0], y: q[1] }] : [] });
  await send('touchStart', [r.x + 40, r.y + 40]);
  for (let i = 1; i < 8; i++) await send('touchMove', [r.x + 40 + i * 20, r.y + 40 + i * 6]);
  await send('touchEnd');
  await settle(m.p);
  console.log('phone:', await sketch(m.p));
  const wide = await fits(m.p);
  await m.p.click('#tkNote .tk-skbar >> role=button[name="Done"]');
  await settle(m.p);
  console.log('put away:', !(await m.p.isVisible('#tkNote .tk-skbar')));
  const free = await m.p.$eval('#tkFace svg.tk-sk', (e) => getComputedStyle(e).touchAction);
  console.log('fits:', wide, 'a finger scrolls again:', free !== 'none');
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
