// A note made larger takes in the pictures and drawings it goes round, and one made smaller lets them go (spec/56). Its
// words stay, and so does a drawing on a word. Nothing moves on the canvas, and one Undo takes it back.
(async () => {
  const kit = await require('./fixtures/note-kit.cjs')();
  const { b, errs, start, settle } = kit;
  const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40" viewBox="0 0 60 40"><rect width="60" height="40" fill="#80B080"/></svg>';
  for (const touch of [false, true]) {
    const name = touch ? 'phone:' : 'computer:',
      { p } = await start({ touch });
    await p.evaluate((svg) => {
      const S = __store.boardels,
        at = { topic: 't1', container: 'c0', by: 'you' },
        pic = { ...at, type: 'image', svg, nw: 60, nh: 40, w: 60, h: 40 },
        line = (i) => ({ i, c: '#1C1C1E', w: 30, p: [100, 100, 900, 300] });
      S.a = { ...S.a, text: 'Open near the station', x: 30, y: 60, w: 120, h: 60 };
      S.p1 = { ...pic, name: 'Hill', x: 40, y: 200 };
      S.p2 = { ...pic, name: 'Lake', x: 130, y: 200 };
      S.p3 = { ...pic, name: 'Far', x: 40, y: 420 };
      S.c = { ...at, type: 'link', from: 'p2', to: 'p3' };
      S.d = {
        ...at,
        type: 'note',
        text: '',
        x: 200,
        y: 80,
        body: [{ id: 'k1', t: 'sketch', h: 0.5, on: { x: 0, y: 0, w: 60 }, s: [line('s1')] }],
      };
      __emit('boardels');
    }, SVG);
    await settle(p);
    const holds = () =>
      p.evaluate(() => {
        const E = Object.entries(__store.boardels),
          a = __store.boardels.a,
          say = (l) => l.sort().join(', ') || 'nothing';
        return (
          'holds ' +
          say((a.body || []).map((x) => x.name || 'drawing')) +
          '; by themselves ' +
          say(E.filter(([id, e]) => id !== 'a' && e.type !== 'link').map(([, e]) => e.name || 'drawing'))
        );
      });
    /* where each picture and drawing is on the canvas, and where the words begin */
    const places = () =>
      p.evaluate(() => {
        const m = document.querySelector('#view svg.board').getScreenCTM(),
          at = (el) => {
            const r = el.getBoundingClientRect();
            return [Math.round((r.x - m.e) / m.a), Math.round((r.y - m.f) / m.d)];
          };
        return JSON.stringify({
          words: at(document.querySelector('.drag[data-id="a"]>text')),
          pics: [...document.querySelectorAll('#view svg.board .imgpic')]
            .map(at)
            .sort((a, c) => a[0] - c[0] || a[1] - c[1]),
          ink: [...document.querySelectorAll('#view svg.board .inklayer path')].map(at),
        });
      });
    const near = (a, c) => {
      const flat = (v) => v.match(/-?\d+/g).map(Number);
      const x = flat(a),
        y = flat(c);
      return x.length === y.length && x.every((v, i) => Math.abs(v - y[i]) <= 2);
    };
    let said = '';
    /* drags one edge of the note to x or y, in canvas units */
    const edge = async (side, to) => {
      await p.mouse.move(1, 1);
      const g = p.locator('.drag[data-id="a"]');
      const [from, end] = await g.evaluate(
        (el, [side, to]) => {
          const m = document.querySelector('#view svg.board').getScreenCTM(),
            h = el.querySelector('.rsz[data-edge="' + side + '"]').getBoundingClientRect(),
            /* clear of the link dots, which are in the middle of a side */
            x = h.x + (side === 'b' || side === 't' ? h.width / 5 : h.width / 2),
            y = h.y + (side === 'r' || side === 'l' ? h.height / 5 : h.height / 2),
            r = el.querySelector('rect').getBoundingClientRect(),
            dx = side === 'r' ? m.e + to * m.a - r.right : side === 'l' ? m.e + to * m.a - r.x : 0,
            dy = side === 'b' ? m.f + to * m.d - r.bottom : side === 't' ? m.f + to * m.d - r.y : 0;
          return [
            [x, y],
            [x + dx, y + dy],
          ];
        },
        [side, to],
      );
      await p.mouse.move(...from);
      await p.mouse.down();
      await p.keyboard.down('Control');
      await p.mouse.move(...end, { steps: 5 });
      said = await p.locator('#draghint').innerText();
      await p.mouse.up();
      await p.keyboard.up('Control');
      await settle(p);
    };
    const undo = async () => {
      await p.click('#toast button:has-text("Undo")');
      await settle(p);
    };
    const first = await places();
    await edge('b', 260);
    console.log(name, 'taller, over the picture:', await holds());
    console.log(name, 'said while dragging:', said.split(' \u00b7 ').pop());
    console.log(name, 'nothing moved:', near(first, await places()));
    await undo();
    console.log(name, 'Undo:', await holds());
    await edge('r', 290);
    console.log(name, 'wider, over the drawing:', await holds());
    console.log(name, 'nothing moved:', near(first, await places()));
    await edge('b', 260);
    console.log(name, 'taller as well:', await holds());
    const seen = await p.evaluate(() => {
      const r = document.querySelector('.drag[data-id="p2"]').getBoundingClientRect(),
        top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).closest('.drag');
      return top.getAttribute('data-id') === 'p2';
    });
    console.log(name, 'a picture with a link stays by itself, and in sight:', seen);
    const all = await places();
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + (touch ? 'p' : 'c') + '.png' });
    await edge('b', 150);
    console.log(name, 'shorter again:', await holds());
    console.log(name, 'nothing moved:', near(all, await places()));
    await undo();
    await edge('r', 160);
    console.log(name, 'narrower again:', await holds());
    /* a line right under a word is on that word, so it stays however small the note gets */
    await p.evaluate(() => {
      const n = __store.boardels.a,
        on = { x: 20, y: 40, w: 60, q: 'station', n: 0, dx: 4, dy: 14 },
        s = [{ i: 's9', c: '#1C1C1E', w: 30, p: [10, 20, 900, 40] }];
      __store.boardels.a = { ...n, body: [{ id: 'k9', t: 'sketch', h: 0.1, on, s }], rev: (n.rev || 0) + 1 };
      __emit('boardels');
    });
    await settle(p);
    await edge('b', 105);
    await edge('r', 125);
    console.log(name, 'a line under a word, in the smallest note:', await holds());
    /* the picture joined first, and the drawing is above it */
    await p.evaluate((svg) => {
      const n = __store.boardels.a,
        s = [{ i: 's8', c: '#1C1C1E', w: 30, p: [10, 20, 900, 40] }],
        body = [
          { id: 'k7', t: 'image', name: 'Hill', svg, nw: 60, nh: 40, on: { x: 10, y: 60, w: 60, b: 1 } },
          { id: 'k8', t: 'sketch', h: 0.5, on: { x: 10, y: 8, w: 60, b: 1 }, s },
        ];
      __store.boardels.a = { ...n, body, rev: n.rev + 1 };
      __emit('boardels');
      __ol.setMode('p1', 'document');
    }, SVG);
    await p.waitForSelector('#view .tk-docel[data-id="a"] figure >> nth=1');
    await settle(p);
    console.log(
      name,
      'Document has them from the top down:',
      await p.$$eval('#view .tk-docel[data-id="a"] figure', (l) =>
        l.map((f) => (f.classList.contains('tk-docdrawn') ? 'drawing' : 'picture')).join(', '),
      ),
    );
    console.log(name, 'its words:', await p.evaluate(() => __store.boardels.a.text));
  }
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})();
