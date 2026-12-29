// WYSIWYG inline editing (spec/16): Markdown shows formatted while a note is edited and is saved back as Markdown.
// Nothing from the data becomes markup, a paste never brings HTML in, and an unchanged note is never rewritten.
const OUT = require('./pw.cjs').out;
const { chromium, settle } = require('./pw.cjs');
const fs = require('fs');
// The Markdown module is self-contained, so its own source is loaded beside the app to test it directly.
const MD = fs.readFileSync(require('path').join(__dirname, '..', 'src', 'js', '76-markdown.js'), 'utf8');
const TABLE = '# Plan\n\n- first\n- **second**\n\n| Name | Count |\n| --- | ---: |\n| apples | 2 |';
(async () => {
  fs.writeFileSync(
    OUT + '/index.html',
    fs
      .readFileSync(require('path').join(__dirname, '..', 'app', 'index.html'), 'utf8')
      .replace('<script>', '<script src="mock.js"></script><script>'),
  );
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const p = await b.newPage({ viewport: { width: 1366, height: 1000 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  p.on('dialog', (d) => {
    errs.push('dialog ' + d.type());
    d.dismiss();
  });
  await p.goto('file://' + OUT + '/index.html#map');
  await p.evaluate((table) => {
    const S = __store;
    S.boardels = {
      n1: { topic: 't1', type: 'note', text: table, x: 60, y: 60, by: 'you' },
      n2: { topic: 't1', type: 'note', text: 'Plain line one\nline two\n\n\nkept as typed', x: 60, y: 420, by: 'you' },
      n3: { topic: 't1', type: 'note', text: 'Write here', x: 500, y: 420, by: 'you' },
    };
    __emit('boardels');
  }, TABLE);
  await settle(p);
  await p.evaluate((src) => {
    window.__md = new Function(src + ';return {mdDom: mdDom, domMd: domMd};')();
  }, MD);
  // 1. Markdown round trips: what the editor saves reads back the same
  const trips = await p.evaluate(() =>
    [
      'Plain line one\nline two',
      '# Title\n\nSome **bold**, *italic*, ~~gone~~ and `code`.',
      '- one\n- two\n   - nested\n- [x] done\n- [ ] open',
      '3. three\n4. four',
      '> quoted\n> still quoted',
      '| A | B |\n| :--- | :---: |\n| a \\| pipe | [site](https://example.org) |',
      '```js\nlet x = 1 * 2;\n```',
      'Literal \\*stars\\* and # mid-line\n\\# not a heading\n1\\. not a list',
      'snake_case stays, https://example.org/a_b links',
      '---',
    ].map((md) => {
      const d = document.createElement('div');
      d.append(__md.mdDom(md));
      return __md.domMd(d) === md ? 'ok' : JSON.stringify([md, __md.domMd(d)]);
    }),
  );
  console.log('round trips', trips.join(' '));
  // 2. Data never becomes markup: tags show as text, unsafe links lose their address, no link has an href
  const safe = await p.evaluate(() => {
    const d = document.createElement('div');
    d.append(
      __md.mdDom(
        '<img src=x onerror="window.__bad=1"> <script>window.__bad=2</script>\n\n[x](javascript:alert(1)) [y](data:text/html,1) [ok](https://example.org)',
      ),
    );
    document.body.append(d);
    const r = [
      d.querySelectorAll('img,script').length,
      d.querySelectorAll('a').length,
      // a safe link keeps its address as data only: nothing in the editor is ever an href
      d.querySelectorAll('[href]').length,
      d.querySelector('a').getAttribute('data-href'),
      d.textContent.includes('<img'),
      window.__bad || 0,
    ];
    d.remove();
    return r;
  });
  console.log('safe', JSON.stringify(safe));
  // 3. The board draws Markdown as plain lines
  console.log(
    'board text',
    JSON.stringify(
      await p.evaluate(() =>
        [...document.querySelectorAll('.note[data-id="n1"] text')].map((t) => t.textContent).slice(1),
      ),
    ),
  );
  const box = async (id) => {
    await p.evaluate(
      (i) => document.querySelector('.drag[data-id="' + i + '"]').scrollIntoView({ block: 'center' }),
      id,
    );
    return (await p.$('.drag[data-id="' + id + '"]')).boundingBox();
  };
  const open = async (id) => {
    const a = await box(id);
    await p.mouse.dblclick(a.x + 30, a.y + 30);
    await settle(p);
    if (!(await p.$('.inl.rich'))) errs.push('no editor for ' + id);
  };
  // 4. The editor shows the formatting: heading, list, bold, table with its alignment
  await open('n1');
  console.log(
    'editor',
    JSON.stringify(
      await p.evaluate(() => {
        const e = document.querySelector('.inl.rich');
        return [
          e.querySelector('h1')?.textContent,
          e.querySelectorAll('li').length,
          e.querySelector('li strong')?.textContent,
          e.querySelectorAll('th').length,
          e.querySelector('td:last-child').style.textAlign,
          document.querySelectorAll('.rich-bar button').length > 8,
        ];
      }),
    ),
  );
  // 5. Edit a table cell, Tab past the last cell adds a row, add a column, then save with Ctrl+Enter
  await p.click('.inl.rich td');
  await p.keyboard.press('End');
  await p.keyboard.type(' and pears');
  await p.keyboard.press('Tab');
  await p.keyboard.press('Tab');
  await p.keyboard.type('figs');
  await p.keyboard.press('Tab');
  await p.keyboard.type('5');
  // the formatting buttons come with Format
  await p.click('.tk-nnbar [data-tool="format"]');
  await p.click('.rich-bar button[aria-label="Add a column to the right"]');
  await p.keyboard.type('fresh');
  await p.keyboard.press('Control+Enter');
  await settle(p);
  console.log('saved table', JSON.stringify(await p.evaluate(() => __store.boardels.n1.text)));
  // 6. An unchanged note is not rewritten, even when its Markdown is not in the editor's own form
  await open('n2');
  await p.keyboard.press('Control+Enter');
  await settle(p);
  console.log('unchanged', JSON.stringify(await p.evaluate(() => __store.boardels.n2.text)));
  // 7. Typing: Ctrl+B, Markdown shortcuts at a line start, and a paste whose HTML is ignored
  await open('n3');
  await p.keyboard.press('ControlOrMeta+A');
  await p.keyboard.type('## ');
  await p.keyboard.type('Heading');
  await p.keyboard.press('Enter');
  await p.keyboard.type('Some ');
  await p.keyboard.press('ControlOrMeta+B');
  await p.keyboard.type('strong');
  await p.keyboard.press('ControlOrMeta+B');
  await p.keyboard.type(' words. ');
  await p.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/html', '<img src=x onerror="window.__bad=3"><b>html</b>');
    dt.setData('text/plain', 'pasted *text*');
    document
      .querySelector('.inl.rich')
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await p.keyboard.press('Enter');
  await p.keyboard.type('- ');
  await p.keyboard.type('item');
  console.log(
    'pasted html',
    await p.evaluate(() => [document.querySelectorAll('.inl.rich img').length, window.__bad || 0].join(',')),
  );
  // clicking away saves
  await p.mouse.click(1200, 900);
  await settle(p);
  console.log('typed', JSON.stringify(await p.evaluate(() => __store.boardels.n3.text)));
  // 8. Escape cancels
  await open('n3');
  await p.keyboard.type('throw away');
  await p.keyboard.press('Escape');
  await settle(p);
  console.log('escape', JSON.stringify(await p.evaluate(() => __store.boardels.n3.text)), !!(await p.$('.inl.rich')));
  console.log('errors', errs);
  await b.close();
})();
