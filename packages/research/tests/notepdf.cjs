// A PDF inside a note: closed, small, large, full, or as its words. The pages are drawn by the app itself, so the test
// reads the colours at known places instead of comparing pictures.
const zlib = require('zlib');
const packed = (bytes) => zlib.deflateSync(Buffer.from(bytes));
/** Page 1: red box, a two colour picture, a green stencil, half clear blue, a clipped box and words. Page 2 is turned a
 * quarter to the right and has one mark near its own lower left corner. Pages 3 to 12 hold one line each. */
function pdf() {
  const objs = [];
  const add = (dict, data) => {
    const buf = data == null ? null : Buffer.isBuffer(data) ? data : Buffer.from(data, 'latin1');
    objs.push(
      buf
        ? Buffer.concat([Buffer.from(`${dict} /Length ${buf.length} >>\nstream\n`), buf, Buffer.from('\nendstream')])
        : Buffer.from(dict, 'latin1'),
    );
    return objs.length;
  };
  const one = [
    '1 0 0 rg 20 340 60 40 re f',
    'q 60 0 0 40 120 340 cm /Two Do Q',
    'q 0 1 0 rg 60 0 0 40 220 340 cm /Stencil Do Q',
    'q /Half gs 0 0 1 rg 20 280 60 40 re f Q',
    'q 120 280 30 40 re W n 0 0 0 rg 120 280 60 40 re f Q',
    '/Spot cs 1 scn 220 280 60 40 re f',
    'BT 0 g /F1 24 Tf 20 200 Td (Access \\320 reviewed yearly) Tj ET',
  ].join('\n');
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('');
  const kids = [];
  const page = (extra, words) => {
    const c = add('<<', words);
    kids.push(add(`<< /Type /Page /Parent 2 0 R /Contents ${c} 0 R ${extra} >>`));
  };
  page('', one);
  page('/Rotate 90', '1 0 0 rg 0 0 40 40 re f');
  for (let i = 3; i <= 12; i++) page('', `BT /F1 24 Tf 20 200 Td (Page number ${i}) Tj ET`);
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /MacRomanEncoding >>');
  // two pixels, orange and teal, packed the way PNG files are
  const two = add(
    '<< /Subtype /Image /Width 2 /Height 1 /BitsPerComponent 8 /ColorSpace [/Indexed /DeviceRGB 1 <FF8000008080>] ' +
      '/Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 1 /Columns 2 >>',
    packed([1, 0, 1]),
  );
  // the left half is painted, the right half is left clear
  const stencil = add('<< /Subtype /Image /Width 2 /Height 1 /ImageMask true /Filter /FlateDecode', packed([0x40]));
  objs[1] = Buffer.from(
    `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] /MediaBox [0 0 300 400] ` +
      `/Resources << /Font << /F1 ${font} 0 R >> /XObject << /Two ${two} 0 R /Stencil ${stencil} 0 R >> ` +
      '/ExtGState << /Half << /ca 0.5 >> >> /ColorSpace << /Spot [/Separation /Brand /DeviceRGB ' +
      '<< /FunctionType 2 /Domain [0 1] /C0 [1 1 1] /C1 [1 0 1] /N 1 >>] >> >> >>',
  );
  return Buffer.concat([
    Buffer.from('%PDF-1.7\n'),
    ...objs.flatMap((o, i) => [Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')]),
    Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n'),
  ]);
}
(async () => {
  const kit = await require('./fixtures/note-kit.cjs')();
  const { b, errs, start, open, says, body, shows, press, undo, close, fits, settle } = kit;
  const file = { name: 'Access policy.pdf', mimeType: 'application/pdf', buffer: pdf() };
  const add = async (p, f) => {
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#tkPzAdd')]);
    await chooser.setFiles(f);
    await p.waitForSelector('.tk-pdways');
    await settle(p);
  };
  const way = async (p, w) => {
    await press(p, `.tk-pdways [data-way="${w}"]`);
    if (w !== 'closed' && w !== 'text') await p.waitForSelector('.tk-pdpage canvas');
    await settle(p);
  };
  /** The colours at places on the first page shown, each given in points from its top left corner. */
  const at = async (p, places, wide = 300) =>
    JSON.stringify(
      await p.$eval(
        '.tk-pdpage canvas',
        (c, [list, w]) => {
          const k = c.width / w;
          const g = c.getContext('2d');
          return list.map(([x, y]) => [...g.getImageData(x * k, y * k, 1, 1).data].slice(0, 3).join(','));
        },
        [places, wide],
      ),
    );
  const ways = async (p) => JSON.stringify(await p.$$eval('.tk-pdways button', (x) => x.map((e) => e.textContent)));
  const on = (p) => p.$eval('.tk-pdways [aria-pressed="true"]', (e) => e.textContent);
  const where = (p) => p.innerText('.tk-pdmove > .tk-mute');
  const width = (p) => p.$eval('.tk-pdpage', (e) => e.clientWidth);

  const { ctx, p } = await start();
  await open(p);
  await add(p, file);
  console.log('starts', await on(p), '|', await ways(p));

  // ---------- one page at a time ----------
  await way(p, 'large');
  console.log('red box, paper', await at(p, [[50, 40], [100, 40]])); // prettier-ignore
  console.log('picture', await at(p, [[130, 40], [170, 40]])); // prettier-ignore
  console.log('stencil, clear part', await at(p, [[230, 40], [270, 40]])); // prettier-ignore
  console.log('half clear blue', await at(p, [[50, 100]]));
  console.log('clipped: inside, outside', await at(p, [[135, 100], [165, 100]])); // prettier-ignore
  console.log('spot colour', await at(p, [[250, 100]]));
  console.log('said aloud as', await p.getAttribute('.tk-pdpage', 'aria-label'));
  console.log('kept', (await body(p))[0].view, '|', await says(p), '|', await where(p));
  await press(p, '.tk-pdmove [data-k="forward"]');
  await p.waitForSelector('.tk-pdpage canvas');
  console.log('a turned page', await at(p, [[20, 20], [380, 20], [20, 280]], 400), '|', await where(p)); // prettier-ignore
  const wide = await width(p);
  await way(p, 'small');
  console.log('small keeps the page', await where(p), '|', (await width(p)) < wide / 1.5);
  await undo(p);
  console.log('undone', await on(p));

  // ---------- every page ----------
  await way(p, 'full');
  const drawn = () => p.$$eval('.tk-pdpage', (x) => x.map((e) => !!e.querySelector('canvas')));
  let d = await drawn();
  console.log('full', d.length, 'pages | first drawn', d[0], '| last drawn', d[11]);
  await p.$eval('.tk-pdall', (e) => (e.scrollTop = e.scrollHeight));
  const swapped = '.tk-pdpage:first-child:not(:has(canvas)) ~ .tk-pdpage:last-child canvas';
  await p.waitForSelector(swapped);
  d = await drawn();
  console.log('at the end: first drawn', d[0], '| last drawn', d[11]);

  // ---------- its words ----------
  await way(p, 'text');
  await p.waitForSelector('.tk-pdpart');
  const part = (n) => `.tk-pdpart:nth-child(${n})`;
  console.log('words', await p.innerText(part(1) + ' p'), '| parts', (await p.$$('.tk-pdpart')).length);
  console.log('a page of lines only', await p.innerText(part(2) + ' p'));
  await press(p, part(1) + ' button');
  const made = (await body(p))[1];
  console.log('now text', made.text, '|', made.m.about, '|', JSON.stringify(await shows(p)));
  await undo(p);
  console.log('undone', (await body(p)).length);
  await way(p, 'closed');
  console.log('closed', await on(p), '|', (await p.$('.tk-pdview')) === null);

  // ---------- opened again ----------
  await way(p, 'small');
  await close(p);
  await p.evaluate(() => __pdf.forget());
  await open(p);
  await p.waitForSelector('.tk-pdpage canvas');
  console.log('opened again', await on(p), await at(p, [[50, 40]]));
  // the stored copy cannot be read: the words still can, and the file can be chosen again
  await close(p);
  await p.evaluate(() => {
    __pdf.forget();
    window.fetch = () => Promise.reject(new Error('The file did not open'));
  });
  await open(p);
  await p.waitForSelector('.tk-pdview button');
  console.log('not there:', await p.innerText('.tk-pdview p'));
  const again = async (f) => {
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('.tk-pdview button')]);
    await chooser.setFiles(f);
  };
  await again({ ...file, buffer: Buffer.from('%PDF-1.7 other') });
  await p.waitForSelector('#tkNoteSay span:has-text("different file")');
  console.log('the wrong file:', await says(p));
  await again(file);
  await p.waitForSelector('.tk-pdpage canvas');
  console.log('the right file', await at(p, [[50, 40]]));
  await press(p, '.tk-pz [data-k="off"]');
  await add(p, { name: 'Policy.txt', mimeType: 'text/plain', buffer: Buffer.from('Reviewed each year.') });
  console.log('other documents', await ways(p));
  await ctx.close();

  // ---------- a phone ----------
  const m = await start({ touch: true });
  await open(m.p);
  await add(m.p, file);
  await way(m.p, 'large');
  console.log('phone fits', await fits(m.p));
  if (process.env.SHOT) await m.p.screenshot({ path: process.env.SHOT });
  console.log('page errors', errs.length, errs.join(' | '));
  await b.close();
})();
