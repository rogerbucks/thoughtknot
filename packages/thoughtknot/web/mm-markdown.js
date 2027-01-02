// Zero-dependency, safe DOM Markdown renderer and syntax highlighter for ThoughtKnot.
// Uses strictly document.createElement and textContent — never parses raw HTML strings.
(function () {
  const say = window.__TK_WORDS__.wordsFor('mmMarkdown', {
    footnote: 'Footnote {number}',
    footnotes: 'Footnotes',
    backWhereFootnote: 'Back to where footnote {number} is used',
    copy: 'Copy',
    copyCode: 'Copy code',
    copied: 'Copied',
    copyFailed: 'Copy failed',
    markdownTable: 'Markdown table',
    completedTask: 'Completed task',
    openTask: 'Open task',
  });

  const SAFE_ANCHOR_RE = /^#[A-Za-z0-9_-]+$/;
  /** Another note in the same vault (#3589). */
  const NOTE_LINK_RE = /^tk:note\/([A-Za-z0-9_.:-]+)$/;
  /** What Copy link gives (web/note-link.js): the address of a note, and the code of a spot in it. */
  const NOTE_ADDRESS_RE =
    /^https?:\/\/([^\s/<>()[\]]+)((?:\/s\/[^\s/]+)?\/app)\?note=([A-Za-z0-9_.:%-]*[A-Za-z0-9_%-])(?:&at=([A-Za-z0-9_.:%-]*[A-Za-z0-9_%-]))?/;
  const THIS_COMPUTER_RE = /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/;
  const SAFE_HTTPS_RE = /^https:\/\/[^\s<>]+$/i;

  const HEADING_RE = /^(#{1,4})\s+(.+?)\s*#*$/d;
  const HR_RE = /^(?:---+|\*\*\*+|___+)\s*$/;
  /** A footnote is `[^1]` in the words, and a line that starts with `[^1]:` anywhere in the text (#3456). */
  const NOTE_MARK_RE = /\[\^([\p{L}\p{N}_-]{1,32})\]/uy;
  const NOTE_LINE_RE = /^\[\^([\p{L}\p{N}_-]{1,32})\]:\s*(.*)$/du;
  const FENCE_OPEN_RE = /^(`{3,}|~{3,})([^\n`~]*)$/;
  const QUOTE_RE = /^\s*>\s?(.*)$/d;
  const UL_RE = /^(\s*)[-*+]\s+(.*)$/d;
  const OL_RE = /^(\s*)\d+[.)]\s+(.*)$/d;
  const TASK_RE = /^\[([ xX])\]\s+(.*)$/d;
  const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;

  /** The first letter with a direction, in a script that is read from the right, such as Arabic or Hebrew. */
  const FROM_RIGHT_RE = /^\P{L}*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

  const JS_KEYWORDS =
    /\b(?:async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|from|function|if|import|in|instanceof|interface|let|new|null|of|return|static|super|switch|this|throw|true|try|type|typeof|undefined|var|void|while|yield)\b/y;
  const PY_KEYWORDS =
    /\b(?:False|None|True|and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield)\b/y;
  const SQL_KEYWORDS =
    /\b(?:ALL|ALTER|AND|AS|ASC|BETWEEN|BY|CASE|CAST|CREATE|CROSS|DELETE|DESC|DISTINCT|DROP|ELSE|END|EXISTS|FALSE|FROM|FULL|GROUP|HAVING|IF|IN|INNER|INSERT|INTO|IS|JOIN|LEFT|LIKE|LIMIT|NOT|NULL|OFFSET|ON|OR|ORDER|OUTER|PRIMARY|RIGHT|SELECT|SET|TABLE|THEN|TRUE|UNION|UPDATE|VALUES|WHEN|WHERE|WITH)\b/iy;
  const SH_KEYWORDS =
    /\b(?:case|do|done|elif|else|esac|export|fi|for|function|if|in|local|readonly|return|set|then|unset|until|while|cd|echo|exit|printf|source|true|false)\b/y;

  const JS_RULES = [
    { re: /\/\/[^\n]*/y, cls: 'tk-tok-cm' },
    { re: /\/\*[\s\S]*?\*\//y, cls: 'tk-tok-cm' },
    { re: /`(?:\\[\s\S]|[^`\\])*`/y, cls: 'tk-tok-str' },
    { re: /"(?:\\[\s\S]|[^"\\])*"/y, cls: 'tk-tok-str' },
    { re: /'(?:\\[\s\S]|[^'\\])*'/y, cls: 'tk-tok-str' },
    { re: /0[xXbBoO][0-9a-fA-F_]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y, cls: 'tk-tok-num' },
    { re: JS_KEYWORDS, cls: 'tk-tok-kw' },
    { re: /@[A-Za-z_][A-Za-z0-9_]*/y, cls: 'tk-tok-attr' },
    { re: /[A-Za-z_$][A-Za-z0-9_$]*(?=\s*\()/y, cls: 'tk-tok-fn' },
    { re: /[A-Za-z_$][A-Za-z0-9_$]*(?=\s*:)/y, cls: 'tk-tok-attr' },
    { re: /=>|[!=]==|[<>!=]=|&&|\|\||\?\?|\.\.\.|[+\-*/%<>=!&|^~?:]/y, cls: 'tk-tok-op' },
  ];

  const JSON_RULES = [
    { re: /"(?:\\[\s\S]|[^"\\])*"(?=\s*:)/y, cls: 'tk-tok-attr' },
    { re: /"(?:\\[\s\S]|[^"\\])*"/y, cls: 'tk-tok-str' },
    { re: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y, cls: 'tk-tok-num' },
    { re: /\b(?:true|false|null)\b/y, cls: 'tk-tok-kw' },
    { re: /[:{},[\]]/y, cls: 'tk-tok-op' },
  ];

  const PY_RULES = [
    { re: /#[^\n]*/y, cls: 'tk-tok-cm' },
    { re: /"""[\s\S]*?"""|'''[\s\S]*?'''/y, cls: 'tk-tok-str' },
    { re: /[rRbBfFuU]{0,2}"(?:\\[\s\S]|[^"\\])*"/y, cls: 'tk-tok-str' },
    { re: /[rRbBfFuU]{0,2}'(?:\\[\s\S]|[^'\\])*'/y, cls: 'tk-tok-str' },
    { re: /@[A-Za-z_][A-Za-z0-9_.]*/y, cls: 'tk-tok-attr' },
    { re: /\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y, cls: 'tk-tok-num' },
    { re: PY_KEYWORDS, cls: 'tk-tok-kw' },
    { re: /[A-Za-z_][A-Za-z0-9_]*(?=\s*\()/y, cls: 'tk-tok-fn' },
    { re: /->|==|!=|<=|>=|\/\/|\*\*|[+\-*/%<>=&|^~:]/y, cls: 'tk-tok-op' },
  ];

  const SQL_RULES = [
    { re: /--[^\n]*/y, cls: 'tk-tok-cm' },
    { re: /\/\*[\s\S]*?\*\//y, cls: 'tk-tok-cm' },
    { re: /'(?:''|[^'])*'/y, cls: 'tk-tok-str' },
    { re: /"(?:""|[^"])*"/y, cls: 'tk-tok-attr' },
    { re: /\d+(?:\.\d+)?/y, cls: 'tk-tok-num' },
    { re: SQL_KEYWORDS, cls: 'tk-tok-kw' },
    { re: /[A-Za-z_][A-Za-z0-9_]*(?=\s*\()/y, cls: 'tk-tok-fn' },
    { re: /<>|!=|<=|>=|[=<>+\-*/%,;()]/y, cls: 'tk-tok-op' },
  ];

  const SH_RULES = [
    { re: /#[^\n]*/y, cls: 'tk-tok-cm' },
    { re: /"(?:\\[\s\S]|[^"\\])*"/y, cls: 'tk-tok-str' },
    { re: /'[^']*'/y, cls: 'tk-tok-str' },
    { re: /\$\{[^}]+\}|\$[A-Za-z_][A-Za-z0-9_]*|\$[0-9@*#?$!-]/y, cls: 'tk-tok-attr' },
    { re: /\b\d+(?:\.\d+)?\b/y, cls: 'tk-tok-num' },
    { re: SH_KEYWORDS, cls: 'tk-tok-kw' },
    { re: /--?[A-Za-z][A-Za-z0-9_-]*/y, cls: 'tk-tok-attr' },
    { re: /&&|\|\||>>|<<|[|><;&=]/y, cls: 'tk-tok-op' },
  ];

  const HTML_RULES = [
    { re: /<!--[\s\S]*?-->/y, cls: 'tk-tok-cm' },
    { re: /"(?:\\[\s\S]|[^"\\])*"/y, cls: 'tk-tok-str' },
    { re: /'(?:\\[\s\S]|[^'\\])*'/y, cls: 'tk-tok-str' },
    { re: /<\/?[A-Za-z][A-Za-z0-9:_-]*/y, cls: 'tk-tok-fn' },
    { re: /\/?>/y, cls: 'tk-tok-op' },
    { re: /[A-Za-z_:][A-Za-z0-9_.:-]*(?=\s*=)/y, cls: 'tk-tok-attr' },
    { re: /=/y, cls: 'tk-tok-op' },
  ];

  const CSS_RULES = [
    { re: /\/\*[\s\S]*?\*\//y, cls: 'tk-tok-cm' },
    { re: /"(?:\\[\s\S]|[^"\\])*"/y, cls: 'tk-tok-str' },
    { re: /'(?:\\[\s\S]|[^'\\])*'/y, cls: 'tk-tok-str' },
    { re: /@[a-zA-Z-]+/y, cls: 'tk-tok-kw' },
    { re: /--[A-Za-z0-9_-]+/y, cls: 'tk-tok-attr' },
    { re: /#[0-9a-fA-F]{3,8}\b/y, cls: 'tk-tok-num' },
    { re: /-?\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|cqi|ms|s|deg)?\b/y, cls: 'tk-tok-num' },
    { re: /[A-Za-z-]+(?=\s*:)/y, cls: 'tk-tok-kw' },
    { re: /[.#][A-Za-z_][A-Za-z0-9_-]*/y, cls: 'tk-tok-fn' },
    { re: /[:;{},>+~]/y, cls: 'tk-tok-op' },
  ];

  const YAML_RULES = [
    { re: /#[^\n]*/y, cls: 'tk-tok-cm' },
    { re: /"(?:\\[\s\S]|[^"\\])*"/y, cls: 'tk-tok-str' },
    { re: /'(?:''|[^'])*'/y, cls: 'tk-tok-str' },
    { re: /\b(?:true|false|null|yes|no)\b/iy, cls: 'tk-tok-kw' },
    { re: /-?\d+(?:\.\d+)?\b/y, cls: 'tk-tok-num' },
    { re: /[A-Za-z0-9_.-]+(?=\s*:)/y, cls: 'tk-tok-attr' },
    { re: /[:\-|>[\]{},]/y, cls: 'tk-tok-op' },
  ];

  const MD_RULES = [
    { re: /^#{1,6}[^\n]*/my, cls: 'tk-tok-fn' },
    { re: /`[^`\n]+`/y, cls: 'tk-tok-str' },
    { re: /\[[^\]\n]+\]\([^)\n]+\)/y, cls: 'tk-tok-attr' },
    { re: /\*\*[^*\n]+\*\*|~~[^~\n]+~~/y, cls: 'tk-tok-kw' },
    { re: /^>\s?/my, cls: 'tk-tok-cm' },
    { re: /^[-*+]\s+\[[ xX]\]|^\s*[-*+]\s+|^\s*\d+\.\s+/my, cls: 'tk-tok-op' },
  ];

  function resolveRules(lang) {
    const key = String(lang || '')
      .trim()
      .toLowerCase();
    if (['js', 'javascript', 'ts', 'typescript', 'mjs', 'cjs'].includes(key)) return { family: 'js', rules: JS_RULES };
    if (key === 'json') return { family: 'json', rules: JSON_RULES };
    if (['py', 'python'].includes(key)) return { family: 'python', rules: PY_RULES };
    if (key === 'sql') return { family: 'sql', rules: SQL_RULES };
    if (['sh', 'bash', 'zsh', 'shell'].includes(key)) return { family: 'shell', rules: SH_RULES };
    if (['html', 'xml'].includes(key)) return { family: 'html', rules: HTML_RULES };
    if (key === 'css') return { family: 'css', rules: CSS_RULES };
    if (['yml', 'yaml'].includes(key)) return { family: 'yaml', rules: YAML_RULES };
    if (['md', 'markdown'].includes(key)) return { family: 'markdown', rules: MD_RULES };
    return { family: key || 'text', rules: null };
  }

  function getDoc(opts) {
    return (opts && opts.document) || document;
  }

  function mk(doc, tag, cls, text) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  /**
   * A block of text, which is read from the right when its own words are (#3454). `way` is for a block that holds other
   * blocks, because the browser leaves those out when it looks for the first letter.
   */
  function mkText(doc, tag, cls, way = 'auto') {
    const node = mk(doc, tag, cls);
    if (typeof node.setAttribute === 'function') node.setAttribute('dir', way);
    return node;
  }

  /**
   * `put`, here and below, hears of each piece of text that is drawn and where it starts in the text it came from. That
   * is how a highlight finds its words, because the signs for bold and such are not drawn (#3377).
   */
  function appendText(doc, parent, text, put, at = 0) {
    if (!text) return;
    const node = typeof doc.createTextNode === 'function' ? doc.createTextNode(text) : mk(doc, 'span', '', text);
    parent.appendChild(node);
    put?.(node, at);
  }

  /** The same `put`, for a part of the text that starts later. */
  const from = (put, start) => put && ((node, at) => put(node, start + at));

  function hasControlChar(str) {
    for (let i = 0; i < str.length; i += 1) {
      const code = str.charCodeAt(i);
      if (code < 0x20 || code === 0x7f) return true;
    }
    return false;
  }

  function escapeHrefMeta(href) {
    return String(href).replace(/["'<>]/g, (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
  }

  /** The note that an address of this app starts with, or null. One of another workspace is not in these notes. */
  function noteAt(text) {
    const found = NOTE_ADDRESS_RE.exec(text);
    if (!found) return null;
    const [address, host, page, id, at] = found;
    if (host !== globalThis.location?.host && !THIS_COMPUTER_RE.test(host)) return null;
    // The first workspace has two addresses: the plain one, and the one with its code that the browser shows.
    const space = globalThis.__TK_SPACE__;
    if (![space?.page('/app') ?? '/app', space?.code && `/s/${space.code}/app`].includes(page)) return null;
    try {
      return { address, id: decodeURIComponent(id), at: at ? decodeURIComponent(at) : null };
    } catch {
      return null;
    }
  }

  function noteLink(doc, { id, at = null }) {
    const a = mk(doc, 'a', 'tk-md-link');
    a.setAttribute?.('href', '#');
    a.setAttribute?.('data-note', id);
    if (at) a.setAttribute?.('data-at', at);
    return a;
  }

  function isSafeUrl(raw) {
    const s = String(raw || '').trim();
    if (!s || hasControlChar(s)) return null;
    if (SAFE_ANCHOR_RE.test(s)) return '#' + encodeURIComponent(s.slice(1));
    if (!SAFE_HTTPS_RE.test(s)) return null;
    if (typeof URL === 'function') {
      try {
        const parsed = new URL(s);
        if (parsed.protocol !== 'https:' || !parsed.hostname) return null;
        return escapeHrefMeta(parsed.href);
      } catch {
        return null;
      }
    }
    return escapeHrefMeta('https://' + s.slice(8));
  }

  function highlightCode(code, lang, opts) {
    const doc = getDoc(opts);
    const source = String(code ?? '');
    const { family, rules } = resolveRules(lang);
    const put = opts?.put;
    const codeEl = mk(doc, 'code', 'tk-md-code');
    if (typeof codeEl.setAttribute === 'function') codeEl.setAttribute('data-lang', family);

    if (!rules || !source) {
      appendText(doc, codeEl, source, put);
      return codeEl;
    }

    let pos = 0;
    let plainBuf = '';
    const flushPlain = () => {
      if (plainBuf) {
        appendText(doc, codeEl, plainBuf, put, pos - plainBuf.length);
        plainBuf = '';
      }
    };

    while (pos < source.length) {
      let matched = null;
      for (let i = 0; i < rules.length; i += 1) {
        const rule = rules[i];
        rule.re.lastIndex = pos;
        const m = rule.re.exec(source);
        if (m && m[0].length > 0) {
          matched = { cls: rule.cls, text: m[0] };
          break;
        }
      }
      if (matched) {
        flushPlain();
        const token = mk(doc, 'span', matched.cls);
        appendText(doc, token, matched.text, put, pos);
        codeEl.appendChild(token);
        pos += matched.text.length;
      } else {
        plainBuf += source[pos];
        pos += 1;
      }
    }
    flushPlain();
    return codeEl;
  }

  /** Where bold ends. When italic words end at the same place there are three stars, and the last two are for bold. */
  function endOfBold(src, from) {
    const close = src.indexOf('**', from);
    const isThree = close > -1 && src[close + 2] === '*' && src[close + 3] !== '*';
    // The first of the three is for italic only when italic is open in here.
    return isThree && src.slice(from, close).split('*').length % 2 === 0 ? close + 1 : close;
  }

  /** Where italic ends. Bold words inside it have signs of their own, which are skipped. */
  function endOfItalic(src, from) {
    for (let i = src.indexOf('*', from); i > -1; i = src.indexOf('*', i + 2)) if (src[i + 1] !== '*') return i;
    return -1;
  }

  /** The footnotes of the text that is being drawn: what each says, and the ones that were pointed to, in that order. */
  let footnotes = null;

  /** Goes to the other end of a footnote. The keyboard goes along, so that it can go back again. */
  function goTo(el) {
    el?.scrollIntoView?.({ block: 'center' });
    el?.focus?.({ preventScroll: true });
  }

  /** The small number for a footnote, or null when there is no such footnote. Then the words stay as they are. */
  function noteMark(doc, src, at) {
    NOTE_MARK_RE.lastIndex = at;
    const [sign, name] = NOTE_MARK_RE.exec(src) ?? [];
    const note = sign && footnotes?.all.get(name);
    if (!note) return null;
    if (!note.n) note.n = footnotes.used.push(note);
    const sup = mk(doc, 'sup', 'tk-md-note-mark');
    const button = mk(doc, 'button', 'tk-md-note-go', String(note.n));
    button.type = 'button';
    button.setAttribute?.('aria-label', say('footnote', { number: note.n }));
    button.onclick = () => {
      note.from = button;
      goTo(note.back);
    };
    note.from ??= button;
    sup.appendChild(button);
    return { sup, end: at + sign.length };
  }

  /** The footnotes, below the text. One that nothing points to is there too, or its words would be lost to the reader. */
  function appendNotes(doc, root, put) {
    const { all, used } = footnotes;
    if (all.size === 0) return;
    const list = mk(doc, 'ol', 'tk-md-notes');
    list.setAttribute?.('aria-label', say('footnotes'));
    // A footnote can point to another one, which then joins the end of the list.
    const add = (note) => {
      const li = mkText(doc, 'li', 'tk-md-note');
      appendInline(doc, li, note.words, from(put, note.at));
      note.back = mk(doc, 'button', 'tk-md-note-back', '↩');
      note.back.type = 'button';
      note.back.setAttribute?.('aria-label', say('backWhereFootnote', { number: note.n }));
      note.back.onclick = () => goTo(note.from);
      if (note.from) li.appendChild(note.back);
      list.appendChild(li);
    };
    for (let i = 0; i < used.length; i += 1) add(used[i]);
    for (const note of all.values()) if (!note.n) add(Object.assign(note, { n: used.push(note) }));
    root.appendChild(list);
  }

  /** Takes the lines of the footnotes out of the text. The first one with a name counts, and code is left alone. */
  function takeNotes(lines, starts) {
    const all = new Map();
    let fence = null;
    const left = lines.map((line, i) => {
      const [, marks] = FENCE_OPEN_RE.exec(line) ?? [];
      if (fence) {
        const end = line.trim();
        if (end.length >= fence.length && end === fence[0].repeat(end.length)) fence = null;
        return line;
      }
      if (marks) fence = marks;
      const found = NOTE_LINE_RE.exec(line);
      if (!found || !found[2].trim() || all.has(found[1])) return line;
      all.set(found[1], { words: found[2], at: starts[i] + found.indices[2][0], n: 0, from: null, back: null });
      return '';
    });
    return { left, notes: { all, used: [] } };
  }

  function appendInline(doc, parent, text, put) {
    const src = String(text ?? '');
    let i = 0;
    let buf = '';
    const flush = () => {
      if (buf) {
        appendText(doc, parent, buf, put, i - buf.length);
        buf = '';
      }
    };

    while (i < src.length) {
      const ch = src[i];

      // 1. Inline code span
      if (ch === '`') {
        const close = src.indexOf('`', i + 1);
        if (close > i + 1) {
          flush();
          const code = mk(doc, 'code', 'tk-md-inline-code');
          appendText(doc, code, src.slice(i + 1, close), put, i + 1);
          parent.appendChild(code);
          i = close + 1;
          continue;
        }
      }

      // A footnote
      const mark = ch === '[' && src[i + 1] === '^' ? noteMark(doc, src, i) : null;
      if (mark) {
        flush();
        parent.appendChild(mark.sup);
        i = mark.end;
        continue;
      }

      // 2. Link [text](url) with strict https:// or #anchor allowlist
      if (ch === '[') {
        const labelEnd = src.indexOf(']', i + 1);
        if (labelEnd > i + 1 && src[labelEnd + 1] === '(') {
          const urlEnd = src.indexOf(')', labelEnd + 2);
          if (urlEnd > labelEnd + 2) {
            const label = src.slice(i + 1, labelEnd);
            const rawUrl = src.slice(labelEnd + 2, urlEnd);
            const [, noteId] = NOTE_LINK_RE.exec(rawUrl) ?? [];
            const own = noteId ? { id: noteId } : noteAt(rawUrl.trim());
            if (own) {
              flush();
              const a = noteLink(doc, own);
              appendInline(doc, a, label, from(put, i + 1));
              parent.appendChild(a);
              i = urlEnd + 1;
              continue;
            }
            const safeUrl = isSafeUrl(rawUrl);
            if (safeUrl) {
              flush();
              const a = mk(doc, 'a', 'tk-md-link');
              a.href = safeUrl;
              if (typeof a.setAttribute === 'function') {
                a.setAttribute('href', safeUrl);
                if (safeUrl.startsWith('https://')) {
                  a.setAttribute('target', '_blank');
                  a.setAttribute('rel', 'noopener noreferrer');
                }
              }
              appendInline(doc, a, label, from(put, i + 1));
              parent.appendChild(a);
              i = urlEnd + 1;
              continue;
            }
            // Unsafe scheme: keep strictly as plain text, never an <a> tag.
            buf += src.slice(i, urlEnd + 1);
            i = urlEnd + 1;
            continue;
          }
        }
      }

      // The address of a note that was pasted as it is. It shows the name of that note.
      const own = ch === 'h' && !/[\p{L}\p{N}]/u.test(src[i - 1] ?? '') ? noteAt(src.slice(i, i + 400)) : null;
      if (own) {
        flush();
        const a = noteLink(doc, own);
        const title = window.__TK_MARKDOWN__.titleOfNote?.(own.id);
        if (title) a.textContent = title;
        else appendText(doc, a, own.address, put, i);
        parent.appendChild(a);
        i += own.address.length;
        continue;
      }

      // 3. Bold **text**
      if (ch === '*' && src[i + 1] === '*') {
        const close = endOfBold(src, i + 2);
        if (close > i + 2) {
          flush();
          const strong = mk(doc, 'strong', 'tk-md-strong');
          appendInline(doc, strong, src.slice(i + 2, close), from(put, i + 2));
          parent.appendChild(strong);
          i = close + 2;
          continue;
        }
      }

      // 4. Strikethrough ~~text~~
      if (ch === '~' && src[i + 1] === '~') {
        const close = src.indexOf('~~', i + 2);
        if (close > i + 2) {
          flush();
          const del = mk(doc, 'del', 'tk-md-del');
          appendInline(doc, del, src.slice(i + 2, close), from(put, i + 2));
          parent.appendChild(del);
          i = close + 2;
          continue;
        }
      }

      // 5. Italic *text*
      if (ch === '*' && src[i + 1] !== '*') {
        const close = endOfItalic(src, i + 1);
        if (close > i + 1 && src[i + 1] !== ' ' && src[close - 1] !== ' ') {
          flush();
          const em = mk(doc, 'em', 'tk-md-em');
          appendInline(doc, em, src.slice(i + 1, close), from(put, i + 1));
          parent.appendChild(em);
          i = close + 1;
          continue;
        }
      }

      buf += ch;
      i += 1;
    }
    flush();
  }

  function splitTableRow(line) {
    let trimmed = String(line || '').trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);
    const cells = [];
    let cur = '';
    for (let i = 0; i < trimmed.length; i += 1) {
      if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
        cur += '|';
        i += 1;
      } else if (trimmed[i] === '|') {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += trimmed[i];
      }
    }
    cells.push(cur.trim());
    return cells;
  }

  function parseTableAlignments(sepLine) {
    return splitTableRow(sepLine).map((cell) => {
      const left = cell.startsWith(':');
      const right = cell.endsWith(':');
      if (left && right) return 'center';
      if (right) return 'right';
      return 'left';
    });
  }

  function isTableStart(lines, idx) {
    if (idx + 1 >= lines.length) return false;
    const head = lines[idx];
    const sep = lines[idx + 1];
    return head.includes('|') && sep.includes('|') && TABLE_SEP_RE.test(sep);
  }

  /** The lines of the table that starts at `idx`. */
  function tableLines(lines, idx) {
    let end = idx + 2;
    while (end < lines.length && lines[end].trim() && lines[end].includes('|') && !FENCE_OPEN_RE.test(lines[end]))
      end += 1;
    return lines.slice(idx, end);
  }

  /** In a joined cell (#3456), the places it also takes: `{<}` belongs to the cell before it, `{^}` to the one above. */
  const BESIDE = '{<}';
  const ABOVE = '{^}';

  /**
   * The cells of a table, from its rows: where each is, how many rows and columns it takes, and its words. A sign that
   * belongs to no cell is ordinary words, so nothing is ever left out.
   */
  function cellsOf(rows, width) {
    const taken = rows.map(() => new Set());
    const cells = [];
    const isSign = (r, c, sign) => c < width && !taken[r].has(c) && rows[r][c] === sign;
    for (const [r, row] of rows.entries()) {
      for (let c = 0; c < width; c += 1) {
        if (taken[r].has(c)) continue;
        let [w, h] = [1, 1];
        while (isSign(r, c + w, BESIDE)) w += 1;
        const all = Array.from({ length: w }, (_, i) => c + i);
        while (r + h < rows.length && all.every((at) => isSign(r + h, at, ABOVE))) h += 1;
        for (let down = 0; down < h; down += 1) for (const at of all) taken[r + down].add(at);
        cells.push({ r, c, h, w, text: row[c] ?? '' });
      }
    }
    return cells;
  }

  function buildCodeBlock(doc, lang, codeLines, put) {
    const codeText = codeLines.join('\n');
    const cleanLang = String(lang || '')
      .trim()
      .split(/\s+/)[0]
      .toLowerCase();
    const wrap = mk(doc, 'div', 'tk-md-code-block');
    const head = mk(doc, 'div', 'tk-md-code-head');
    head.appendChild(mk(doc, 'span', 'tk-md-code-lang', cleanLang || 'text'));

    const copyBtn = mk(doc, 'button', 'tk-md-code-copy', say('copy'));
    copyBtn.type = 'button';
    if (typeof copyBtn.setAttribute === 'function') {
      copyBtn.setAttribute('aria-label', say('copyCode'));
    }
    copyBtn.onclick = () => {
      const done = () => {
        copyBtn.textContent = say('copied');
        setTimeout(() => {
          copyBtn.textContent = say('copy');
        }, 1400);
      };
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === 'function'
      ) {
        Promise.resolve(navigator.clipboard.writeText(codeText))
          .then(done)
          .catch(() => {
            copyBtn.textContent = say('copyFailed');
          });
      } else {
        copyBtn.textContent = say('copied');
      }
    };
    head.appendChild(copyBtn);
    wrap.appendChild(head);

    const pre = mkText(doc, 'pre', 'tk-md-pre', 'ltr');
    pre.appendChild(highlightCode(codeText, cleanLang, { document: doc, put }));
    wrap.appendChild(pre);
    return wrap;
  }

  /** `at` is where the table starts in the text, or null where its lines are not one part of it, as in a quote. */
  function buildTable(doc, [headerLine, sepLine, ...bodyLines], at) {
    const rows = [headerLine, ...bodyLines].map(splitTableRow);
    const width = rows[0].length;
    const aligns = parseTableAlignments(sepLine);
    const cells = cellsOf(rows, width);
    // Headings that are joined to the row below take that row with them.
    let heads = 1;
    for (const { r, h } of cells) if (r < heads) heads = Math.max(heads, r + h);
    const scroll = mk(doc, 'div', 'mm-table-scroll');
    scroll.tabIndex = 0;
    if (at !== null && scroll.dataset) scroll.dataset.tableAt = String(at);
    if (typeof scroll.setAttribute === 'function') {
      scroll.setAttribute('role', 'region');
      scroll.setAttribute('aria-label', say('markdownTable'));
    }
    const table = mkText(doc, 'table', 'tk-md-table');
    const parts = [mk(doc, 'thead'), mk(doc, 'tbody')];
    const drawn = rows.map(() => mk(doc, 'tr'));
    for (const [r, tr] of drawn.entries()) parts[r < heads ? 0 : 1].appendChild(tr);
    for (const { r, c, h, w, text } of cells) {
      const isHead = r < heads;
      const cell = mk(doc, isHead ? 'th' : 'td');
      if (typeof cell.setAttribute === 'function') {
        if (isHead) cell.setAttribute('scope', w > 1 ? 'colgroup' : 'col');
        if (w > 1) cell.setAttribute('colspan', String(w));
        if (h > 1) cell.setAttribute('rowspan', String(h));
      }
      if (cell.dataset) cell.dataset.cell = `${r}|${c}`;
      if (aligns[c] && aligns[c] !== 'left' && cell.style) cell.style.textAlign = aligns[c];
      appendInline(doc, cell, text);
      drawn[r].appendChild(cell);
    }
    table.appendChild(parts[0]);
    if (heads < rows.length) table.appendChild(parts[1]);
    scroll.appendChild(table);
    return scroll;
  }

  function isBlockStarter(lines, idx) {
    const line = lines[idx];
    if (!line.trim()) return true;
    if (FENCE_OPEN_RE.test(line)) return true;
    if (HR_RE.test(line)) return true;
    if (HEADING_RE.test(line)) return true;
    if (QUOTE_RE.test(line)) return true;
    if (UL_RE.test(line)) return true;
    if (OL_RE.test(line)) return true;
    if (isTableStart(lines, idx)) return true;
    return false;
  }

  /**
   * `starts` has where each line begins in the whole text. `place` gives an element for a line that stands for something
   * else, and null for any other line. It also gets where the line begins.
   */
  function renderBlocks(doc, parent, lines, starts, put, place = () => null) {
    const inLine = (n, start) => from(put, starts[n] + start);
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];

      if (!line.trim()) {
        i += 1;
        continue;
      }

      // Fenced code block
      const fenceMatch = FENCE_OPEN_RE.exec(line);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        const fenceChar = marker[0];
        const fenceLen = marker.length;
        const lang = fenceMatch[2].trim();
        const closeRe = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
        const codeLines = [];
        i += 1;
        const first = i;
        while (i < lines.length && !closeRe.test(lines[i])) {
          codeLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;
        // In a quote each line has a sign of its own, so the code is not one part of the text.
        const isOne = codeLines.every(
          (line, n) => n === 0 || starts[first + n] === starts[first + n - 1] + codeLines[n - 1].length + 1,
        );
        parent.appendChild(buildCodeBlock(doc, lang, codeLines, isOne ? inLine(first, 0) : null));
        continue;
      }

      // Horizontal rule
      if (HR_RE.test(line)) {
        parent.appendChild(mk(doc, 'hr', 'tk-md-hr'));
        i += 1;
        continue;
      }

      // Headings (#..#### mapped to semantic h3..h6 to avoid clashing with page h1)
      const headMatch = HEADING_RE.exec(line);
      if (headMatch) {
        const level = headMatch[1].length;
        const tag = `h${Math.min(6, level + 2)}`;
        const h = mkText(doc, tag, `tk-md-h${level}`);
        if (typeof h.setAttribute === 'function') h.setAttribute('data-md-level', String(level));
        appendInline(doc, h, headMatch[2].trimEnd(), inLine(i, headMatch.indices[2][0]));
        parent.appendChild(h);
        i += 1;
        continue;
      }

      // GFM pipe table
      if (isTableStart(lines, i)) {
        const its = tableLines(lines, i);
        const first = i;
        const isOne = its.every(
          (line, n) => n === 0 || starts[first + n] === starts[first + n - 1] + its[n - 1].length + 1,
        );
        parent.appendChild(buildTable(doc, its, isOne && put ? starts[i] : null));
        i += its.length;
        continue;
      }

      // Blockquote
      if (QUOTE_RE.test(line)) {
        const quoteLines = [];
        const quoteStarts = [];
        while (i < lines.length) {
          const qm = QUOTE_RE.exec(lines[i]);
          if (!qm) break;
          quoteLines.push(qm[1]);
          quoteStarts.push(starts[i] + qm.indices[1][0]);
          i += 1;
        }
        const way = FROM_RIGHT_RE.test(quoteLines.join('\n')) ? 'rtl' : 'ltr';
        const bq = mkText(doc, 'blockquote', 'tk-md-quote', way);
        renderBlocks(doc, bq, quoteLines, quoteStarts, put);
        parent.appendChild(bq);
        continue;
      }

      // Bullet / task list
      if (UL_RE.test(line)) {
        const ul = mkText(doc, 'ul', 'tk-md-ul');
        while (i < lines.length) {
          const lm = UL_RE.exec(lines[i]);
          if (!lm) break;
          const text = lm[2];
          const at = lm.indices[2][0];
          const tm = TASK_RE.exec(text);
          if (tm) {
            const checked = tm[1].toLowerCase() === 'x';
            const li = mk(doc, 'li', 'tk-md-task');
            const box = mk(doc, 'input', 'tk-md-check');
            box.type = 'checkbox';
            box.disabled = true;
            box.checked = checked;
            // Where the letter of the tick is in the text, for the screen where it can be ticked (#3452).
            if (box.dataset) box.dataset.at = String(starts[i] + at + tm.indices[1][0]);
            if (typeof box.setAttribute === 'function') {
              box.setAttribute('type', 'checkbox');
              box.setAttribute('disabled', 'disabled');
              if (checked) box.setAttribute('checked', 'checked');
              box.setAttribute('aria-label', checked ? say('completedTask') : say('openTask'));
            }
            li.appendChild(box);
            const lbl = mk(doc, 'span', checked ? 'tk-md-task-done' : 'tk-md-task-text');
            appendInline(doc, lbl, tm[2], inLine(i, at + tm.indices[2][0]));
            li.appendChild(lbl);
            ul.appendChild(li);
          } else {
            const li = mk(doc, 'li');
            appendInline(doc, li, text, inLine(i, at));
            ul.appendChild(li);
          }
          i += 1;
        }
        parent.appendChild(ul);
        continue;
      }

      // Ordered list
      if (OL_RE.test(line)) {
        const ol = mkText(doc, 'ol', 'tk-md-ol');
        while (i < lines.length) {
          const om = OL_RE.exec(lines[i]);
          if (!om) break;
          const li = mk(doc, 'li');
          appendInline(doc, li, om[2], inLine(i, om.indices[2][0]));
          ol.appendChild(li);
          i += 1;
        }
        parent.appendChild(ol);
        continue;
      }

      const placed = place(line, starts[i]);
      if (placed) {
        parent.appendChild(placed);
        i += 1;
        continue;
      }

      // Paragraph (preserve soft line breaks as <br>)
      const paraLines = [];
      const paraAt = i;
      while (i < lines.length && !isBlockStarter(lines, i) && !place(lines[i])) {
        paraLines.push(lines[i]);
        i += 1;
      }
      if (paraLines.length > 0) {
        const p = mkText(doc, 'p', 'tk-md-p');
        paraLines.forEach((pLine, pIdx) => {
          if (pIdx > 0) p.appendChild(mk(doc, 'br'));
          appendInline(doc, p, pLine, inLine(paraAt + pIdx, 0));
        });
        parent.appendChild(p);
      }
    }
  }

  function renderMarkdown(markdown, opts) {
    const doc = getDoc(opts);
    const compact = Boolean(opts && opts.compact);
    const root = mk(doc, 'div', compact ? 'tk-md tk-md-compact' : 'tk-md');
    const normalized = String(markdown ?? '').replace(/\r\n?/g, '\n');
    if (!normalized.trim()) return root;
    const lines = normalized.split('\n');
    const starts = [];
    let at = 0;
    for (const line of lines) {
      starts.push(at);
      at += line.length + 1;
    }
    const { left, notes } = takeNotes(lines, starts);
    footnotes = notes;
    try {
      renderBlocks(doc, root, left, starts, opts?.onText, opts?.place);
      appendNotes(doc, root, opts?.onText);
    } finally {
      footnotes = null;
    }
    return root;
  }

  window.__TK_MARKDOWN__ = {
    renderMarkdown,
    /** The name of a note, for an address that was pasted. The notes set it (web/stage2-workspace.js). */
    titleOfNote: null,
    highlightCode,
    tables: { isTableStart, tableLines, splitTableRow, parseTableAlignments, cellsOf, BESIDE, ABOVE },
  };
})();
