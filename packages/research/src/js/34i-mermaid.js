/* ---------- diagrams as Mermaid text (spec/33). ----------
   GitHub, Obsidian and many other tools draw Mermaid from text in a Markdown file. Five kinds fit what a page
   holds: a flowchart, a mind map, a timeline, tables with their links, and shares of a whole.
   The dialog offers only those with something to show. */
var MM_KINDS = [
  ['flow', 'Flowchart: what links to what', mmFlow],
  ['mind', 'Mind map: sections and what is in them', mmMind],
  ['time', 'Timeline: things with a date', mmTime],
  ['er', 'Tables and the links between them', mmTables],
  ['kinds', 'Pie: how many of each kind', mmKinds],
  ['trust', 'Pie: how much is checked', mmTrust],
];
/* Words inside quotation marks. Mermaid reads #..; as a character, so each mark it could trip on is written that way. */
function mmText(t, most) {
  return trunc(String(t == null ? '' : t).trim(), most || 160)
    .replace(/[#&"<>`;:\\{}[\]()|%]/g, function (c) {
      return '#' + c.charCodeAt(0) + ';';
    })
    .replace(/\s*\n\s*/g, '<br/>')
    .replace(/\s+/g, ' ');
}
/* an element's words, with its trust label, so nothing reads as checked unless it is */
function mmName(e) {
  return e.kind ? mmText(nameCode(e)) + '<br/>' + mmText(e.status || 'not checked') : mmText(e.text || noWords(e));
}
/* a short name for each record, the same all through one diagram */
function mmIds() {
  var ids = {},
    n = 0;
  return function (id) {
    return (ids[id] = ids[id] || 'n' + ++n);
  };
}

/* ---------- flowchart ---------- */
function mmFlow(X) {
  var id = mmIds(),
    done = {},
    out = ['flowchart LR'],
    node = function (e, pad) {
      if (done[e.id]) return;
      done[e.id] = 1;
      out.push(pad + id(e.id) + '["' + mmName(e) + '"]');
    },
    box = function (key, name, pad, fill) {
      out.push(pad + 'subgraph ' + id(key) + '["' + mmText(name) + '"]');
      fill(pad + '  ');
      out.push(pad + 'end');
    };
  if (!X.items.length && !X.notes.length) return null;
  X.secs.forEach(function (sec0, k) {
    var els = sec0.items.concat(sec0.notes),
      /* the outermost groups hold the rest */
      tops = sec0.groups.filter(function (g) {
        return !sec0.groups.some(function (o) {
          return (o.members || []).indexOf(g.id) >= 0;
        });
      }),
      fill = function (pad) {
        tops.forEach(function (g) {
          var ids = leaves(g),
            mine = els.filter(function (e) {
              return ids.indexOf(e.id) >= 0 && !done[e.id];
            });
          if (mine.length)
            box(g.id, g.label || 'Group', pad, function (p2) {
              mine.forEach(function (e) {
                node(e, p2);
              });
            });
        });
        els.forEach(function (e) {
          node(e, pad);
        });
      };
    if (X.secs.length > 1 && els.some((e) => !done[e.id])) box('section' + k, sec0.name, '  ', fill);
    else fill('  ');
  });
  X.rels.concat(X.links).forEach(function (l) {
    var arrow = { none: '---', both: '<-->' }[linkArrow(l)] || '-->',
      /* a relationship says how far it is checked, as an item does */
      label = mmText((l.label || '') + (R.indexOf(l) >= 0 ? ' (' + (l.status || 'my link') + ')' : ''), 120);
    out.push('  ' + id(l.from) + ' ' + arrow + (label ? '|"' + label + '"| ' : ' ') + id(l.to));
  });
  return out;
}

/* ---------- mind map ---------- */
function mmMind(X) {
  var id = mmIds(),
    n = 0,
    out = ['mindmap', '  root(("' + mmText(X.name, 80) + '"))'],
    seen = {},
    here = {},
    add = function (text, deep) {
      out.push('  '.repeat(deep + 1) + id('m' + n++) + '["' + text + '"]');
    },
    one = function (e, deep) {
      if (seen[e.id]) return;
      seen[e.id] = 1;
      add(mmName(e), deep);
      elmKids(e.id).forEach(function (k) {
        if (here[k]) one(here[k], deep + 1);
      });
    };
  X.items.concat(X.notes).forEach(function (e) {
    here[e.id] = e;
  });
  if (!Object.keys(here).length) return null;
  X.secs.forEach(function (sec0) {
    var els = prtTop(sec0.items.concat(sec0.notes)),
      deep = sec0.name ? 2 : 1;
    if (!els.length) return;
    if (sec0.name) add(mmText(sec0.name, 80), 1);
    if (!sec0.notes.length && !sec0.name)
      /* a whole workspace goes by kind */
      return KINDS.forEach(function (k) {
        var l = els.filter(function (e) {
          return e.kind === k[0];
        });
        if (l.length) add(mmText(k[1]), 1);
        l.forEach(function (e) {
          one(e, 2);
        });
      });
    els.forEach(function (e) {
      one(e, deep);
    });
  });
  return out;
}

/* ---------- timeline ---------- */
function mmTime(X) {
  var days = {},
    put_ = function (day, words) {
      if (isoOk(day)) (days[day] = days[day] || []).push(words);
    };
  X.items
    .map(itemRow)
    .concat(X.notes.map(noteRow))
    .forEach(function (r) {
      var name = mmText(r.title, 80);
      if (r.start && r.start === r.end) return put_(r.start, name);
      put_(r.start, name + ' starts');
      put_(r.end, name + (r.start ? ' ends' : ' is due'));
      put_(r.date, name);
    });
  var all = Object.keys(days).sort();
  if (!all.length) return null;
  return ['timeline', '  title ' + mmText(X.name, 80)].concat(
    all.map(function (d) {
      return '  ' + d + ' : ' + days[d].join(' : ');
    }),
  );
}

/* ---------- tables ---------- */
function mmTables(X) {
  var id = mmIds(),
    tables = X.items.concat(X.notes).filter(function (e) {
      return tblOf(e.id);
    }),
    here = {},
    ties = [];
  if (!tables.length) return null;
  tables.forEach(function (t) {
    here[t.id] = 1;
  });
  var out = ['erDiagram'];
  tables.forEach(function (t) {
    out.push('  ' + id(t.id) + '["' + mmText(t.kind ? t.name : noteText(t), 80) + '"] {');
    tblCols(t.id).forEach(function (c, i) {
      /* a column has a plain name of its own, and its real name beside it */
      var plain = c.label
        .normalize('NFKD')
        .replace(/[^A-Za-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
      if (!/^[A-Za-z]/.test(plain)) plain = 'column_' + (i + 1);
      out.push('    ' + (c.to ? 'link' : c.type || 'text') + ' ' + plain + ' "' + c.label.replace(/["\n]/g, "'") + '"');
      if (c.to && here[c.to]) ties.push('  ' + id(t.id) + ' }o--o{ ' + id(c.to) + ' : "' + mmText(c.label, 80) + '"');
    });
    out.push('  }');
  });
  return out.concat(ties);
}

/* ---------- shares of a whole ---------- */
function mmPie(title, list) {
  var n = {};
  list.forEach(function (k) {
    n[k] = (n[k] || 0) + 1;
  });
  var keys = Object.keys(n).sort(function (a, b) {
    return n[b] - n[a] || a.localeCompare(b);
  });
  if (!keys.length) return null;
  return ['pie showData', '  title ' + mmText(title, 80)].concat(
    keys.map(function (k) {
      return '  "' + k.replace(/["\n]/g, "'") + '" : ' + n[k];
    }),
  );
}
function mmKinds(X) {
  return mmPie(
    X.name,
    X.items
      .map(function (i) {
        return kindName(i.kind);
      })
      .concat(X.notes.map(() => 'note')),
  );
}
function mmTrust(X) {
  return mmPie(
    X.name,
    X.items.map(function (i) {
      return i.status || 'not checked';
    }),
  );
}

/* ---------- the dialog ---------- */
/* [{id, label, text}] for the diagrams that have something to show */
function mmAll(X) {
  return MM_KINDS.map(function (k) {
    var lines = k[2](X);
    return lines && { id: k[0], label: k[1], text: lines.join('\n') + '\n' };
  }).filter(Boolean);
}
/* a Markdown file, so GitHub and Obsidian draw it on opening */
function mmFile(X, d) {
  return ['# ' + X.name.replace(/\s+/g, ' '), '```mermaid\n' + d.text + '```'].concat(X.left).join('\n\n') + '\n';
}
function mmDialog(scope) {
  var X = xRecords(scope),
    all = mmAll(X);
  if (!all.length) return toast('There is nothing here to draw yet.');
  var text = h('textarea', { rows: 14, readonly: true, 'aria-label': 'Mermaid text', style: 'width:100%' }),
    pick = h(
      'select',
      { 'aria-label': 'Diagram' },
      all.map(function (d) {
        return h('option', { value: d.id, text: d.label });
      }),
    ),
    now_ = function () {
      return all[pick.selectedIndex];
    };
  pick.onchange = function () {
    text.value = now_().text;
  };
  pick.onchange();
  modal(
    'Diagram as Mermaid',
    h(
      'div',
      { class: 'stack' },
      h('p', { class: 'small mute', text: 'GitHub, Obsidian and other tools draw this text as a diagram.' }),
      h('label', { class: 'small' }, 'Diagram ', pick),
      text,
      X.left.map(function (t) {
        return h('p', { class: 'small mute', text: t });
      }),
      h(
        'div',
        { class: 'frow' },
        btn('Back', function () {
          exportDialog(scope);
        }),
        btn('Copy', function () {
          xCopyBox(now_().text, 'Paste it where Mermaid is drawn.');
        }),
        btn(
          'Save as Markdown',
          guard(function () {
            return xSaveText(xName(scope) + ' diagram.md', mmFile(X, now_()));
          }),
          'primary',
        ),
      ),
    ),
  );
}
if (window.__calls && window.__store)
  window.__mermaid = function (scope) {
    var X = xRecords(scope);
    return { all: mmAll(X), left: X.left };
  };
