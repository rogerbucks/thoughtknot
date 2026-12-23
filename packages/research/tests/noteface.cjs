// The editor shows a note as one surface (spec/56). A pen draws over the words, and a mouse or a finger draws in the
// room under them. What is drawn is in the same place on the canvas.
(async () => {
  const kit = await require('./fixtures/note-kit.cjs')();
  const { b, errs, start, open, settle } = kit;
  const near = (a, z, n) => Math.abs(a - z) <= n;
  /* where a word is, and the ink that is nearest to it, on the screen */
  const spot = (p, root, word) =>
    p.evaluate(
      ([root, word]) => {
        const el = document.querySelector(root),
          walk = document.createTreeWalker(el, 4),
          r = document.createRange();
        let w = null;
        for (let n = walk.nextNode(); n && !w; n = walk.nextNode()) {
          const i = n.data.indexOf(word);
          if (i < 0) continue;
          r.setStart(n, i);
          r.setEnd(n, i + word.length);
          w = r.getBoundingClientRect();
        }
        const ink = [...el.querySelectorAll('path.ink')].map((x) => x.getBoundingClientRect());
        ink.sort((a, z) => Math.abs(a.y - w.bottom) - Math.abs(z.y - w.bottom));
        const i = ink[0];
        return { x: w.x, y: w.y, w: w.width, h: w.height, ink: i && { x: i.x, y: i.y, w: i.width } };
      },
      [root, word],
    );
  const kept = (p) =>
    p.evaluate(() =>
      (__store.boardels.a.body || [])
        .filter((x) => x.on)
        .map((x) => x.s.length + (x.on.q ? ' on "' + x.on.q + '"' : x.on.b ? ' below the words' : ' free'))
        .join(', '),
    );
  for (const touch of [false, true]) {
    const name = touch ? 'phone' : 'computer',
      { p, ctx } = await start({ touch });
    await p.evaluate(() => {
      __store.boardels.a = {
        ...__store.boardels.a,
        text: 'Tea shop plan\n\nOpen near the station early',
        w: 200,
        body: null,
      };
      __emit('boardels');
    });
    await settle(p);
    await open(p);
    const cdp = await ctx.newCDPSession(p);
    const pen = async (...pts) => {
      const send = (type, [x, y]) =>
        cdp.send('Input.dispatchMouseEvent', {
          type,
          x,
          y,
          button: 'left',
          buttons: type === 'mouseReleased' ? 0 : 1,
          clickCount: 1,
          pointerType: 'pen',
        });
      await send('mousePressed', pts[0]);
      for (const q of pts.slice(1)) await send('mouseMoved', q);
      await send('mouseReleased', pts[pts.length - 1]);
      await settle(p);
    };
    const w = await spot(p, '#tkFace', 'station');
    await pen([w.x, w.y + w.h], [w.x + w.w / 2, w.y + w.h + 2], [w.x + w.w, w.y + w.h]);
    console.log(name, 'a pen under a word:', await kept(p));
    await p.click('#tkNote .tk-skbar >> role=button[name="Done"]');
    await settle(p);
    /* a press in the room under the words is for typing; a drag there draws */
    const pad = await p.locator('#tkNote .tk-facepad').boundingBox();
    await p.mouse.click(pad.x + 60, pad.y + 40);
    await settle(p);
    console.log(
      name,
      'a press under the words types:',
      await p.evaluate(() => !!document.activeElement.closest('.tk-npwords')),
      '|',
      await kept(p),
    );
    const top = () => p.evaluate(() => document.querySelector('#tkFace .rich').getBoundingClientRect().y),
      was = await top();
    await p.keyboard.type(' in the day');
    await settle(p);
    if (!touch) {
      /* the words are saved as the pen takes over, and stay where they are */
      const pad1 = await p.locator('#tkNote .tk-facepad').boundingBox();
      await p.mouse.move(pad1.x + 20, pad1.y + 20);
      await p.mouse.down();
      await p.waitForSelector('#tkNoteUndo');
      console.log(name, 'saved, and the words did not move:', near(await top(), was, 1));
      await p.mouse.up();
      await settle(p);
    }
    if (touch) await p.click('#tkPzSketch');
    await settle(p);
    const pad2 = await p.locator('#tkNote .tk-facepad').boundingBox();
    await p.mouse.move(pad2.x + 20, pad2.y + 20);
    await p.mouse.down();
    await p.mouse.move(pad2.x + 80, pad2.y + 60, { steps: 4 });
    await p.mouse.up();
    await settle(p);
    console.log(name, 'a drag there draws:', await kept(p));
    /* words that come before it move it along at once, before anything is saved */
    await p.click('#tkNote .tk-skbar >> role=button[name="Done"]');
    await settle(p);
    await p.keyboard.press('Control+Home');
    await p.keyboard.type('The new and much longer name of our ');
    await settle(p);
    const w2 = await spot(p, '#tkFace', 'station');
    console.log(
      name,
      'while typing, it stays with its word:',
      near(w2.ink.x, w2.x, 4) && near(w2.ink.y, w2.y + w2.h, 6),
    );
    await p.click('#dlg .dhead button:has-text("Close")');
    await p.waitForSelector('#dlg:not([open])', { state: 'attached' });
    await settle(p);
    const c = await spot(p, '#view .drag[data-id="a"]', 'station');
    console.log(name, 'the canvas shows it under the same word:', near(c.ink.x, c.x, 5) && near(c.ink.y, c.y + c.h, 6));
    console.log(
      name,
      'one box, no sketch apart:',
      await p.locator('#view .drag[data-id="a"] .tk-pzmark').count(),
      await kept(p),
    );
  }
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
