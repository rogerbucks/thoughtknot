// The pictures and links of a page are in its Word and PDF files, and nothing private comes with them.
const { chromium, out: OUT, loaded } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path'),
  zlib = require('zlib');
const ROOT = path.join(__dirname, '..', '..', '..');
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
/* the objects of a PDF, found through its own table, with their streams unpacked */
const readPdf = (buf) => {
  const raw = buf.toString('latin1'),
    at = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(raw)[1]),
    rows = [...raw.slice(at).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  return rows.map((from, i) => {
    const head = i + 1 + ' 0 obj\n';
    if (raw.slice(from, from + head.length) !== head)
      throw new Error('object ' + (i + 1) + ' is not where it should be');
    const body = raw.slice(from + head.length, raw.indexOf('endobj', from)),
      sm = /^<< ([\s\S]*?) \/Length (\d+) >>\nstream\n/.exec(body);
    if (!sm) return { text: body };
    const start = from + head.length + sm[0].length,
      data = buf.subarray(start, start + Number(sm[2]));
    return { text: sm[1], data: /FlateDecode/.test(sm[1]) ? zlib.inflateSync(data) : data };
  });
};
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const pack = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pdf-pack.json'), 'utf8')),
    wasm = (f) => fs.readFileSync(path.join(ROOT, 'node_modules', 'harfbuzzjs', 'dist', f)).toString('base64');
  const files = Object.assign({}, pack.files, {
    'fonts.json': Buffer.from(JSON.stringify(pack.manifest)).toString('base64'),
    'harfbuzz.wasm': wasm('harfbuzz.wasm'),
    'harfbuzz-subset.wasm': wasm('harfbuzz-subset.wasm'),
  });
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(fs.readFileSync(path.join(ROOT, 'node_modules', 'bidi-js', 'dist', 'bidi.min.js'), 'utf8'));
  await p.addInitScript((f) => {
    localStorage.setItem('rb.guide', '1');
    window.__pdfAsset = (name) => {
      if (window.__noFonts || !f[name]) return Promise.reject(new Error('no ' + name));
      return Uint8Array.from(atob(f[name]), (c) => c.charCodeAt(0)).buffer;
    };
  }, files);
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store,
      svg = (c) =>
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="' +
        c +
        '"/></svg>',
      pic = (id, name, c) => ({ id, t: 'image', at: 1, name, alt: '', nw: 40, nh: 20, svg: svg(c) }),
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
    S.containers = {
      c0: { topic: 't1', name: 'Plan', kind: 'board', filter: { kinds: ['document'] } },
      c1: { topic: 't1', name: 'Later', kind: 'list', filter: { kinds: ['framework'] } },
    };
    S.boardels = {
      own: note('A note with a picture and a sketch', 40, { body: [pic('bi1', 'Harbour', 'teal'), sketch] }),
      says: note('Read https://example.org/tides_(2024). Then (see http://example.com/a b).', 200),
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
    S.items = {
      i1: {
        topic: 't1',
        kind: 'document',
        name: 'Tide tables',
        code: 'TT',
        status: 'official',
        url: 'https://example.org/tide tables?a=1&b=(2)',
      },
      i2: { topic: 't1', kind: 'document', name: 'No link', status: 'not checked', url: 'javascript:alert(1)' },
    };
    S.layout = {};
    S.placements = {};
    ['own', 'says', 'up', 'sea', 'web'].forEach(
      (id, at) =>
        (S.placements['pl-p1-' + id] = { topic: 't1', page: 'p1', el: { c: 'boardels', id }, section: '', at }),
    );
    S.pages = { p1: { topic: 't1', name: 'Pictures', containers: ['c0', 'c1'], at: 1 } };
    ['items', 'containers', 'boardels', 'layout', 'placements', 'pages'].forEach(__emit);
  });
  // every kind of record arrives on its own, so wait for one of each before reading
  await p.waitForFunction(() => {
    const got = __cite.md({ kind: 'page', id: 'p1' });
    return ['Pictures', 'Plan', 'Later', 'tides_', 'Tide tables', 'No link'].every((t) => got.includes(t));
  });
  const save = async (fmt, style, name) => {
    const f = await p.evaluate(
      ([k, s]) => {
        __cite.style(s);
        return __office.file({ kind: 'page', id: 'p1' }, k);
      },
      [fmt, style],
    );
    fs.writeFileSync(OUT + '/' + name, Buffer.from(f.bytes));
    return Object.assign(f, { buf: Buffer.from(f.bytes) });
  };

  /* Word: the words and the pictures in the order they are read */
  const tellWord = async (style) => {
    const parts = unzip((await save('docx', style, 'filepics-' + style + '.docx')).buf),
      doc = parts['word/document.xml'].toString(),
      rels = Object.fromEntries(
        [...parts['word/_rels/document.xml.rels'].toString().matchAll(/Id="(\w+)"[^>]*Target="([^"]*)"([^/]*)/g)].map(
          (m) => [m[1], m[2] + (/External/.test(m[3]) ? ' outside' : '')],
        ),
      );
    console.log('Word, ' + style);
    for (const m of doc.matchAll(/<w:p>.*?<\/w:p>/g)) {
      const words = [...m[0].matchAll(/<w:t[^>]*>([^<]*)/g)].map((x) => x[1]).join('');
      const pic = /descr="([^"]*)".*r:embed="(\w+)"/.exec(m[0]);
      if (pic) {
        const bytes = parts['word/' + rels[pic[2]]];
        console.log('  picture', pic[1], bytes.toString('latin1', 1, 4), 'at', /<wp:extent ([^/]*)/.exec(m[0])[1]);
      } else if (words.trim())
        console.log('  ' + words.replace(/ · Exported.*/, '').replace(/\d{4}-\d\d-\d\d/, 'DATE'));
      for (const l of m[0].matchAll(/<w:hyperlink r:id="(\w+)".*?<w:t[^>]*>([^<]*)/g))
        console.log('    link', l[2], 'to', rels[l[1]]);
    }
    const bad = await p.evaluate(
      (xs) =>
        xs.filter((x) => new DOMParser().parseFromString(x, 'application/xml').querySelector('parsererror')).length,
      Object.entries(parts)
        .filter(([k]) => /\.(xml|rels)$/.test(k))
        .map(([, v]) => v.toString()),
    );
    console.log('  parts that are not XML:', bad);
    return parts;
  };
  await tellWord('numbered');
  const foot = await tellWord('footnotes');
  console.log(
    'links in the footnotes',
    [...foot['word/_rels/footnotes.xml.rels'].toString().matchAll(/Target="([^"]*)"/g)].map((m) => m[1]),
  );

  /* PDF: with the fonts beside the page, and the basic one without them */
  const tellPdf = async (name) => {
    const f = await save('pdf', 'numbered', name + '.pdf'),
      objs = readPdf(f.buf),
      is = (re) => objs.filter((o) => re.test(o.text));
    console.log('PDF, ' + name, 'tagged', f.tagged);
    const pages = is(/\/Type \/Page\b/);
    for (const o of is(/\/Subtype \/Image/)) {
      const [w, h] = [/\/Width (\d+)/, /\/Height (\d+)/].map((re) => Number(re.exec(o.text)[1]));
      const mid = (Math.floor(h / 2) * w + Math.floor(w / 2)) * 3;
      console.log('  picture', w + 'x' + h, o.data.length === w * h * 3 ? 'whole' : 'CUT', 'middle', [
        ...o.data.subarray(mid, mid + 3),
      ]);
    }
    const uses = objs.map((o) => (o.data ? o.data.toString('latin1').match(/\/Im\d+ Do/g) || [] : []).length);
    console.log(
      '  pictures drawn',
      uses.reduce((a, n) => a + n, 0),
    );
    for (const o of is(/\/Subtype \/Link/)) {
      const r = /\/Rect \[([^\]]*)\]/.exec(o.text)[1].split(' ').map(Number);
      const inside = r[0] >= 56 && r[2] <= 540 && r[1] > 40 && r[3] < 800 && r[2] - r[0] > 10 && r[3] - r[1] > 8;
      console.log('  link', /\/URI \((.*)\) >>/.exec(o.text)[1], inside ? 'on the page' : 'OFF THE PAGE');
    }
    console.log(
      '  every link belongs to a page',
      is(/\/Subtype \/Link/).every((o) => {
        const ref = objs.indexOf(o) + 1 + ' 0 R';
        return pages.some((x) => /\/Annots \[([^\]]*)\]/.exec(x.text)?.[1].includes(ref));
      }),
    );
    console.log('  nothing from a vault', !/Secret|Vault/.test(objs.map((o) => o.text).join('')));
    return objs;
  };
  await p.evaluate(() => (window.__noFonts = true));
  await tellPdf('basic');
  await p.evaluate(() => (window.__noFonts = false));
  const objs = await tellPdf('filepics');
  const word = (h) =>
    Buffer.from(h, 'hex')
      .swap16()
      .toString('utf16le')
      .replace(/^\ufeff/, '');
  console.log(
    'pictures described',
    objs.map((o) => /\/S \/Figure .*\/Alt <([0-9A-F]+)>/.exec(o.text)).flatMap((m) => (m ? [word(m[1])] : [])),
  );
  const links = objs.map((o, i) => [i + 1, o.text]).filter(([, t]) => /\/S \/Link /.test(t)),
    ties = objs.map((o) => /^<< \/Nums \[(.*)\] >>/.exec(o.text)).find(Boolean)[1];
  console.log(
    'each link is a Link that a screen reader finds, and the way back is there',
    links.length > 0 &&
      links.every(([n, t]) => {
        const annot = objs[Number(/\/OBJR .*?\/Obj (\d+) 0 R/.exec(t)[1]) - 1].text;
        return ties.includes(/\/StructParent (\d+)/.exec(annot)[1] + ' ' + n + ' 0 R');
      }),
  );
  const marks = objs
    .filter((o) => o.data && /BDC/.test(o.data.toString('latin1')))
    .every((o) => {
      const s = o.data.toString('latin1');
      let deep = 0,
        ok = true;
      for (const m of s.matchAll(/\bB[DM]C\b|\bEMC\b/g)) ok = (deep += m[0] === 'EMC' ? -1 : 1) >= 0 && ok;
      return ok && !deep;
    });
  console.log('marked content opens and closes in pairs', marks);
  console.log('errors', errs.length ? errs.join(' | ') : 'none');
  await b.close();
})().catch((e) => {
  console.log('CRASH', e.stack);
  process.exit(1);
});
