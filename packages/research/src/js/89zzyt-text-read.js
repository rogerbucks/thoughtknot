/* Links typed as text, the reader (spec/59). It turns lines such as "a -> b", "a prefers b" and "- [ ] buy milk" into
   notes, links and checklists. It only reads: nothing here touches the store or the page.
   The arrows, labels, chains and groups read as in the project's plain notation. A test holds the two together. */
var LX = {
  words: 6,
  /* words that join two names without an arrow, beside the workspace's own verbs and the labels already in use */
  verbs: (
    'prefers,likes,loves,wants,needs,requires,uses,owns,has,knows,helps,leads,manages,reports to,works at,works for,' +
    'works on,works with,belongs to,lives in,is in,is part of,is a kind of,is an example of,contains,includes,' +
    'consists of,comes from,leads to,results in,causes,prevents,blocks,enables,allows,supports,contradicts,' +
    'argues against,answers,explains,shows,proves,cites,mentions,describes,defines,depends on,relies on,rests on,' +
    'affects,influences,improves,reduces,increases,replaces,follows,produces,creates,makes,becomes,feeds,sends to,' +
    'connects to,links to,relates to,refers to,is related to,is similar to,differs from,is the same as,competes with'
  ).split(','),
};
/* two names are one thing when they match apart from case, spaces and underscores */
function lxKey(name) {
  return String(name || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\s_]+/g, ' ')
    .trim();
}
/* the arrows, longest reading first. Each gives [which way, label]. A label may sit inside the arrow. */
var LX_ARROWS = [
  [/^(?:<[-\u2013\u2014=]*>|\u2194)/, 'both'],
  [/^--+\s*([^\s\-<>|=][^<>|=]*?)\s*--+>/, 'to', true],
  [/^[-=]\[([^\]]+)\][-=]+>/, 'to', true],
  [/^-([^\s\-<>|=[](?:[^<>|=]*?[^\s<>|=])?)-+>/, 'to', true],
  [/^(?:[-\u2013\u2014=]+>|\u2192)/, 'to'],
  [/^(?:<[-\u2013\u2014=]+|\u2190)/, 'from'],
  [/^-(?=\s)/, 'none'],
];
/* quoted words are taken out first, so what is inside them is never read as an arrow, a comma or a label */
function lxMask(text) {
  var kept = [];
  return {
    text: text.replace(/(^|[\s,{[>:=-])(?:"((?:[^"]|"")+)"|\u201c([^\u201d]+)\u201d)/g, function (m, pre, a, b) {
      kept.push(b || a.replace(/""/g, '"'));
      return pre + '\u0001' + (kept.length - 1) + '\u0002';
    }),
    back: function (s) {
      return String(s || '')
        .replace(/\u0001(\d+)\u0002/g, function (m, i) {
          return kept[+i];
        })
        .replace(/\s+/g, ' ')
        .trim();
    },
  };
}
/* one line cut at its arrows: {names: [text], arrows: [{way, label}]}, or null when it has none */
function lxCut(s) {
  var names = [],
    arrows = [],
    from = 0,
    depth = 0;
  for (var i = 0; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}') depth--;
    if (depth > 0 || '-\u2013\u2014=<\u2192\u2190\u2194'.indexOf(s[i]) < 0) continue;
    var rest = s.slice(i),
      spaced = i > 0 && /\s/.test(s[i - 1]),
      hit = null;
    for (var k = 0; k < LX_ARROWS.length && !hit; k++) {
      var m = LX_ARROWS[k][0].exec(rest);
      /* a dash inside a word, as in well-known, is part of the name */
      if (m && (spaced || (!LX_ARROWS[k][2] && LX_ARROWS[k][1] !== 'none'))) hit = [m, LX_ARROWS[k]];
    }
    if (!hit) continue;
    var len = hit[0][0].length,
      label = hit[1][2] ? hit[0][1] : '',
      pipe = /^\s*\|([^|]+)\|/.exec(s.slice(i + len));
    if (pipe) {
      label = pipe[1];
      len += pipe[0].length;
    }
    names.push(s.slice(from, i));
    arrows.push({ way: hit[1][1], label: label.trim() });
    from = i + len;
    i = from - 1;
  }
  return arrows.length ? { names: names.concat(s.slice(from)), arrows: arrows } : null;
}
/* the text cut at commas outside braces */
function lxCommas(s) {
  var out = [''],
    depth = 0;
  for (var i = 0; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}') depth--;
    if (s[i] === ',' && depth <= 0) out.push('');
    else out[out.length - 1] += s[i];
  }
  return out.filter(function (x) {
    return x.trim();
  });
}
/* the names at one end of an arrow: one, or several in braces */
function lxNames(s) {
  var m = /^\s*\{(.*)\}\s*$/.exec(s);
  return (m ? lxCommas(m[1]) : [s]).filter(function (x) {
    return x.trim();
  });
}
/* {a, verb, b} for a sentence that joins two names without an arrow, or null */
function lxSentence(s, opt) {
  var m = /^(.+?)\s+\[([^\]]+)\]\s+(.+)$/.exec(s);
  if (m && m[2].trim()) return { a: m[1], verb: m[2].trim(), b: m[3] };
  if (/[.?!:;]$/.test(s)) return null;
  var w = s.split(/\s+/),
    low = w.map(function (x) {
      return x.toLowerCase();
    }),
    fits = function (i, n) {
      return i > 0 && i + n < w.length && i <= LX.words && w.length - i - n <= LX.words;
    },
    cut = function (i, n) {
      return { a: w.slice(0, i).join(' '), verb: w.slice(i, i + n).join(' '), b: w.slice(i + n).join(' ') };
    };
  /* a name that is known already ends where it ends, whatever verb follows */
  for (var n = Math.min(3, w.length - 2); n > 0; n--)
    for (var i = 1; i + n < w.length; i++)
      if (opt.names[lxKey(w.slice(0, i).join(' '))] && opt.names[lxKey(w.slice(i + n).join(' '))]) return cut(i, n);
  for (var at = 1; at < w.length - 1; at++)
    for (var len = 4; len > 0; len--)
      if (opt.verbs[low.slice(at, at + len).join(' ')] && fits(at, len)) return cut(at, len);
  return w.length === 3 && /[a-z]{2}s$/.test(low[1]) && !/(ss|us|is)$/.test(low[1]) ? cut(1, 1) : null;
}
/* the lines as a tree. A bullet right under a line that ends its name with a colon belongs to it, indented or not. */
function lxLines(text) {
  var roots = [],
    stack = [];
  String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .forEach(function (raw) {
      var s = raw.replace(/(^|\s)\/\/.*$/, '').replace(/\s+$/, '');
      if (!s.trim()) return;
      var ind = /^\s*/.exec(s)[0].replace(/\t/g, '    ').length,
        m = /^(?:[-*+\u2022]|\d{1,3}[.)])\s+/.exec(s.trim()),
        body = m ? s.trim().slice(m[0].length).trim() : s.trim(),
        tick = /^\[([ xX]?)\]\s+(.+)$/.exec(body),
        line = { ind: ind, body: tick ? tick[2] : body, bullet: !!m, kids: [] };
      if (tick) line.tick = /x/i.test(tick[1]);
      while (stack.length) {
        var top = stack[stack.length - 1];
        if (top.ind < ind) break;
        if (top.ind === ind && m && !top.bullet && top.tick == null && /:(\s|$)/.test(top.body)) break;
        stack.pop();
      }
      (stack.length ? stack[stack.length - 1].kids : roots).push(line);
      stack.push(line);
    });
  return roots;
}
/* The ways to add to what was read. Each thing, link and list is kept once. */
function lxBook(out) {
  var byKey = {};
  var thing = function (name, kind, more) {
    var k = lxKey(name);
    if (!k) return '';
    var t = byKey[k];
    if (!t) out.things.push((t = byKey[k] = { key: k, name: name, kind: '', more: '' }));
    if (kind) t.kind = kind;
    if (more) t.more = t.more ? t.more + '\n' + more : more;
    return k;
  };
  var link = function (a, b, label, way) {
    if (!a || !b || a === b) return;
    if (way === 'from') return link(b, a, label, 'to');
    var twin = out.links.some(function (l) {
      return l.from === a && l.to === b && lxKey(l.label) === lxKey(label);
    });
    if (!twin) out.links.push({ from: a, to: b, label: label || '', arrow: way || 'to' });
  };
  var list = function (key) {
    var l = out.lists.find(function (x) {
      return x.key === key;
    });
    if (!l) out.lists.push((l = { key: key, steps: [] }));
    return l;
  };
  return { thing: thing, link: link, list: list };
}
/* a line with arrows: every link in it. The keys of the first name come back. */
function lxChain(add, s, back) {
  var first = null;
  lxCommas(s).forEach(function (part) {
    var c = lxCut(part);
    if (!c) {
      var alone = add.thing(back(part));
      first = first || [alone];
      return;
    }
    var last = c.names[c.names.length - 1],
      m = /^(.*?)\s*:\s+(.+)$/.exec(last),
      label = m ? back(m[2]) : '';
    if (m) c.names[c.names.length - 1] = m[1];
    var ends = c.names.map(function (n) {
      return lxNames(n).map(function (x) {
        return add.thing(back(x));
      });
    });
    c.arrows.forEach(function (a, i) {
      ends[i].forEach(function (x) {
        ends[i + 1].forEach(function (y) {
          add.link(x, y, back(a.label) || label, a.way);
        });
      });
    });
    first = first || ends[0];
  });
  return first || [];
}
/* Reads a text into things, links and lists. A thing is {key, name, kind, more}. A link is {from, to, label, arrow}.
   A list is {key, steps}, and a step is {text, done}.
   opt.verbs holds the words that link. opt.names holds the names that exist. opt.kinds gives a kind's id by its word.
   opt.arrows reads arrows and check items only. It is for text that was not typed to be read. */
function lxRead(text, opt) {
  opt = Object.assign({ verbs: {}, names: {}, kinds: {}, arrows: false }, opt);
  var out = { things: [], links: [], lists: [] },
    loose = null;
  opt.verbs = Object.assign({}, opt.verbs);
  LX.verbs.forEach(function (v) {
    opt.verbs[v] = 1;
  });
  var add = lxBook(out),
    thing = add.thing,
    link = add.link,
    list = add.list;
  /* one line: the keys its parent links to, and what its own lines below hang from */
  var one = function (line) {
    var M = lxMask(line.body),
      s = M.text,
      kids = line.kids.length > 0,
      head,
      m;
    if (lxCut(s)) {
      head = lxChain(add, s, M.back);
      return { heads: head, under: head[0], label: '' };
    }
    m = /^(.+?)\s*:(?:\s+(.+))?$/.exec(s);
    if (m && kids) {
      head = thing(M.back(m[1]));
      return { heads: [head], under: head, label: M.back(m[2]) };
    }
    var kind = m && m[2] && opt.kinds[lxKey(M.back(m[2]))];
    if (kind) return { heads: [(head = thing(M.back(m[1]), kind))], under: head, label: '' };
    if (!opt.arrows) {
      m = /^(.+?)\s+is\s+an?\s+(.+?)(?:\s+with\s+(.+))?$/i.exec(s);
      if (m && !/^(kind|example)\s+of\s/i.test(m[2]) && !/[.?!]$/.test(s) && m[2].split(/\s+/).length <= 3) {
        kind = opt.kinds[lxKey(M.back(m[2]))];
        head = thing(M.back(m[1]), kind, M.back(m[3]));
        /* a kind this workspace does not have stays in sight as a link */
        if (!kind) link(head, thing(M.back(m[2])), 'is a');
        return { heads: [head], under: head, label: '' };
      }
      m = lxSentence(s, opt);
      if (m) {
        head = thing(M.back(m.a));
        link(head, thing(M.back(m.b)), M.back(m.verb));
        return { heads: [head], under: head, label: '' };
      }
    }
    head = thing(M.back(s));
    return { heads: [head], under: head, label: '' };
  };
  var steps = function (l, line) {
    l.steps.push({ text: lxMask(line.body).back(lxMask(line.body).text), done: line.tick === true });
    line.kids.forEach(function (k) {
      steps(l, k);
    });
  };
  var walk = function (line, up, label) {
    if (line.tick != null) {
      /* a check item goes in the checklist of the line above it, or in one called To do */
      if (!up) up = loose = loose || thing('To do');
      steps(list(up), line);
      return;
    }
    var r = one(line);
    if (up)
      r.heads.forEach(function (h_) {
        link(up, h_, label);
      });
    line.kids.forEach(function (k) {
      walk(k, r.under, r.label);
    });
  };
  lxLines(text).forEach(function (line) {
    walk(line, '', '');
  });
  return out;
}
