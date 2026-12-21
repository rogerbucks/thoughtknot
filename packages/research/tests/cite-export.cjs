// Citations and Word, PDF and PowerPoint export (spec/33). Markers and references in each style, reference files,
// footnotes in Word, and files that open as valid packages. Content from Obsidian stays out of every file.
const OUT = require('./pw.cjs').out;
const { chromium, loaded } = require('./pw.cjs');
const fs = require('fs');
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  // the accessible PDF's files are not beside this page, so the basic PDF is saved (tests/pdf-ua.cjs has them)
  await p.addInitScript(() => {
    window.__pdfAsset = () => Promise.reject(new Error('not here'));
    window.bidi_js = () => ({});
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store;
    S.items.i1.url = 'https://example.org/csf';
    S.items.i2 = {
      topic: 't1',
      kind: 'document',
      name: 'Cloud guide',
      status: 'official',
      owner: 'Agency',
      url: 'https://example.com/guide',
    };
    S.items.i3 = {
      topic: 't1',
      kind: 'document',
      name: 'Vault only',
      status: 'not checked',
      url: 'https://private.example/vault',
      obsidian: { at: 5, fields: [] },
    };
    S.sources = {
      s1: {
        topic: 't1',
        url: 'https://example.org/csf',
        title: 'The cybersecurity framework 2.0',
        owner: 'NIST',
        authors: ['Smith, Alex J.', 'Jones, Sam'],
        published: '2024-02-26',
        doi: '10.6028/NIST.CSWP.29',
        how: 'manual',
      },
      s2: {
        topic: 't1',
        url: 'https://example.com/guide',
        title: 'Cloud security guide',
        owner: 'Agency',
        date: '2023',
        how: 'search',
        status: 'not checked',
        retracted: true,
      },
      s3: { topic: 't1', url: 'https://private.example/vault', title: 'Vault page', how: 'manual' },
    };
    S.relations = {
      r1: {
        topic: 't1',
        from: 'i1',
        to: 'i2',
        label: 'maps to',
        status: 'my link',
        sourceUrl: 'https://example.net/mapping',
      },
    };
    ['items', 'sources', 'relations'].forEach(__emit);
  });
  await p.waitForFunction(() => document.body.textContent.includes('Cloud guide'));
  const md = (style) =>
    p.evaluate((s) => {
      __cite.style(s);
      return __cite.md({ kind: 'workspace' });
    }, style);
  const num = await md('numbered');
  console.log(
    'numbered marker',
    num.split('\n').filter((l) => /\[\d\]/.test(l) && l.startsWith('|')),
  );
  console.log('numbered relation marker', /maps to .*\[3\]/.test(num));
  console.log('numbered reference', (num.split('\n').find((l) => l.startsWith('- [1]')) || '').replace(/\s+/g, ' '));
  console.log('retracted and not checked flagged', num.includes('[Retracted; source not checked]'));
  console.log('sources list replaced by references', !num.includes('## Sources') && num.includes('## References'));
  console.log('obsidian source left out', !num.includes('private.example'));
  const ad = await md('author-date');
  console.log('author-date marker', ad.includes('NIST CSF (CSF) (Smith & Jones, 2024)'));
  console.log('apa reference', (ad.split('\n').find((l) => l.startsWith('- Smith')) || '').replace(/\s+/g, ' '));
  const fn = await md('footnotes');
  console.log(
    'footnote markers',
    fn.split('\n').filter((l) => l.includes('[^')),
  );
  console.log('no notes heading in markdown', !fn.includes('## Notes'));
  const none = await md('none');
  console.log('none keeps sources list', none.includes('## Sources') && !none.includes('[1]'));
  const refs = await p.evaluate(() => {
    const list = __store.sources;
    const s = [list.s1, list.s2].map((x) => Object.assign({ id: 'x' }, x));
    return { bib: __cite.toBib(s), ris: __cite.toRis(s) };
  });
  console.log('bibtex', JSON.stringify(refs.bib.split('\n').slice(0, 4)));
  console.log(
    'bibtex misc with note',
    refs.bib.includes('@misc{') && refs.bib.includes('note = {Retracted; source not checked}'),
  );
  const esc = await p.evaluate(() => __cite.toBib([{ url: 'https://example.org/x', title: 'A \\ {b} 5% ~' }]));
  console.log('bibtex escapes once', esc.split('\n')[1]);
  console.log('ris', JSON.stringify(refs.ris.split('\r\n').slice(0, 4)));
  // each package: unzip (stored), every XML part must parse
  const pkg = (fmt, style) =>
    p.evaluate(
      async ([f, s]) => {
        __cite.style(s);
        const r = await __office.file({ kind: 'workspace' }, f);
        const u = new Uint8Array(r.bytes),
          dv = new DataView(u.buffer),
          parts = {};
        if (f === 'pdf') {
          const t = new TextDecoder('latin1').decode(u);
          return {
            name: r.name,
            head: t.slice(0, 8),
            pages: (t.match(/\/Type \/Page\b/g) || []).length,
            eof: t.trimEnd().endsWith('%%EOF'),
            text: t,
            missing: r.missing,
            tagged: r.tagged,
            note: r.note,
          };
        }
        let o = 0;
        while (dv.getUint32(o, true) === 0x04034b50) {
          const n = dv.getUint16(o + 26, true),
            size = dv.getUint32(o + 18, true),
            name = new TextDecoder().decode(u.slice(o + 30, o + 30 + n));
          parts[name] = new TextDecoder().decode(u.slice(o + 30 + n, o + 30 + n + size));
          o += 30 + n + size;
        }
        const bad = Object.keys(parts).filter((k) =>
          new DOMParser().parseFromString(parts[k], 'application/xml').querySelector('parsererror'),
        );
        return { name: r.name, files: Object.keys(parts).sort(), bad, parts };
      },
      [fmt, style],
    );
  const docx = await pkg('docx', 'footnotes');
  console.log('docx', docx.name, 'parts', docx.files.length, 'bad xml', docx.bad);
  const doc = docx.parts['word/document.xml'];
  console.log(
    'docx footnote refs',
    (doc.match(/<w:footnoteReference /g) || []).length,
    'notes',
    (docx.parts['word/footnotes.xml'].match(/<w:footnote w:id="[1-9]/g) || []).length,
  );
  console.log('docx table and headings', doc.includes('<w:tbl>') && doc.includes('w:val="Heading1"'));
  console.log(
    'docx leaves out obsidian',
    !JSON.stringify(docx.parts).includes('private.example') && !doc.includes('Vault only'),
  );
  const pptx = await pkg('pptx', 'numbered');
  console.log(
    'pptx',
    pptx.name,
    'slides',
    pptx.files.filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length,
    'bad xml',
    pptx.bad,
  );
  console.log('pptx title slide', pptx.parts['ppt/slides/slide1.xml'].includes('>Test topic<'));
  console.log(
    'pptx references slide',
    Object.values(pptx.parts).some((x) => x.includes('>References<')),
  );
  const pdf = await pkg('pdf', 'numbered');
  console.log('pdf', pdf.name, pdf.head, 'pages', pdf.pages, 'eof', pdf.eof, 'missing', pdf.missing);
  console.log('pdf falls back to the basic one', !pdf.tagged, pdf.note);
  console.log('pdf text', pdf.text.match(/\((References|NIST CSF[^)]*|\[\d\])\) Tj/g));
  console.log('pdf leaves out obsidian', !pdf.text.includes('private.example'));
  // the Export dialog offers each file and saves it through downloads
  await p.click('button:text-is("Export")');
  await p.click('dialog button:has-text("Word (.docx)")');
  await p.waitForFunction(() => __saved.length === 1);
  await p.click('dialog button:has-text("Slides (.pptx)")');
  await p.waitForFunction(() => __saved.length === 2);
  await p.click('dialog button:has-text("PDF (.pdf)")');
  await p.waitForFunction(() => __saved.length === 3);
  await p.click('dialog button:has-text("References (BibTeX")');
  await p.waitForFunction(() => __saved.length === 4);
  console.log('saved', JSON.stringify(await p.evaluate(() => __saved.map((s) => s.filename))));
  await p.selectOption('dialog select[aria-label="Citation style"]', 'author-date');
  console.log('style saved', await p.evaluate(() => JSON.parse(localStorage.getItem('rb.user')).citeStyle));
  console.log('errors', errs);
  await b.close();
})();
