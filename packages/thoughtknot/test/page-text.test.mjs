import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fillPage } from '../web/page-text.js';
import { useRegion } from '../web/region.js';

/** The English of the list, by key. */
const PAGE_TEXT = Object.fromEntries(
  [...globalThis.__TK_WORDS__.source]
    .filter(([key]) => key.startsWith('page.'))
    .map(([key, words]) => [key.slice(5), words]),
);
const read = (file) => fs.readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8');
const PAGES = ['index.html', 'mcp-shell.html'];
const MARKS = { title: 'data-say-title', 'aria-label': 'data-say-label', placeholder: 'data-say-hint' };
/** Code writes the words of these from its own list each time their state changes. */
const WRITTEN_BY_CODE = new Set(
  `hostVaultBtn hostConfirmsBtn hostAuthBtn btnReview btnHistory dbBadge zone-badge btn-vault-lock btn-confirms btn-auth
  btn-view-review btn-undo btn-redo`.split(/\s+/),
);
const TITLE_BY_CODE = new Set(['btnReview']);
const EMPTY = new Set(['input', 'img', 'br', 'meta', 'link']);
const SIGNS = { '&amp;': '&', '&quot;': '"', '&#39;': "'" };
const plain = (text) =>
  text
    .replace(/&(?:amp|quot|#39);/g, (sign) => SIGNS[sign])
    .replace(/\s+/g, ' ')
    .trim();
/** A page in its parts: a comment, a whole script or style, a tag, or text. */
const PARTS = /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>|<[^>]+>|[^<]+/g;
const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/** Each piece of text a person can see or hear on a page, with the key that its mark names. */
function pieces(file) {
  const html = read(file);
  const open = [];
  const found = [];
  for (const [part, whole] of html.slice(html.indexOf('<body')).matchAll(PARTS)) {
    if (whole || part.startsWith('<!--')) continue;
    if (part.startsWith('</')) open.pop();
    else if (part.startsWith('<')) {
      const id = attr(part, 'id');
      for (const [name, mark] of Object.entries(MARKS)) {
        const text = attr(part, name);
        const key = attr(part, mark);
        if (key || (/[A-Za-z]{2}/.test(text ?? '') && !TITLE_BY_CODE.has(id)))
          found.push({ text: plain(text ?? ''), key });
      }
      const tag = /^<([a-z0-9]+)/.exec(part)?.[1];
      if (tag && !EMPTY.has(tag) && !part.endsWith('/>')) open.push({ tag, id, key: attr(part, 'data-say') });
    } else if (/[A-Za-z]{2}/.test(part)) {
      const text = plain(part);
      const { id, key } = open.at(-1);
      if (text === 'ThoughtKnot' || text.startsWith('{{') || WRITTEN_BY_CODE.has(id)) continue;
      found.push({ text, key, sign: true });
    }
  }
  return found;
}

test('every fixed text of both pages is in the list, in the same words', () => {
  const used = new Set();
  for (const file of PAGES) {
    const all = pieces(file);
    assert.ok(all.length > 50, `${file}: the texts were found`);
    for (const { text, key, sign } of all) {
      assert.ok(key, `${file}: "${text}" has no data-say mark`);
      const words = PAGE_TEXT[key];
      assert.ok(words, `${file}: the list has no "${key}"`);
      used.add(key);
      if (!sign) assert.equal(text, words, `${file}: ${key}`);
      else
        assert.doesNotMatch(
          text.replace(words, () => ''),
          /[\p{L}\p{N}]/u,
          `${file}: "${text}" is not "${words}"`,
        );
    }
  }
  assert.deepEqual(
    Object.keys(PAGE_TEXT).filter((key) => !used.has(key)),
    [],
    'words that no page uses',
  );
});

/** An element with only what fillPage() uses. */
function element(attrs, ...texts) {
  return {
    attrs,
    childNodes: texts.map((data) => (typeof data === 'string' ? { nodeType: 3, data } : { nodeType: 1 })),
    getAttribute: (name) => attrs[name] ?? null,
    setAttribute: (name, value) => (attrs[name] = value),
  };
}
const page = (...els) => ({ querySelectorAll: (q) => els.filter((el) => el.getAttribute(q.slice(1, -1)) !== null) });

test('the page takes another language and goes back, and keeps what other code wrote', (t) => {
  t.after(() => useRegion({}));
  const cancel = element({ 'data-say': 'cancel', 'data-say-title': 'back', title: 'Back' }, 'Cancel');
  const topic = element({ 'data-say': 'topic' }, {}, '📁 Topic ▾');
  const lines = element(
    { 'data-say': 'passphraseHow' },
    '\n   Enter your passphrase to\n   open your private notes.\n',
  );
  const changed = element({ 'data-say': 'checking', 'data-say-title': 'done', title: '3 left' }, 'Saved in Garden');
  const doc = page(cancel, topic, lines, changed);

  useRegion({ language: 'en-XA' });
  fillPage(doc);
  assert.match(cancel.childNodes[0].data, /^\[Çáñçél ·+\]$/);
  assert.match(cancel.attrs.title, /^\[Báçk ·+\]$/);
  assert.match(topic.childNodes[1].data, /^📁 \[.+\] ▾$/);
  assert.match(lines.childNodes[0].data, /^ \[.+\] $/);
  assert.equal(changed.childNodes[0].data, 'Saved in Garden');
  assert.equal(changed.attrs.title, '3 left');

  useRegion({ language: 'en-AU' });
  fillPage(doc);
  assert.equal(cancel.childNodes[0].data, 'Cancel');
  assert.equal(cancel.attrs.title, 'Back');
  assert.equal(topic.childNodes[1].data, '📁 Topic ▾');
});
