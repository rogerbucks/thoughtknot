/* ---------- the standard, in full (replaces the account skill) ---------- */
var STD_TEXT = (function () {
  var e = document.getElementById('standard-text');
  try {
    return e ? JSON.parse(e.textContent) : '';
  } catch (x) {
    return '';
  }
})();
var STD_VERSION = (/Version (\d{4}-\d{2}-\d{2}\.\d+)/.exec(STD_TEXT) || [])[1] || '';
function stdSections() {
  var out = [],
    cur = { title: 'Introduction', lines: [] };
  STD_TEXT.split('\n').forEach(function (l) {
    var m = /^## (.*)$/.exec(l);
    if (m) {
      out.push(cur);
      cur = { title: m[1], lines: [] };
    } else if (!/^# /.test(l)) cur.lines.push(l);
  });
  out.push(cur);
  return out.filter(function (s) {
    return s.lines.join('').trim();
  });
}
function inlineMd(t) {
  var parts = [],
    re = /(\*\*[^*]+\*\*|`[^`]+`)/g,
    last = 0,
    m;
  while ((m = re.exec(t))) {
    if (m.index > last) parts.push(t.slice(last, m.index));
    var x = m[0];
    parts.push(x[0] === '*' ? h('b', { text: x.slice(2, -2) }) : h('code', { text: x.slice(1, -1) }));
    last = m.index + x.length;
  }
  if (last < t.length) parts.push(t.slice(last));
  return parts;
}
function mdBlock(lines) {
  var out = [],
    list = null,
    kind = '';
  lines.forEach(function (l) {
    var b = /^- (.*)$/.exec(l),
      n = /^(\d+[a-z]?)\. (.*)$/.exec(l);
    if (b || n) {
      var k = b ? 'ul' : 'ol';
      if (!list || kind !== k) {
        list = h(k, null);
        kind = k;
        out.push(list);
      }
      list.append(h('li', n ? { value: parseInt(n[1], 10) } : null, inlineMd(b ? b[1] : n[2])));
    } else {
      list = null;
      if (l.trim()) out.push(h('p', null, inlineMd(l)));
    }
  });
  return out;
}
function stdView(open) {
  var q = (S.stdq || '').toLowerCase();
  return h(
    'div',
    { class: 'std' },
    stdSections()
      .filter(function (s) {
        return !q || (s.title + ' ' + s.lines.join(' ')).toLowerCase().indexOf(q) >= 0;
      })
      .map(function (s, i) {
        return h('details', { open: open || !!q }, h('summary', { text: s.title }), mdBlock(s.lines));
      }),
  );
}
function stdTool() {
  return {
    name: 'get_standard',
    description:
      'Read the research board standard (version ' +
      STD_VERSION +
      '), the rules this app follows. With no section, returns the list of sections. With section (a number like "13" or a word), returns that section in full.',
    inputSchema: { type: 'object', properties: { section: { type: 'string' } } },
    execute: function (a) {
      var ss = stdSections(),
        q = String((a && a.section) || '')
          .toLowerCase()
          .trim();
      if (!q)
        return (
          'Standard version ' +
          STD_VERSION +
          '. Sections: ' +
          ss
            .map(function (s) {
              return s.title;
            })
            .join('; ')
        );
      var hit = ss.filter(function (s) {
        return s.title.toLowerCase().indexOf(q) === 0 || s.title.toLowerCase().indexOf(q) >= 0;
      });
      return hit.length
        ? hit
            .slice(0, 2)
            .map(function (s) {
              return '## ' + s.title + '\n' + s.lines.join('\n');
            })
            .join('\n\n')
        : 'No section matches. Sections: ' +
            ss
              .map(function (s) {
                return s.title;
              })
              .join('; ');
    },
  };
}
