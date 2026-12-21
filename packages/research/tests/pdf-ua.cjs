// The accessible PDF (spec/33): tagged for screen readers, with every script drawn from embedded fonts. The fonts are
// the scenario's own small subsets (tests/fixtures/pdf-pack.json); HarfBuzz and bidi-js come from node_modules.
const OUT = require('./pw.cjs').out;
const { chromium, loaded } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path'),
  zlib = require('zlib');
const ROOT = path.join(__dirname, '..', '..', '..');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const pack = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pdf-pack.json'), 'utf8'));
  const wasm = (f) => fs.readFileSync(path.join(ROOT, 'node_modules', 'harfbuzzjs', 'dist', f)).toString('base64');
  const files = Object.assign({}, pack.files, {
    'fonts.json': Buffer.from(JSON.stringify(pack.manifest)).toString('base64'),
    'harfbuzz.wasm': wasm('harfbuzz.wasm'),
    'harfbuzz-subset.wasm': wasm('harfbuzz-subset.wasm'),
  });
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(fs.readFileSync(path.join(ROOT, 'node_modules', 'bidi-js', 'dist', 'bidi.min.js'), 'utf8'));
  await p.addInitScript((f) => {
    window.__pdfFiles = f;
    window.__pdfAsset = (name) => {
      if (!window.__pdfFiles[name]) return Promise.reject(new Error('no ' + name));
      const s = atob(window.__pdfFiles[name]),
        u = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
      return u.buffer;
    };
  }, files);
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store;
    S.items.i2 = { topic: 't1', kind: 'document', name: 'مرحبا بالعالم', status: 'official', owner: 'שלום עולם' };
    S.items.i3 = { topic: 't1', kind: 'document', name: 'नमस्ते दुनिया', status: 'not checked', owner: 'สวัสดีชาวโลก' };
    S.items.i4 = {
      topic: 't1',
      kind: 'document',
      name: '日本中文研究报告 Ünïcödé',
      status: 'not checked',
      owner: 'Acme 😀',
    };
    S.relations = S.relations || {};
    S.relations.r9 = { topic: 't1', from: 'i2', to: 'i3', label: 'supports', status: 'not checked' };
    __emit('items');
    __emit('relations');
  });
  await p.waitForFunction(() => __cite.md({ kind: 'workspace' }).includes('Ünïcödé'));
  const pdf = async () => {
    const r = await p.evaluate(() => __office.file({ kind: 'workspace' }, 'pdf'));
    return Object.assign(r, { buf: Buffer.from(r.bytes) });
  };
  const r = await pdf();
  console.log('file', r.name, 'tagged', r.tagged, 'missing', r.missing);
  // read the objects back: streams inflated, so the checks see what a reader sees
  const raw = r.buf.toString('latin1');
  const objs = {};
  for (const m of raw.matchAll(/(\d+) 0 obj\n([\s\S]*?)\nendobj/g)) {
    let body = m[2];
    const sm = /^<< ([\s\S]*?) \/Length (\d+) >>\nstream\n/.exec(body);
    if (sm) {
      const start = m.index + m[0].indexOf('stream\n') + 7;
      let data = r.buf.subarray(start, start + Number(sm[2]));
      if (/FlateDecode/.test(sm[1])) data = zlib.inflateSync(data);
      body = sm[1] + '\n' + data.toString('latin1');
    }
    objs[m[1]] = body;
  }
  const all = Object.values(objs);
  const cat = all.find((o) => o.startsWith('<< /Type /Catalog'));
  console.log(
    'catalog marked, language, title shown',
    /\/MarkInfo << \/Marked true >>/.test(cat),
    /\/Lang </.test(cat),
    /DisplayDocTitle true/.test(cat),
  );
  console.log(
    'xmp says PDF/UA-1',
    all.some((o) => o.includes('<pdfuaid:part>1</pdfuaid:part>')),
  );
  const types = all.map((o) => (/^<< \/Type \/StructElem \/S \/(\w+)/.exec(o) || [])[1]).filter(Boolean);
  const count = (t) => types.filter((x) => x === t).length;
  console.log(
    'structure',
    ['Document', 'H1', 'H2', 'P', 'Table', 'TR', 'TH', 'TD', 'L', 'LI', 'Lbl', 'LBody']
      .map((t) => t + ' ' + count(t))
      .join(', '),
  );
  console.log(
    'header cells scoped to columns',
    all.filter((o) => /\/S \/TH .*\/Scope \/Column/.test(o)).length === count('TH'),
  );
  console.log(
    'fonts embedded as Type0 with ToUnicode',
    all.filter((o) => o.startsWith('<< /Type /Font /Subtype /Type0')).every((o) => /\/ToUnicode/.test(o)),
    'no base 14 font',
    !all.some((o) => /\/Subtype \/Type1/.test(o)),
  );
  console.log(
    'fonts used',
    JSON.stringify(
      all
        .map((o) => (/\/Type \/FontDescriptor \/FontName \/[A-Z]{6}\+(\S+)/.exec(o) || [])[1])
        .filter(Boolean)
        .sort(),
    ),
  );
  const content = all.filter((o) => /\bBT\b/.test(o)).join('\n');
  console.log('page footer is an artifact', /\/Artifact <<\/Type \/Pagination \/Subtype \/Footer>> BDC/.test(content));
  const hex = (s) =>
    '<FEFF' +
    s
      .split('')
      .map((c) => c.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase())
      .join('') +
    '>';
  console.log(
    'arabic and hebrew carry their text',
    content.includes(hex('مرحبا بالعالم')),
    content.includes(hex('שלום עולם')),
  );
  console.log('emoji has its text though no font draws it', content.includes(hex('😀')));
  // text as a reader extracts it, through ToUnicode and ActualText
  fs.writeFileSync(OUT + '/out.pdf', r.buf);
  // a primary font set in pdf-fonts.json goes first and draws what it covers; Noto draws the rest. Here the Latin
  // subset stands in for it under another name, and Word names it as the document font.
  const html = fs.readFileSync(OUT + '/index.html', 'utf8');
  fs.writeFileSync(
    OUT + '/primary.html',
    html.replace('id="doc-font">{"name":""}', 'id="doc-font">{"name":"Test Primary"}'),
  );
  const man = pack.manifest,
    latin = man.fonts.find((f) => f.id === 'latin');
  const withPrimary = Object.assign({}, files, {
    'fonts.json': Buffer.from(
      JSON.stringify(
        Object.assign({}, man, {
          primary: 'Test Primary',
          fonts: [Object.assign({}, latin, { id: 'primary', name: 'Test Primary' }), ...man.fonts],
        }),
      ),
    ).toString('base64'),
  });
  await p.addInitScript((f) => (window.__pdfFiles = f), withPrimary);
  await p.goto('file://' + OUT + '/primary.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store;
    S.items.i2 = { topic: 't1', kind: 'document', name: 'مرحبا بالعالم', status: 'official', owner: 'Acme' };
    __emit('items');
  });
  await p.waitForFunction(() => __cite.md({ kind: 'workspace' }).includes('مرحبا'));
  const r2 = await pdf();
  const names = [...r2.buf.toString('latin1').matchAll(/\/FontName \/[A-Z]{6}\+(\S+)/g)].map((m) => m[1]).sort();
  console.log('with a primary font', r2.tagged, JSON.stringify(names));
  const docx = Buffer.from(await p.evaluate(() => __office.file({ kind: 'workspace' }, 'docx').then((f) => f.bytes)));
  console.log('word names the primary font', docx.toString('utf8').includes('w:ascii="Test Primary"'));
  console.log('errors', errs);
  await b.close();
})();
