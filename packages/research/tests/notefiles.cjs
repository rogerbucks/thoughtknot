// Photos and files in a note: chosen, pasted and dropped, then read in Document, exports and on the canvas.
const zlib = require('zlib');
(async () => {
  const { b, errs, start, board, open, says, body, shows, press, undo, close, fits, settle } =
    await require('./fixtures/note-kit.cjs')();
  // a real one-colour PNG, so the browser reads its size
  const chunk = (type, data) => {
    const len = Buffer.alloc(4),
      crc = Buffer.alloc(4),
      x = Buffer.concat([Buffer.from(type), data]);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(zlib.crc32(x));
    return Buffer.concat([len, x, crc]);
  };
  const png = (w, h) => {
    const head = Buffer.alloc(13);
    head.writeUInt32BE(w, 0);
    head.writeUInt32BE(h, 4);
    head.set([8, 2, 0, 0, 0], 8);
    const row = Buffer.alloc(1 + w * 3, 120);
    row[0] = 0;
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', head),
      chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  };
  const photo = { name: 'Badge reader.png', mimeType: 'image/png', buffer: png(600, 300) };
  const text = { name: 'Policy.txt', mimeType: 'text/plain', buffer: Buffer.from('Access is reviewed each year.') };
  const choose = async (p, files) => {
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#tkPzAdd')]);
    await chooser.setFiles(files);
    await p.waitForFunction(() => {
      const t = (document.querySelector('#tkNoteSay span') || {}).textContent || '';
      return t && !/^Adding|^Document added/.test(t);
    });
    await settle(p);
  };
  const kinds = async (p) =>
    (await body(p)).map((x) =>
      [x.t, x.name || x.text, x.nw ? x.nw + 'x' + x.nh : '', x.cue ? '@' + x.cue.t : ''].join(' ').trim(),
    );

  const { ctx, p } = await start();
  await open(p);
  await choose(p, [photo, text]);
  console.log('added', JSON.stringify(await kinds(p)), '|', await says(p));
  console.log('shows', JSON.stringify(await shows(p)), '|', await p.innerText('.tk-pzfwords'));
  await undo(p);
  console.log('one Undo', JSON.stringify(await kinds(p)));

  // ---------- a file that cannot be kept is named, and the others still go in ----------
  await p.evaluate(() => {
    const up = __assets.upload;
    __assets.upload = (f) => (/zip/.test(f.type) ? Promise.reject(new Error('type')) : up(f));
  });
  await choose(p, [{ name: 'All.zip', mimeType: 'application/zip', buffer: Buffer.from('x') }, photo, text]);
  console.log('kept what it could', JSON.stringify(await kinds(p)), '|', await says(p));
  console.log(
    'one document, not two',
    await p.evaluate(() => Object.keys(__store.sources).filter((k) => __store.sources[k].how === 'file').length),
  );

  // ---------- described, pasted, and added while talking ----------
  await p.fill('.tk-pzalt', 'The reader by the north door');
  await p.click('#tkNoteTitle');
  await settle(p);
  console.log('described', (await body(p))[0].alt, '|', await p.getAttribute('.tk-pzpic', 'alt'));
  await p.evaluate(() => __at(0));
  await p.click('#tkPzTalk');
  await p.evaluate(() => __at(7));
  await p.evaluate(
    async (bytes) => {
      const t = new DataTransfer();
      t.items.add(new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' }));
      document
        .querySelector('#tkNote .inl.rich')
        .dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true }));
    },
    [...png(20, 20)],
  );
  await p.waitForFunction(() => __store.boardels.a.body.length === 3);
  await settle(p);
  console.log('pasted while talking', JSON.stringify(await kinds(p)));
  await p.evaluate(() => {
    __at(9);
    __dictSay('This is the reader.');
  });
  await settle(p);
  await press(p, '#tkPzTalk');
  console.log('in order', JSON.stringify(await shows(p)));

  // ---------- read elsewhere ----------
  await close(p);
  console.log('on the canvas:', await p.textContent('.tk-pzmark title'));
  const reads = await p.evaluate(() => __pieces.reads('a', 'p1'));
  for (const k of Object.keys(reads)) console.log(k, /north door/.test(reads[k]), /Policy\.txt/.test(reads[k]));
  await open(p);
  await press(p, '.tk-pzfile button');
  await p.waitForSelector('.rdp');
  console.log('Read opens it', await p.innerText('.rdp'));
  console.log(
    'an address that is not its own store is refused',
    await p.evaluate(() =>
      __gw.gw
        .patch('boardels', 'a', { body: [{ id: 'bx', t: 'image', asset: 'as1', src: 'http://x.test/a.png' }] })
        .then(
          () => 'saved',
          (e) => e.message,
        ),
    ),
  );
  await p.evaluate(() => {
    delete __store.sources[Object.keys(__store.sources).find((k) => __store.sources[k].how === 'file')];
    __emit('sources');
  });
  await board(p);
  await open(p);
  console.log('deleted document:', (await p.innerText('.tk-pzfile')).replace(/\s+/g, ' '));
  await ctx.close();

  // ---------- a phone ----------
  const q = (await start({ touch: true })).p;
  await open(q);
  await choose(q, [photo, text]);
  console.log('phone fits', await fits(q));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
