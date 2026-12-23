// The pictures of a page are in its PowerPoint file: each one a picture of its own, and nothing private with them.
const { chromium, out: OUT, loaded, settle } = require('./pw.cjs');
const fs = require('fs');
/* the parts of a file packed without compression */
const unzip = (buf) => {
  const parts = {};
  for (let at = 0; buf.readUInt32LE(at) === 0x04034b50;) {
    const size = buf.readUInt32LE(at + 18),
      n = buf.readUInt16LE(at + 26),
      from = at + 30 + n + buf.readUInt16LE(at + 28);
    parts[buf.toString('utf8', at + 30, at + 30 + n)] = buf.subarray(from, from + size);
    at = from + size;
  }
  return parts;
};
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('rb.guide', '1'));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      svg = (c) =>
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="' +
        c +
        '"/></svg>',
      pic = (id, name, c, more) =>
        Object.assign({ id, t: 'image', at: 1, name, alt: '', nw: 40, nh: 20, svg: svg(c) }, more),
      sketch = {
        id: 'bs1',
        t: 'sketch',
        at: 1,
        h: 0.5,
        s: [{ i: 's1', c: '#1C1C1E', w: 6, p: [100, 100, 500, 400, 900, 100] }],
      },
      note = (text, y, more) => Object.assign({ topic: 't1', type: 'note', container: 'c0', text, x: 40, y }, more),
      image = (name, y, more) =>
        Object.assign({ topic: 't1', type: 'image', container: 'c0', name, alt: '', nw: 40, nh: 20, x: 40, y }, more);
    S.containers = { c0: { topic: 't1', name: 'Plan', kind: 'board', filter: {} } };
    S.boardels = {
      own: note('A note with a picture and a sketch', 40, { body: [pic('bi1', 'Harbour', 'teal'), sketch] }),
      up: note('A note with parts', 360),
      part: note('The part', 400, { parent: 'up', at: 0, body: [pic('bi2', 'Lighthouse', 'orange')] }),
      vault: note('Vault part', 440, {
        parent: 'up',
        at: 1,
        obsidian: { at: 1, path: 'a.md' },
        body: [pic('bi3', 'Secret chart', 'red')],
      }),
      sea: image('A sea view', 700, { alt: 'The "sea" & sky', svg: svg('navy') }),
      web: image('On a website', 900, { url: 'https://pictures.example/a.png' }),
    };
    S.items = {};
    S.layout = {};
    S.placements = {};
    ['own', 'up', 'sea', 'web'].forEach(
      (id, at) =>
        (S.placements['pl-p1-' + id] = { topic: 't1', page: 'p1', el: { c: 'boardels', id }, section: '', at }),
    );
    S.pages = { p1: { topic: 't1', name: 'Pictures', containers: ['c0'], at: 1 } };
    ['items', 'containers', 'boardels', 'layout', 'placements', 'pages'].forEach(__emit);
  });
  await p.waitForFunction(
    () => {
      if (document.querySelector('#view svg.board .drag[data-id="web"]')) return true;
      location.hash = '#pages-tt1-pp1';
      return false;
    },
    null,
    { polling: 500 },
  );
  const save = async (name) => {
    const f = await p.evaluate(() => __office.file({ kind: 'page', id: 'p1' }, 'pptx'));
    fs.writeFileSync(OUT + '/' + name, Buffer.from(f.bytes));
    return unzip(Buffer.from(f.bytes));
  };
  const parts = await save('slidefile.pptx');
  /* each slide: its words, then its pictures by name, the kind of file, and whether each is inside the slide */
  const tell = (parts) => {
    const n = Object.keys(parts).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length;
    for (let i = 1; i <= n; i++) {
      const x = parts['ppt/slides/slide' + i + '.xml'].toString(),
        rels = parts['ppt/slides/_rels/slide' + i + '.xml.rels'].toString();
      console.log(
        'Slide',
        i + ':',
        [...x.matchAll(/<a:t>([^<]*)/g)].map((m) => m[1].replace(/ · Exported.*/, '')).join(' / '),
      );
      const boxes = [];
      for (const m of x.matchAll(/<p:pic>.*?<\/p:pic>/g)) {
        const id = /r:embed="(\w+)"/.exec(m[0])[1],
          file = new RegExp('Id="' + id + '"[^>]*Target="\\.\\./(media/[^"]+)"').exec(rels)[1],
          bytes = parts['ppt/' + file],
          at = /<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(m[0]).slice(1).map(Number),
          kind = bytes.toString('latin1', 1, 4) === 'PNG' ? 'PNG' : bytes[0] === 0xff ? 'JPEG' : '?';
        const inside = at[0] + at[2] <= 12192000 && at[1] + at[3] <= 6858000,
          apart = boxes.every(
            (o) => o[0] + o[2] <= at[0] || at[0] + at[2] <= o[0] || o[1] + o[3] <= at[1] || at[1] + at[3] <= o[1],
          );
        boxes.push(at);
        console.log(
          '  picture',
          /descr="([^"]*)"/.exec(m[0])[1],
          kind,
          file.endsWith(kind.toLowerCase()),
          'shape ' + (at[2] / at[3]).toFixed(1),
          inside ? 'on the slide' : 'OVER THE EDGE',
          apart ? 'apart' : 'ON ANOTHER',
        );
      }
    }
  };
  tell(parts);
  const all = Object.values(parts)
    .map((x) => x.toString('latin1'))
    .join('');
  console.log('a picture of a vault part is left out', !all.includes('Secret chart') && !all.includes('Vault part'));
  for (const kind of ['docx', 'pdf', 'pptx']) {
    const has = await p.evaluate(async (k) => {
      const d = { topic: 't1', type: 'note', container: 'c0', text: 'Straight from a vault', x: 40, y: 1200 };
      __store.boardels.kept = Object.assign(d, { obsidian: { at: 1, path: 'b.md' } });
      __emit('boardels');
      const f = await __office.file({ kind: 'page', id: 'p1' }, k);
      return new TextDecoder('latin1').decode(new Uint8Array(f.bytes)).includes('vault');
    }, kind);
    console.log(kind + ': a vault note is in it', has);
  }
  console.log(
    'every picture has its file kind declared',
    /Extension="png"/.test(parts['[Content_Types].xml']) && /Extension="jpeg"/.test(parts['[Content_Types].xml']),
  );

  /* the colour in the middle of each picture file, so it is known to hold the picture and not a blank */
  const middle = (parts) =>
    p.evaluate(
      (files) =>
        Promise.all(
          files.map(async ([name, bytes]) => {
            const im = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
            const cv = new OffscreenCanvas(im.width, im.height),
              g = cv.getContext('2d');
            g.drawImage(im, 0, 0);
            const px = g.getImageData(0, 0, im.width, im.height).data;
            let marked = 0;
            for (let i = 0; i < px.length; i += 4) if (px[i + 2] < 250) marked++;
            return name.slice(10) + ' ' + im.width + 'x' + im.height + (marked > 500 ? ' drawn' : ' BLANK');
          }),
        ),
      Object.entries(parts)
        .filter(([k]) => k.startsWith('ppt/media/'))
        .map(([k, v]) => [k, [...v]]),
    );
  console.log((await middle(parts)).join('\n'));

  /* a photo would make a very large file, so it is kept as a JPEG */
  await p.evaluate(() => {
    const cv = document.createElement('canvas'),
      g = cv.getContext('2d');
    cv.width = 1200;
    cv.height = 800;
    const d = g.createImageData(1200, 800);
    let n = 7;
    for (let i = 0; i < d.data.length; i++) {
      n = (Math.imul(n, 1103515245) + 12345) | 0;
      d.data[i] = i % 4 === 3 ? 255 : n >>> 24;
    }
    g.putImageData(d, 0, 0);
    return new Promise((ok) =>
      cv.toBlob((f) => {
        const up = { svg: '', asset: 'up1', src: URL.createObjectURL(f), nw: 1200, nh: 800 };
        Object.assign(__store.boardels.sea, up);
        __emit('boardels');
        ok();
      }),
    );
  });
  await settle(p);
  const again = await save('slidefile-photo.pptx');
  console.log('a photo is a', Object.keys(again).filter((k) => /jpeg$/.test(k)).length === 1 ? 'JPEG' : 'PNG');
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.message);
  process.exit(1);
});
