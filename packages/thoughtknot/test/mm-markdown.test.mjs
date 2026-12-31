// Safe Markdown renderer and syntax highlighter verification (#3243).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const WEB_DIR = path.resolve(import.meta.dirname, '../web');
const SRC_DIR = path.resolve(import.meta.dirname, '../src');

function makeMockDocument() {
  const createNode = (tag) => {
    const attrs = {};
    const node = {
      tagName: String(tag).toUpperCase(),
      className: '',
      style: {},
      children: [],
      childNodes: [],
      _text: '',
      attrs,
      disabled: false,
      checked: false,
      href: '',
      type: '',
      tabIndex: undefined,
      onclick: null,
      classList: {
        add(...cls) {
          const set = new Set(
            String(node.className || '')
              .split(/\s+/)
              .filter(Boolean),
          );
          for (const c of cls) set.add(c);
          node.className = Array.from(set).join(' ');
        },
      },
      get textContent() {
        if (node.childNodes.length === 0) return node._text;
        return node.childNodes.map((c) => c.textContent ?? '').join('');
      },
      set textContent(v) {
        node._text = String(v ?? '');
        node.children = [];
        node.childNodes = [];
      },
      setAttribute(k, v) {
        attrs[k] = String(v);
        if (k === 'href') node.href = String(v);
        if (k === 'class') node.className = String(v);
      },
      getAttribute(k) {
        return attrs[k] ?? null;
      },
      appendChild(child) {
        node.childNodes.push(child);
        if (child.nodeType !== 3) node.children.push(child);
        return child;
      },
    };
    return node;
  };
  return {
    createElement: createNode,
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text ?? '') };
    },
  };
}

function walk(root, acc = []) {
  if (!root || root.nodeType === 3) return acc;
  acc.push(root);
  for (const child of root.children || []) walk(child, acc);
  return acc;
}

function findAll(root, pred) {
  return walk(root).filter(pred);
}

function loadMarkdownSandbox({ clipboardCalls = [] } = {}) {
  const src = fs.readFileSync(path.join(WEB_DIR, 'mm-markdown.js'), 'utf8');
  const document = makeMockDocument();
  const sandbox = {
    window: { ...PAGE_WORDS },
    document,
    URL,
    setTimeout: () => 0,
    navigator: {
      clipboard: {
        writeText: async (text) => {
          clipboardCalls.push(text);
        },
      },
    },
  };
  vm.runInNewContext(src, sandbox, { filename: 'mm-markdown.js' });
  return { api: sandbox.window.__TK_MARKDOWN__, document };
}

test('mm-markdown.js exposes renderMarkdown and highlightCode with zero unsafe HTML sinks', () => {
  const src = fs.readFileSync(path.join(WEB_DIR, 'mm-markdown.js'), 'utf8');
  const forbidden = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write'];
  for (const token of forbidden) {
    assert.equal(src.includes(token), false, `mm-markdown.js must not contain ${token}`);
  }
  assert.ok(src.includes('escapeHrefMeta'), 'mm-markdown.js must escape href meta-characters');
  assert.ok(src.includes('encodeURIComponent'), 'mm-markdown.js must encode anchor fragments');
  const { api } = loadMarkdownSandbox();
  assert.equal(typeof api.renderMarkdown, 'function');
  assert.equal(typeof api.highlightCode, 'function');
});

test('renderMarkdown supports headings, paragraphs, line breaks, lists, task lists, blockquotes, and hr', () => {
  const { api } = loadMarkdownSandbox();
  const md = [
    '# Heading 1',
    '## Heading 2',
    '### Heading 3',
    '#### Heading 4',
    '',
    'First line',
    'Second line',
    '',
    '- Alpha',
    '* Beta',
    '',
    '1. First',
    '2. Second',
    '',
    '- [ ] Open task',
    '- [x] Done task',
    '',
    '> Quoted line',
    '> - Nested item',
    '',
    '---',
    '***',
  ].join('\n');

  const root = api.renderMarkdown(md);
  const headings = findAll(root, (n) => /^H[3-6]$/.test(n.tagName));
  assert.deepEqual(
    headings.map((h) => [h.tagName, h.className, h.getAttribute('data-md-level'), h.textContent]),
    [
      ['H3', 'tk-md-h1', '1', 'Heading 1'],
      ['H4', 'tk-md-h2', '2', 'Heading 2'],
      ['H5', 'tk-md-h3', '3', 'Heading 3'],
      ['H6', 'tk-md-h4', '4', 'Heading 4'],
    ],
  );

  const brs = findAll(root, (n) => n.tagName === 'BR');
  assert.equal(brs.length, 1);

  const uls = findAll(root, (n) => n.tagName === 'UL');
  assert.equal(uls.length, 3); // bullet list, task list, nested blockquote list
  const ols = findAll(root, (n) => n.tagName === 'OL');
  assert.equal(ols.length, 1);

  const checks = findAll(root, (n) => n.tagName === 'INPUT' && n.type === 'checkbox');
  assert.equal(checks.length, 2);
  assert.equal(checks[0].disabled, true);
  assert.equal(checks[0].checked, false);
  assert.equal(checks[1].disabled, true);
  assert.equal(checks[1].checked, true);

  const quotes = findAll(root, (n) => n.tagName === 'BLOCKQUOTE');
  assert.equal(quotes.length, 1);
  assert.ok(quotes[0].textContent.includes('Quoted line'));
  assert.ok(quotes[0].textContent.includes('Nested item'));

  const hrs = findAll(root, (n) => n.tagName === 'HR');
  assert.equal(hrs.length, 2);
});

test('renderMarkdown wraps GFM pipe tables in .mm-table-scroll with alignment and escaped pipes', () => {
  const { api } = loadMarkdownSandbox();
  const md = ['| Name | Count | Notes |', '| :--- | :---: | ---: |', '| **Widget** | `3` | A \\| B |'].join('\n');

  const root = api.renderMarkdown(md);
  const scrolls = findAll(root, (n) => n.className === 'mm-table-scroll');
  assert.equal(scrolls.length, 1);
  assert.equal(scrolls[0].tabIndex, 0);
  assert.equal(scrolls[0].getAttribute('role'), 'region');

  const ths = findAll(scrolls[0], (n) => n.tagName === 'TH');
  assert.deepEqual(
    ths.map((th) => th.textContent),
    ['Name', 'Count', 'Notes'],
  );
  assert.equal(ths[1].style.textAlign, 'center');
  assert.equal(ths[2].style.textAlign, 'right');

  const tds = findAll(scrolls[0], (n) => n.tagName === 'TD');
  assert.equal(tds[0].textContent, 'Widget');
  assert.equal(tds[1].textContent, '3');
  assert.equal(tds[2].textContent, 'A | B');
  assert.equal(findAll(tds[0], (n) => n.tagName === 'STRONG').length, 1);
  assert.equal(findAll(tds[1], (n) => n.tagName === 'CODE').length, 1);
});

test('renderMarkdown renders inline formatting and strictly filters unsafe link schemes', () => {
  const { api } = loadMarkdownSandbox();
  const md = [
    '**bold** *italic* ~~strike~~ `inline`',
    '[Safe HTTPS](https://example.com/docs)',
    '[Safe Anchor](#section_1-a)',
    '[Bad JS](javascript:alert(1))',
    '[Bad Data](data:text/html,<script>alert(1)</script>)',
    '[Bad HTTP](http://example.com)',
    '[Bad VB](vbscript:msgbox(1))',
  ].join('\n');

  const root = api.renderMarkdown(md);
  assert.equal(findAll(root, (n) => n.tagName === 'STRONG' && n.textContent === 'bold').length, 1);
  assert.equal(findAll(root, (n) => n.tagName === 'EM' && n.textContent === 'italic').length, 1);
  assert.equal(findAll(root, (n) => n.tagName === 'DEL' && n.textContent === 'strike').length, 1);
  assert.equal(findAll(root, (n) => n.tagName === 'CODE' && n.textContent === 'inline').length, 1);

  const links = findAll(root, (n) => n.tagName === 'A');
  assert.deepEqual(
    links.map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('rel')]),
    [
      ['Safe HTTPS', 'https://example.com/docs', 'noopener noreferrer'],
      ['Safe Anchor', '#section_1-a', null],
    ],
  );
  assert.equal(links[0].getAttribute('target'), '_blank');

  const text = root.textContent;
  for (const bad of ['javascript:alert(1)', 'data:text/html', 'http://example.com', 'vbscript:msgbox(1)']) {
    assert.ok(text.includes(bad), `unsafe link text should remain plain text: ${bad}`);
  }
});

test('renderMarkdown canonicalizes https links and escapes href meta-characters without double-encoding', () => {
  const { api } = loadMarkdownSandbox();
  const md = [
    '[Query & Escaped](https://example.com/search?q=a%20b&page=2#sec)',
    '[Uppercase Scheme](HTTPS://EXAMPLE.COM/Docs)',
    "[Quoted](https://example.com/a'b\"c#frag'ment)",
    '[Bad Angle](https://example.com/a<script>)',
    '[Bad Anchor](#bad"quote)',
  ].join('\n');

  const root = api.renderMarkdown(md);
  const links = findAll(root, (n) => n.tagName === 'A');
  assert.deepEqual(
    links.map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('rel')]),
    [
      ['Query & Escaped', 'https://example.com/search?q=a%20b&page=2#sec', 'noopener noreferrer'],
      ['Uppercase Scheme', 'https://example.com/Docs', 'noopener noreferrer'],
      ['Quoted', 'https://example.com/a%27b%22c#frag%27ment', 'noopener noreferrer'],
    ],
  );
  for (const a of links) {
    const href = a.getAttribute('href');
    assert.equal(/["'<>]/.test(href), false, `href must not contain raw meta-characters: ${href}`);
  }
  assert.ok(root.textContent.includes('https://example.com/a<script>'));
  assert.ok(root.textContent.includes('#bad"quote'));
});

test('fenced code blocks include language header, working copy button, and syntax tokens across languages', async () => {
  const copied = [];
  const { api } = loadMarkdownSandbox({ clipboardCalls: copied });

  const sample = ['```js', '// greet helper', 'const greet = (name) => "hi " + name + 42;', '```'].join('\n');
  const root = api.renderMarkdown(sample);
  const langLabel = findAll(root, (n) => n.className === 'tk-md-code-lang')[0];
  assert.equal(langLabel.textContent, 'js');
  const copyBtn = findAll(root, (n) => n.className === 'tk-md-code-copy')[0];
  assert.equal(copyBtn.textContent, 'Copy');
  copyBtn.onclick();
  await Promise.resolve();
  assert.deepEqual(copied, ['// greet helper\nconst greet = (name) => "hi " + name + 42;']);

  const tokenClasses = (code, lang) => {
    const el = api.highlightCode(code, lang);
    return new Set(findAll(el, (n) => String(n.className).startsWith('tk-tok-')).map((n) => n.className));
  };

  assert.ok(tokenClasses('const x = fn("a") + 1; // c', 'ts').has('tk-tok-kw'));
  assert.ok(tokenClasses('const x = fn("a") + 1; // c', 'js').has('tk-tok-cm'));
  assert.ok(tokenClasses('const x = fn("a") + 1; // c', 'mjs').has('tk-tok-fn'));
  assert.ok(tokenClasses('{"key": "val", "n": 3, "ok": true}', 'json').has('tk-tok-attr'));
  assert.ok(tokenClasses('{"key": "val", "n": 3, "ok": true}', 'json').has('tk-tok-str'));
  assert.ok(tokenClasses('# comment\ndef f(x):\n    return 2', 'python').has('tk-tok-kw'));
  assert.ok(tokenClasses('SELECT id FROM notes WHERE n = 5; -- c', 'sql').has('tk-tok-kw'));
  assert.ok(tokenClasses('# sh\nexport FOO="bar" --flag', 'bash').has('tk-tok-kw'));
  assert.ok(tokenClasses('<div class="a">hi</div>', 'html').has('tk-tok-attr'));
  assert.ok(tokenClasses('.card { color: #1d4ed8; padding: 8px; }', 'css').has('tk-tok-num'));
  assert.ok(tokenClasses('name: demo\ncount: 2 # note', 'yaml').has('tk-tok-attr'));
  assert.ok(tokenClasses('# Title\n**bold** `code`', 'markdown').has('tk-tok-fn'));
});

test('mm-markdown is wired into both /app and / with light/dark theme contrast variables', () => {
  const mcpHtmlSrc = fs.readFileSync(path.join(SRC_DIR, 'mcp-html.mjs'), 'utf8');
  const shellHtml = fs.readFileSync(path.join(WEB_DIR, 'mcp-shell.html'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(WEB_DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(WEB_DIR, 'mm-markdown.css'), 'utf8');

  assert.ok(mcpHtmlSrc.includes("['{{MM_MARKDOWN_JS}}', 'mm-markdown.js']"));
  assert.ok(mcpHtmlSrc.includes("'mm-markdown.css'"));
  assert.ok(mcpHtmlSrc.includes("'{{MM_MARKDOWN_CSS}}'"));
  assert.ok(shellHtml.includes('{{MM_MARKDOWN_CSS}}'));
  assert.ok(shellHtml.includes('{{MM_MARKDOWN_JS}}'));
  assert.ok(shellHtml.indexOf('{{MM_MARKDOWN_JS}}') < shellHtml.indexOf('{{APP_JS}}'));

  assert.ok(indexHtml.includes('href="/mm-markdown.css"'));
  assert.ok(indexHtml.includes('src="/mm-markdown.js"'));
  assert.ok(indexHtml.indexOf('src="/mm-markdown.js"') < indexHtml.indexOf('src="/app.js"'));

  assert.ok(css.includes("html[data-theme='dark']"));
  assert.ok(css.includes('@media (prefers-color-scheme: dark)'));
  assert.ok(css.includes("html:not([data-theme='light'])"));
  assert.ok(css.includes('.mm-table-scroll'));

  const assembled = buildMcpAppHtml({ mcpBridgeJs: '' });
  assert.equal(assembled.includes('{{MM_MARKDOWN_CSS}}'), false);
  assert.equal(assembled.includes('{{MM_MARKDOWN_JS}}'), false);
  assert.ok(assembled.includes('window.__TK_MARKDOWN__'));
  assert.ok(assembled.includes('--tk-tok-kw'));
});

test('footnotes get a number in the words and are listed below them, in the order they are used (#3456)', () => {
  const { api, document } = loadMarkdownSandbox();
  const text = [
    'Order early[^wood] and pour late[^1], then wait[^wood].',
    '',
    '[^1]: Ask **Ann** first.',
    '[^wood]: The yard shuts in January[^more].',
    '',
    '> A quote with one[^1] too, and none[^missing].',
    '',
    '```',
    '[^1]: code stays',
    '```',
    '[^more]: Until the 12th.',
    '[^unused]: Nothing points here.',
  ].join('\n');
  const pieces = [];
  const root = api.renderMarkdown(text, { document, onText: (node, at) => pieces.push([node.textContent, at]) });
  const has = (name) => (el) => el.className === name;
  const marks = findAll(root, has('tk-md-note-go'));
  assert.deepEqual(
    marks.map((el) => el.textContent),
    ['1', '2', '1', '2', '3'],
  );
  assert.equal(marks[0].attrs['aria-label'], 'Footnote 1');
  const notes = findAll(root, has('tk-md-note'));
  assert.deepEqual(
    notes.map((el) => el.textContent.replace('↩', '')),
    ['The yard shuts in January3.', 'Ask Ann first.', 'Until the 12th.', 'Nothing points here.'],
  );
  assert.equal(notes[3].textContent.includes('↩'), false, 'nothing to go back to');
  assert.match(root.textContent, /none\[\^missing\]/, 'one that is not there stays as it was typed');
  assert.match(findAll(root, has('tk-md-pre'))[0].textContent, /\[\^1\]: code stays/);
  for (const [words, at] of pieces) assert.equal(text.slice(at, at + words.length), words);
  const went = [];
  for (const el of findAll(root, () => true)) el.focus = () => went.push(el.attrs['aria-label']);
  marks[2].onclick();
  findAll(notes[0], has('tk-md-note-back'))[0].onclick();
  assert.deepEqual(went, ['Back to where footnote 1 is used', 'Footnote 1']);
  // Another text has its own footnotes.
  assert.equal(findAll(api.renderMarkdown('Plain[^1]', { document }), has('tk-md-note-go')).length, 0);
});
