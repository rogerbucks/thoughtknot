// Document reader (spec/34). Open PDF, Word and text files and read them page by page.
// Highlight words, add a note, and make a claim that cites the page. The files are made here, so no fixtures are needed.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
const fs = require('fs'),
  path = require('path'),
  zlib = require('zlib');

// A PDF with real structure: a page tree, plain and packed content, and an object stream.
// It has a simple font with a Differences encoding, and a two-byte font with a ToUnicode map.
function pdf(encrypt) {
  const objs = [];
  const add = (body) => objs.push(body);
  const stream = (dict, data, flate) => {
    const buf = flate ? zlib.deflateSync(Buffer.from(data, 'latin1')) : Buffer.from(data, 'latin1');
    return { dict: dict + (flate ? ' /Filter /FlateDecode' : '') + ' /Length ' + buf.length, buf };
  };
  const page1 =
    'BT /F1 12 Tf 72 720 Td (Cloud controls shall be reviewed yearly.) Tj 0 -14 Td (Owners sign off each re-) Tj ' +
    '0 -14 Td (view in writing.) Tj 0 -40 Td [(Second) -400 (paragraph) -400 (here) 200 (\\200)] TJ ET';
  const hex = (t) => Buffer.from(t, 'utf16le').swap16().toString('hex');
  const page2 = 'BT /F2 11 Tf 72 700 Td <' + hex('Evidence grade: high.') + '> Tj ET q 1 0 0 1 0 0 cm /X1 Do Q';
  const cmap =
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> ' +
    'endcodespacerange 1 beginbfrange <0020> <007E> <0020> endbfrange endcmap end end';
  const form = 'BT /F1 10 Tf 72 600 Td (Form text.) Tj ET';
  add('<< /Type /Catalog /Pages 2 0 R >>'); // 1
  add('<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>'); // 2
  add('<< /Type /Page /Parent 2 0 R /Contents 7 0 R >>'); // 3
  add('<< /Type /Page /Parent 2 0 R /Contents [8 0 R] /Resources 11 0 R >>'); // 4
  add(null); // 5 lives in the object stream
  add('<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H /ToUnicode 9 0 R >>'); // 6
  add(stream('<<', page1, false)); // 7
  add(stream('<<', page2, true)); // 8
  add(stream('<<', cmap, true)); // 9
  add(stream('<< /Type /XObject /Subtype /Form /Resources << /Font << /F1 5 0 R >> >>', form, true)); // 10
  add('<< /Font << /F1 5 0 R /F2 6 0 R >> /XObject << /X1 10 0 R >> >>'); // 11
  const f1 = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /Differences [128 /emdash] >> >>';
  const head = '5 0 ';
  add(stream('<< /Type /ObjStm /N 1 /First ' + head.length, head + f1, true)); // 12
  const parts = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  objs.forEach((o, i) => {
    if (o == null) return;
    if (typeof o === 'string') parts.push(Buffer.from(i + 1 + ' 0 obj\n' + o + '\nendobj\n', 'latin1'));
    else
      parts.push(
        Buffer.from(i + 1 + ' 0 obj\n' + o.dict + ' >>\nstream\n', 'latin1'),
        o.buf,
        Buffer.from('\nendstream\nendobj\n', 'latin1'),
      );
  });
  parts.push(Buffer.from('trailer\n<< /Root 1 0 R' + (encrypt ? ' /Encrypt 99 0 R' : '') + ' >>\n%%EOF\n', 'latin1'));
  return Buffer.concat(parts);
}
// A Word file: a zip with document.xml (packed) holding two pages, a tab, and a table.
function docx() {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>` +
    '<w:p><w:r><w:t>Policy owners</w:t><w:tab/><w:t>review access.</w:t></w:r></w:p>' +
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Control</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Yearly</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
    '<w:p><w:r><w:br w:type="page"/><w:t>Second page text.</w:t></w:r></w:p></w:body></w:document>';
  const files = [
    ['[Content_Types].xml', Buffer.from('<Types/>'), 0],
    ['word/document.xml', Buffer.from(xml), 8],
  ];
  const locals = [],
    centrals = [];
  let off = 0;
  for (const [name, raw, meth] of files) {
    const data = meth ? zlib.deflateRawSync(raw) : raw;
    const n = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(meth, 8);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(meth, 10);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(n.length, 28);
    ch.writeUInt32LE(off, 42);
    locals.push(lh, n, data);
    centrals.push(ch, n);
    off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  const until = (fn, arg) => p.waitForFunction(fn, arg, { timeout: 20000 });
  const back = async () => {
    await p.click('button:text-is("\u2190 Documents")');
    await until(() => !!document.querySelector('input.rdfile') && !document.querySelector('.rdhead'));
  };
  // The view can redraw while a file is being set, which drops it. Set it again until the reader starts on it.
  const pick = async (name, mimeType, buffer) => {
    for (let i = 0; i < 5; i++) {
      await p.evaluate(() => (window.__picked = 0));
      await p.setInputFiles('input.rdfile', { name, mimeType, buffer });
      const ok = await p
        .waitForFunction(() => window.__picked, null, { timeout: 3000 })
        .then(() => true)
        .catch(() => false);
      if (ok) return;
    }
    throw new Error('the file was never picked up');
  };
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.goto('file://' + OUT + '/index.html#reader');
  await until(() => !!document.querySelector('input.rdfile'));
  console.log('empty', await p.$eval('.sowhat', (x) => x.textContent));

  // A locked PDF is refused, and nothing is kept.
  await pick('locked.pdf', 'application/pdf', pdf(true));
  await until(() => /locked/.test((document.querySelector('.ferr') || {}).textContent || ''));
  console.log('locked', await p.$eval('.ferr', (x) => x.textContent));
  console.log('nothing kept', Object.keys(await p.evaluate(() => __store.sources || {})).length);

  // The PDF opens: two pages of text, in order, with the hyphen joined and a form's text read.
  await pick('Cloud study.pdf', 'application/pdf', pdf(false));
  await until(() => document.querySelectorAll('.rdpage').length === 2);
  console.log(
    'pages',
    JSON.stringify(
      await p.$$eval('.rdpage', (x) => x.map((s) => [...s.querySelectorAll('.rdp')].map((q) => q.textContent))),
    ),
  );
  const src = await p.evaluate(() => Object.values(__store.sources)[0]);
  console.log(
    'source',
    JSON.stringify([
      src.title,
      src.how,
      src.kind,
      src.file.pages,
      src.file.unit,
      src.file.chunks,
      src.file.sha.length,
      !!src.file.at,
    ]),
  );
  console.log('uploaded', JSON.stringify(await p.evaluate(() => __uploads.map((u) => u.type))));

  // Select words on page 1 and highlight them. A redraw still to come from the last save would drop the selection,
  // so the page is idle first.
  const select = async (page, para, from, to) => {
    await settle(p);
    await p.evaluate(
      ([pg, pa, a, z]) => {
        const el = document.querySelectorAll('.rdpage')[pg].querySelectorAll('.rdp')[pa];
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let n,
          o = 0,
          r = document.createRange(),
          s = 0;
        while ((n = w.nextNode())) {
          if (!s && a <= o + n.data.length) {
            r.setStart(n, a - o);
            s = 1;
          }
          if (z <= o + n.data.length) {
            r.setEnd(n, z - o);
            break;
          }
          o += n.data.length;
        }
        getSelection().removeAllRanges();
        getSelection().addRange(r);
        el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      },
      [page, para, from, to],
    );
  };
  await select(0, 0, 0, 14);
  await p.waitForSelector('#rdbar');
  console.log(
    'menu',
    JSON.stringify(await p.$$eval('#rdbar button', (x) => x.map((b) => b.getAttribute('aria-label')))),
  );
  await p.click('#rdbar button[aria-label="Highlight"]');
  await until(() => Object.keys(__store.highlights || {}).length === 1);
  const hl = await p.evaluate(() => Object.values(__store.highlights)[0]);
  console.log('highlight', JSON.stringify([hl.page, hl.start, hl.end, hl.quote, hl.prefix, hl.suffix, hl.by]));
  await until(() => !!document.querySelector('mark.rdm'));
  console.log('marked', await p.$eval('mark.rdm', (x) => x.textContent));

  // Make a claim from words on page 2. It cites the page and stays not checked.
  await select(1, 0, 0, 20);
  await p.click('#rdbar button[aria-label="Make claim"]');
  await p.waitForSelector('dialog[open] #f_name');
  console.log('claim prefilled', await p.inputValue('#f_name'));
  await p.fill('#f_name', 'Evidence grade is high');
  await p.click('dialog[open] button[type=submit]');
  await until(() => Object.values(__store.items || {}).some((i) => i.cite));
  const it = await p.evaluate(() => Object.values(__store.items).find((i) => i.cite));
  console.log(
    'claim',
    JSON.stringify([
      it.name,
      it.status,
      it.cite.page,
      it.cite.unit,
      it.cite.quote,
      it.note,
      it.fromSource === Object.keys(await p.evaluate(() => __store.sources))[0],
    ]),
  );
  await until(() => Object.keys(__store.highlights).length === 2);
  console.log('linked', await p.evaluate(() => Object.values(__store.highlights).filter((m) => m.item).length));
  await until(() => !!document.querySelector('mark.rdclaim'));
  console.log(
    'side list',
    JSON.stringify(await p.$$eval('.rdlist li', (x) => x.map((l) => l.textContent.slice(0, 40)))),
  );

  // A note on a highlight.
  await select(0, 1, 0, 6);
  await p.click('#rdbar button[aria-label="Add note"]');
  await p.fill('#f_note', 'Check the yearly cycle.');
  await p.click('dialog[open] button[type=submit]');
  await until(() => Object.values(__store.highlights).some((m) => m.note));
  console.log('note', await p.evaluate(() => Object.values(__store.highlights).find((m) => m.note).note));

  // A selection across two pages is refused.
  await until(() => !!document.querySelector('mark.rdnote') && !dlg.open);
  await p.evaluate(() => {
    const ps = document.querySelectorAll('.rdpage .rdp');
    const r = document.createRange();
    r.setStart(ps[0].firstChild, 0);
    r.setEnd(ps[ps.length - 1].lastChild, 2);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    ps[0].dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await until(() => /one page/.test(document.querySelector('#toast').textContent));
  console.log('cross page', await p.$eval('#toast', (x) => x.textContent));

  // The text is kept in the store: with nothing held in memory, the document opens from it.
  console.log(
    'text kept',
    JSON.stringify(
      await p.evaluate(() => Object.values(__store.doctexts || {}).map((x) => [x.part, x.text.split('\f').length])),
    ),
  );
  await back();
  await p.evaluate(() => __rd.drop());
  await p.click('tr:has-text("Cloud study") button:text-is("Read")');
  await until(() => document.querySelectorAll('.rdpage').length === 2 && !!document.querySelector('mark.rdclaim'));
  console.log('from store', await p.$eval('.rdpage .rdp', (x) => x.textContent));

  // Find in the document.
  await p.fill('#rdq', 'yearly');
  await p.press('#rdq', 'Enter');
  await until(() => document.querySelectorAll('mark.rdhit').length > 0);
  console.log('found', await p.$$eval('mark.rdhit', (x) => x.length));

  // Highlights find their words again when the page text moves.
  console.log(
    'reanchor',
    JSON.stringify(
      await p.evaluate(() => {
        const a = __rd.anchor('one two three four', 4, 7);
        return [__rd.place('one two three four', a), __rd.place('zero one two three four', a), __rd.place('gone', a)];
      }),
    ),
  );

  // Claude can read a page as data, through its chat tools.
  console.log(
    'tool',
    await p.evaluate(() =>
      __rd
        .tools()
        .find((t) => t.name === 'read_document')
        .execute({ id: Object.keys(__store.sources)[0], page: 2 })
        .then((x) => JSON.parse(x).highlights.length + ' ' + JSON.parse(x).text.slice(0, 21)),
    ),
  );

  // A Word file: page breaks become pages, tables become rows.
  await back();
  await pick('Policy.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', docx());
  await until(
    () =>
      document.querySelectorAll('.rdpage').length === 2 &&
      /Policy/.test(document.querySelector('.rdhead h2').textContent),
  );
  console.log(
    'docx',
    JSON.stringify(
      await p.$$eval('.rdpage', (x) => x.map((s) => [...s.querySelectorAll('.rdp')].map((q) => q.textContent))),
    ),
  );

  // A text file is cut into parts at paragraph ends.
  await back();
  const long = Array.from({ length: 30 }, (_, i) => 'Paragraph ' + i + ' ' + 'word '.repeat(40)).join('\n\n');
  await pick('notes.txt', 'text/plain', Buffer.from(long));
  await until(() => /notes/.test((document.querySelector('.rdhead h2') || {}).textContent || ''));
  console.log('parts', await p.$eval('.rdpn', (x) => x.textContent));

  // The same file again opens the one already kept.
  await back();
  await pick('Cloud study.pdf', 'application/pdf', pdf(false));
  await until(() => /already here/.test(document.querySelector('#toast').textContent));
  console.log('no duplicate', Object.values(await p.evaluate(() => __store.sources)).length);

  // The list of documents.
  await back();
  await until(() => document.querySelectorAll('tbody tr').length === 3);
  console.log(
    'list',
    JSON.stringify(await p.$$eval('tbody tr', (x) => x.map((r) => [...r.cells].slice(0, 3).map((c) => c.textContent)))),
  );
  console.log('no Claude calls', await p.evaluate(() => window.__calls.length));
  console.log(
    'nothing official',
    Object.values(await p.evaluate(() => __store.items)).every((x) => x.status !== 'official'),
  );
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
