// A picture put on a note, or right beside it, is part of that note (spec/56). It shows on the canvas and in the editor,
// goes back out from the menu, and a picture that others point to stays by itself.
(async () => {
  const kit = await require('./fixtures/note-kit.cjs')();
  const { b, errs, start, open, settle } = kit;
  const SVG = (c) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60" viewBox="0 0 120 60"><rect width="120" height="60" fill="${c}"/></svg>`;
  for (const touch of [false, true]) {
    const name = touch ? 'phone:' : 'computer:',
      { p } = await start({ touch });
    await p.evaluate((svg) => {
      const S = __store.boardels,
        pic = { topic: 't1', type: 'image', container: 'c0', by: 'you', svg, nw: 120, nh: 60, w: 120, h: 60 };
      S.a = { ...S.a, text: 'Open near the station', x: 30, y: 60, w: 160 };
      S.p1 = { ...pic, name: 'Hill', x: 30, y: 330 };
      S.p2 = { ...pic, name: 'Lake', x: 200, y: 330 };
      S.c = { topic: 't1', type: 'link', container: 'c0', from: 'a', to: 'p2', by: 'you' };
      __emit('boardels');
    }, SVG('#80B080'));
    await settle(p);
    const holds = () =>
      p.evaluate(() => {
        const E = Object.values(__store.boardels),
          pics = E.filter((e) => e.type === 'image').map((e) => e.name),
          n = E.find((e) => e.type === 'note');
        return (
          'note with ' +
          ((n.body || [])
            .map((x) => (x.name || x.t) + (x.on ? (x.on.b ? ' below the words' : ' in its place') : ''))
            .join(', ') || 'words only') +
          '; by themselves ' +
          pics.sort().join(', ')
        );
      });
    /* takes hold of a box near its corner, and lets go where its corner is to be, in canvas units */
    const put = async (id, x, y) => {
      const [from, to] = await p.evaluate(
        ([id, x, y]) => {
          const m = document.querySelector('#view svg.board').getScreenCTM(),
            r = document.querySelector('.drag[data-id="' + id + '"]>rect').getBoundingClientRect();
          return [
            [r.x + 14, r.y + 14],
            [m.e + x * m.a + 14, m.f + y * m.d + 14],
          ];
        },
        [id, x, y],
      );
      await p.mouse.move(...from);
      await p.mouse.down();
      await p.mouse.move(...to, { steps: 5 });
      await p.mouse.up();
      await settle(p);
    };
    const over = () =>
      p.evaluate(() => {
        const box = document.querySelector('.drag[data-id="a"]>rect').getBoundingClientRect(),
          pic = document.querySelector('.drag[data-id="a"] .imgpic').getBoundingClientRect(),
          words = [...document.querySelectorAll('.drag[data-id="a"]>text')].pop().getBoundingClientRect();
        return [
          pic.x >= box.x - 1 && pic.right <= box.right + 1 && pic.y >= box.y - 1 && pic.bottom <= box.bottom + 1,
          pic.y >= words.bottom - 2,
        ];
      });
    await put('p2', 210, 60);
    console.log(name, 'a picture with a link:', await holds());
    await put('p1', 40, 70);
    console.log(name, 'put on the words:', await holds());
    console.log(name, 'in the box, and clear of the words:', ...(await over()));
    await p.click('#toast button:has-text("Undo")');
    await settle(p);
    console.log(name, 'Undo:', await holds());
    await put('p1', 40, 128);
    console.log(name, 'put right below:', await holds());
    await p.evaluate(() => {
      const n = __store.boardels.a;
      __store.boardels.a = {
        ...n,
        text: n.text + ' and early in the day, before the first trains come',
        rev: (n.rev || 0) + 1,
      };
      __emit('boardels');
    });
    await settle(p);
    console.log(name, 'after more words:', ...(await over()));
    await open(p);
    const seen = await p.evaluate(() => {
      const w = document.querySelector('#tkFace .rich').getBoundingClientRect(),
        i = document.querySelector('#tkFace .tk-facepic').getBoundingClientRect(),
        f = document.querySelector('#tkFace').getBoundingClientRect();
      return [i.y >= w.bottom - 12, i.bottom <= f.bottom + 1, Math.round((i.width / i.height) * 10) / 10];
    });
    console.log(name, 'the editor shows it under the words, inside, as wide:', ...seen);
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#tkPzAdd')]);
    await chooser.setFiles({ name: 'Shop.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(SVG('#8080C0')) });
    await p.waitForFunction(() => document.querySelectorAll('#tkFace .tk-facepic').length === 2);
    await settle(p);
    console.log(name, 'one more from the editor:', await holds());
    await p.click('#dlg .dhead button:has-text("Close")');
    await p.waitForSelector('#dlg:not([open])', { state: 'attached' });
    await settle(p);
    console.log(name, 'pictures on the canvas:', await p.locator('.drag[data-id="a"] .imgpic').count());
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + (touch ? 'p' : 'c') + '.png' });
    if (!touch) {
      await p.click('.drag[data-id="a"]', { position: { x: 14, y: 14 } });
      await p.click('#tkElMenu [aria-label="More actions"]');
      await p.click('button:has-text("Take the pictures out"):visible');
      await settle(p);
      console.log(name, 'taken out:', await holds());
    }
  }
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
