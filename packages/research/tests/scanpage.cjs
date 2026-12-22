// Scanned pages (spec/34): a PDF whose pages are pictures. Read with Claude, only on a press; marked as read by Claude; Undo.
const OUT = require('./pw.cjs').out;
const { chromium, loaded, settle } = require('./pw.cjs');
const fs = require('fs'),
  zlib = require('zlib');

// Page 1 has words. Page 2 is a JPEG. Page 3 is a packed black and white picture with row filters.
// Page 4 is packed in a fax format that browsers cannot open.
function pdf(jpeg) {
  const parts = [Buffer.from('%PDF-1.7\n', 'latin1')];
  const add = (n, dict, buf) => {
    if (!buf) return parts.push(Buffer.from(`${n} 0 obj\n${dict}\nendobj\n`, 'latin1'));
    parts.push(
      Buffer.from(`${n} 0 obj\n<< ${dict} /Length ${buf.length} >>\nstream\n`, 'latin1'),
      buf,
      Buffer.from('\nendstream\nendobj\n', 'latin1'),
    );
  };
  const page = (n, img) =>
    add(n, `<< /Type /Page /Parent 2 0 R /Contents 20 0 R /Resources << /XObject << /Im0 ${img} 0 R >> >> >>`);
  add(1, '<< /Type /Catalog /Pages 2 0 R >>');
  add(2, '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R 6 0 R] /Count 4 >>');
  add(3, '<< /Type /Page /Parent 2 0 R /Contents 21 0 R /Resources << /Font << /F1 7 0 R >> >> >>');
  page(4, 10);
  page(5, 11);
  page(6, 12);
  add(7, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const image = '/Type /XObject /Subtype /Image';
  add(10, `${image} /Width 300 /Height 200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, jpeg);
  // 240 x 100, one bit a dot, every row packed with the "up" filter: the first is half black, the rest repeat it
  const rows = Buffer.concat(
    Array.from({ length: 100 }, (_, y) =>
      Buffer.from([2, ...Array.from({ length: 30 }, (__, x) => (y ? 0 : x < 15 ? 0 : 255))]),
    ),
  );
  add(
    11,
    `${image} /Width 240 /Height 100 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 1 /BitsPerComponent 1 /Columns 240 >>`,
    zlib.deflateSync(rows),
  );
  add(12, `${image} /Width 300 /Height 200 /BitsPerComponent 1 /Filter /CCITTFaxDecode`, Buffer.from([1, 2, 3]));
  add(20, '', Buffer.from('q 612 0 0 792 0 0 cm /Im0 Do Q'));
  add(21, '', Buffer.from('BT /F1 12 Tf 72 720 Td (Typed cover page.) Tj ET'));
  parts.push(Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'));
  return Buffer.concat(parts);
}
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  await p.addInitScript(() => {
    window.__limits = { images: true };
  });
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  const jpeg = Buffer.from(
    await p.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 300;
      c.height = 200;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 300, 200);
      g.fillStyle = '#cc0000';
      g.fillRect(0, 0, 150, 200);
      return c.toDataURL('image/jpeg', 0.9).split(',')[1];
    }),
    'base64',
  );
  // Claude's reply names the size and the left and right colours of what it was sent, so the pictures are checked too
  await p.evaluate(() => {
    window.__answers = [
      [
        '\\[scan-read\\]',
        async () => {
          const im = await createImageBitmap(window.__lastImages[0]),
            c = document.createElement('canvas');
          c.width = im.width;
          c.height = im.height;
          const g = c.getContext('2d');
          g.drawImage(im, 0, 0);
          const at = (x) => [...g.getImageData(x, 50, 1, 1).data.slice(0, 3)].map((v) => Math.round(v / 51)).join('');
          return (
            'Here: ' +
            JSON.stringify({
              text:
                'Scan ' +
                im.width +
                'x' +
                im.height +
                ' ' +
                at(10) +
                ' ' +
                at(im.width - 10) +
                '\n\n\n\nOwners sign \f here.',
            })
          );
        },
      ],
    ];
  });
  await p.goto('file://' + OUT + '/index.html#reader');
  await p.waitForSelector('.rdpick input[type=file]', { state: 'attached' });
  await settle(p);
  const file = { name: 'Old report.pdf', mimeType: 'application/pdf', buffer: pdf(jpeg) };
  await p.setInputFiles('.rdpick input[type=file]', file);
  await p.waitForSelector('#rdScanBox');
  const pages = () =>
    p.$$eval('.rdpage', (x) => x.map((s) => [...s.querySelectorAll('.rdp')].map((q) => q.textContent).join(' / ')));
  console.log('opened', JSON.stringify(await pages()));
  console.log('offer', await p.textContent('#rdScanBox p'), await p.textContent('#rdScan'));
  console.log('sent before the press', await p.evaluate(() => window.__calls.length));
  await p.click('#rdScan');
  await p.waitForFunction(() => /Read 2 of 3/.test(document.querySelector('#toast').textContent));
  await settle(p);
  console.log('read', JSON.stringify(await pages()));
  console.log('toast', await p.textContent('#toast'));
  console.log('marked', JSON.stringify(await p.$$eval('.rdread', (x) => x.map((e) => e.textContent))));
  const rec = () =>
    p.evaluate(() => {
      const s = Object.values(__store.sources)[0];
      return JSON.stringify([s.file.read && s.file.read.by, s.file.read && s.file.read.pages, s.file.chunks]);
    });
  console.log('source', await rec());
  await p.click('.rdpage[data-page="2"] summary');
  await p.waitForSelector('.rdscanpic canvas');
  console.log('scan shown', await p.$eval('.rdscanpic canvas', (c) => c.width + 'x' + c.height));
  // one Undo takes all of it back
  await p.click('#toast button:text-is("Undo")');
  await p.waitForFunction(() => /Undone/.test(document.querySelector('#toast').textContent));
  await settle(p);
  console.log('undone', JSON.stringify(await pages()), await rec());
  // a later visit has the words only, so the file is chosen again; a different file is refused
  await p.evaluate(() => __rd.drop());
  await p.evaluate(() => __reg.go('reader'));
  await p.waitForSelector('#rdScanBox .rdpick input');
  await p.setInputFiles('#rdScanBox input[type=file]', {
    ...file,
    buffer: Buffer.concat([pdf(jpeg), Buffer.from(' ')]),
  });
  await p.waitForFunction(() => /different file/.test(document.querySelector('#toast').textContent));
  console.log('other file', await p.textContent('#toast'));
  await p.setInputFiles('#rdScanBox input[type=file]', file);
  await p.waitForFunction(() => /Read 2 of 3/.test(document.querySelector('#toast').textContent));
  await settle(p);
  // the words read are kept for the next visit
  await p.evaluate(() => __rd.drop());
  await p.evaluate(() => __reg.go('reader'));
  await p.waitForSelector('.rdread');
  console.log('kept', JSON.stringify(await pages()));
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
