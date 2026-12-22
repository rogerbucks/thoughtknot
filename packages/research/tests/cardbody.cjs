// spec/36 card body. A card holds fields, headings and free text in any order, all in its own record.
// Each block has a permanent address. A heading or text block can become an element of its own.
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
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('file://' + OUT + '/index.html#overview');
  await loaded(p);
  await p.evaluate(() => {
    const S = __store;
    S.topics.t1.model = Object.assign({}, S.topics.t1.model || {}, {
      kinds: ['card'],
      fields: {
        card: [
          { id: 'priority', label: 'Priority', type: 'select', options: ['High', 'Low'] },
          { id: 'rationale', label: 'Rationale', type: 'long' },
          { id: 'testing', label: 'Testing required', type: 'bool' },
        ],
      },
    });
    S.items.k1 = {
      topic: 't1',
      kind: 'card',
      name: 'Show parts on the canvas',
      status: 'not checked',
      note: 'Old notes',
    };
    ['topics', 'items'].forEach(__emit);
  });
  await p.waitForFunction(() => __elm.of('k1') && __card.body('k1').length === 4);
  const show = () =>
    p.evaluate(() =>
      __card
        .body('k1')
        .map((b) => b.t + (b.f ? ':' + b.f : b.text != null ? ':' + b.text : b.e ? ':part' : ''))
        .join(', '),
    );
  // 1. a card with no body shows its kind's fields and its notes
  console.log('default', await show());
  // 2. a value typed into a field block saves in the card's fields, checked by type
  const b0 = await p.evaluate(() => __card.body('k1')[0].id);
  await p.evaluate((b0) => __card.set('k1', b0, { value: 'High' }), b0);
  await p.waitForFunction(() => (__elm.of('k1').o.f || {}).priority === 'High');
  console.log(
    'field',
    await p.evaluate(() => __elm.of('k1').o.f.priority),
    await p.evaluate(() => __elm.of('k1').o.status),
  );
  const tryIt = (fn, a) =>
    p.evaluate(fn, a).then(
      () => 'saved',
      (e) => 'refused: ' + e.message.split('\n')[0].replace(/^.*Error: /, ''),
    );
  console.log('bad value', await tryIt((b0) => __card.set('k1', b0, { value: 'Urgent' }), b0));
  // 3. headings and text go in any order, between fields
  await p.evaluate(() => __card.add('k1', { t: 'heading', text: 'Background' }, 1));
  await p.waitForFunction(() => __card.body('k1').length === 5);
  await p.evaluate(() => __card.add('k1', { t: 'text', text: 'Roger cannot see rows today.' }, 2));
  await p.waitForFunction(() => __card.body('k1').length === 6);
  console.log('mixed', await show());
  // 4. a block keeps its address when blocks move
  const hid = await p.evaluate(() => __card.body('k1')[1].id);
  const ref = await p.evaluate((h) => __card.link('k1', h), hid);
  await p.evaluate((h) => __card.move('k1', h, 5), hid);
  await p.waitForFunction((h) => __card.body('k1')[5].id === h, hid);
  console.log('address', ref === 'k1#' + hid, await p.evaluate((r) => __card.find(r).block.text, ref));
  // 5. a text block becomes an element of its own: a part, at the same address
  const tid = await p.evaluate(() => __card.body('k1')[1].id);
  await p.evaluate((t) => __card.promote('k1', t), tid);
  await p.waitForFunction(() => __parts.kids('k1').length === 1);
  const f = await p.evaluate((t) => __card.find('k1#' + t).block, tid);
  console.log('promoted', f.t, f.e === (await p.evaluate(() => __parts.kids('k1')[0])));
  console.log('part', await p.evaluate(() => __elm.of(__parts.kids('k1')[0]).text));
  // 6. Undo takes the element back out in one step
  await p.evaluate(() => __gw.undo());
  await p.waitForFunction(() => __parts.kids('k1').length === 0);
  console.log('undo', await show());
  // 7. the plain text reads the whole body in order
  console.log('text', JSON.stringify(await p.evaluate(() => __card.text('k1'))));
  // 8. the editor labels every box; leaving a box saves it
  await p.evaluate(() => __card.open('k1'));
  await p.waitForSelector('#dlg .tkCardBox li');
  console.log(
    'editor',
    await p.evaluate(() =>
      [...document.querySelectorAll('#dlg .tkCardBox li')]
        .map((li) => li.querySelector('input,textarea,select,p').getAttribute('aria-label') || 'element')
        .join(', '),
    ),
  );
  await p.fill('#dlg .tkCardBox textarea[aria-label=Rationale]', 'Rows are hidden');
  await p.press('#dlg .tkCardBox textarea[aria-label=Rationale]', 'Escape');
  await p.waitForFunction(() => (__elm.of('k1').o.f || {}).rationale === 'Rows are hidden');
  console.log('escape kept', await p.evaluate(() => __elm.of('k1').o.f.rationale), await p.evaluate(() => dlg.open));
  // 9. a body is checked before it is saved
  console.log('bad block', await tryIt(() => __gw.gw.patch('items', 'k1', { body: [{ id: 'b1', t: 'video' }] })));
  console.log(
    'same ids',
    await tryIt(() =>
      __gw.gw.patch('items', 'k1', {
        body: [
          { id: 'b1', t: 'text', text: '' },
          { id: 'b1', t: 'text', text: '' },
        ],
      }),
    ),
  );
  console.log('errors', errs.join(' | ') || 'none');
  await b.close();
})();
