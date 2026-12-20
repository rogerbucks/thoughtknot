/* ---------- export: files, share sheet, copy (stream E) ---------- */
/* One block model, three renderers, so Markdown, HTML and text always say the same thing. */
function xBlocks(scope) {
  var B = [],
    I2 = I.slice(),
    stamp =
      'Exported ' +
      today() +
      (T.asOf ? ' \u00b7 as of ' + T.asOf : '') +
      ' \u00b7 research board standard ' +
      STD_VERSION;
  var itemRows = function (its) {
    return its.map(function (i) {
      return [
        i.name + (i.code ? ' (' + i.code + ')' : ''),
        i.kind,
        i.status || 'not checked',
        [i.owner, i.version && ver(i.version), i.asOf].filter(Boolean).join(', '),
      ];
    });
  };
  var itemsTable = function (its) {
    return its.length
      ? { table: { head: ['Name', 'Kind', 'Status', 'Owner, version, date'], rows: itemRows(its) } }
      : { p: 'No items.' };
  };
  var relList = function (its) {
    var ids = {};
    its.forEach(function (i) {
      ids[i.id] = 1;
    });
    var rs = R.filter(function (r) {
      return ids[r.from] && ids[r.to];
    });
    return rs.length
      ? {
          ul: rs.map(function (r) {
            return (
              itemById(r.from).name +
              ' \u2014 ' +
              r.label +
              ' \u2192 ' +
              itemById(r.to).name +
              ' (' +
              (r.status || 'my link') +
              ')'
            );
          }),
        }
      : null;
  };
  if (scope.kind === 'page') {
    var pg = PG.find(function (p) {
      return p.id === scope.id;
    });
    if (!pg) return B;
    B.push({ h: 1, text: pg.name }, { p: T.name + ' \u00b7 ' + stamp });
    if (/^\./.test(pg.name)) B.push({ p: 'Internal page: not part of the publishable set.' });
    (pg.containers || []).forEach(function (cid) {
      var c = cById(cid);
      if (!c) return;
      var E = elemsOf(c);
      B.push({ h: 2, text: c.name });
      if (c.kind === 'kanban') {
        B.push({
          table: {
            head: ['Stage', 'Priority', 'Action'],
            rows: P.map(function (p) {
              return [p.stage || 'Backlog', p.pri || '', p.action];
            }),
          },
        });
        return;
      }
      B.push(itemsTable(E.items));
      var rl = relList(E.items);
      if (rl) B.push({ h: 3, text: 'Relationships' }, rl);
      if (E.notes.length)
        B.push(
          { h: 3, text: 'Notes' },
          {
            ul: E.notes.map(function (n) {
              return n.text + (n.url ? ' (' + n.url + ')' : '');
            }),
          },
        );
    });
    return B;
  }
  if (scope.kind === 'container') {
    var c = cById(scope.id);
    if (!c) return B;
    var E = elemsOf(c);
    B.push({ h: 1, text: c.name }, { p: T.name + ' \u00b7 ' + stamp }, itemsTable(E.items));
    var rl2 = relList(E.items);
    if (rl2) B.push({ h: 2, text: 'Relationships' }, rl2);
    return B;
  }
  /* workspace: the public snapshot. Leaves out .Plan, .Rules, Review and internal pages. */
  var ck = I2.filter(function (i) {
    return i.status === 'official';
  }).length;
  B.push(
    { h: 1, text: T.name },
    { p: stamp },
    { p: 'Checked ' + ck + ' of ' + I2.length + ' items, ' + (I2.length - ck) + ' not checked.' },
  );
  var w5 = T.w5 || {},
    cells = ['who', 'what', 'when', 'where', 'why', 'how'].filter(function (k) {
      return w5[k];
    });
  if (cells.length)
    B.push({
      table: {
        head: ['', ''],
        rows: cells.map(function (k) {
          return [k.charAt(0).toUpperCase() + k.slice(1), w5[k]];
        }),
      },
    });
  KINDS.forEach(function (k) {
    var l = I2.filter(function (i) {
      return i.kind === k[0];
    });
    if (l.length) B.push({ h: 2, text: k[1] }, itemsTable(l));
  });
  var rl3 = relList(I2);
  if (rl3) B.push({ h: 2, text: 'Relationships' }, rl3);
  var pub = PG.filter(function (p) {
    return !/^\./.test(p.name);
  });
  if (pub.length)
    B.push(
      { h: 2, text: 'Pages' },
      {
        ul: pub.map(function (p) {
          return p.name;
        }),
      },
    );
  var ans = Q.filter(function (q) {
    return q.state === 'answered';
  });
  if (ans.length)
    B.push(
      { h: 2, text: 'Findings' },
      {
        ul: ans.map(function (q) {
          return q.text + ': ' + ((q.result || {}).finding || '') + ' (' + (q.fstatus || 'not checked') + ')';
        }),
      },
    );
  if (SR.length)
    B.push(
      { h: 2, text: 'Sources' },
      {
        ul: SR.map(function (x) {
          return (x.title || x.url) + (x.owner ? ', ' + x.owner : '') + ': ' + x.url;
        }),
      },
    );
  return B;
}
function xEsc(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function xCell(t) {
  return String(t == null ? '' : t)
    .replace(/\|/g, '\\|')
    .replace(/\n/g, ' ');
}
function toMd(B) {
  return (
    B.map(function (b) {
      if (b.h) return '#'.repeat(b.h) + ' ' + b.text;
      if (b.p != null) return b.p;
      if (b.ul)
        return b.ul
          .map(function (x) {
            return '- ' + x;
          })
          .join('\n');
      if (b.table) {
        var t = b.table;
        return [
          '| ' + t.head.map(xCell).join(' | ') + ' |',
          '| ' +
            t.head
              .map(function () {
                return '---';
              })
              .join(' | ') +
            ' |',
        ]
          .concat(
            t.rows.map(function (r) {
              return '| ' + r.map(xCell).join(' | ') + ' |';
            }),
          )
          .join('\n');
      }
      return '';
    }).join('\n\n') + '\n'
  );
}
function toHtml(B, title) {
  var body = B.map(function (b) {
    if (b.h) return '<h' + b.h + '>' + xEsc(b.text) + '</h' + b.h + '>';
    if (b.p != null) return '<p>' + xEsc(b.p) + '</p>';
    if (b.ul)
      return (
        '<ul>' +
        b.ul
          .map(function (x) {
            return '<li>' + xEsc(x) + '</li>';
          })
          .join('') +
        '</ul>'
      );
    if (b.table)
      return (
        '<table><thead><tr>' +
        b.table.head
          .map(function (x) {
            return '<th>' + xEsc(x) + '</th>';
          })
          .join('') +
        '</tr></thead><tbody>' +
        b.table.rows
          .map(function (r) {
            return (
              '<tr>' +
              r
                .map(function (x) {
                  return '<td>' + xEsc(x) + '</td>';
                })
                .join('') +
              '</tr>'
            );
          })
          .join('') +
        '</tbody></table>'
      );
    return '';
  }).join('\n');
  return (
    '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>' +
    xEsc(title) +
    '</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:900px;margin:2em auto;padding:0 1em}table{border-collapse:collapse}th,td{border:1px solid #ccc;padding:4px 8px;text-align:left;vertical-align:top}</style></head><body>\n' +
    body +
    '\n</body></html>\n'
  );
}
function toText(B) {
  return (
    B.map(function (b) {
      if (b.h) return b.text.toUpperCase();
      if (b.p != null) return b.p;
      if (b.ul)
        return b.ul
          .map(function (x) {
            return '\u2022 ' + x;
          })
          .join('\n');
      if (b.table)
        return b.table.rows
          .map(function (r) {
            return r.filter(Boolean).join(' \u2014 ');
          })
          .join('\n');
      return '';
    }).join('\n\n') + '\n'
  );
}
/* RFC 4180 */
function toCsv(B) {
  var t = B.filter(function (b) {
    return b.table;
  })[0];
  if (!t) return '';
  var q = function (v) {
    v = String(v == null ? '' : v);
    return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  var rows = [t.table.head].concat(t.table.rows);
  B.filter(function (b) {
    return b.table;
  })
    .slice(1)
    .forEach(function (b) {
      rows = rows.concat(b.table.rows);
    });
  return (
    rows
      .map(function (r) {
        return r.map(q).join(',');
      })
      .join('\r\n') + '\r\n'
  );
}
function xName(scope) {
  var n =
    scope.kind === 'page'
      ? (
          PG.find(function (p) {
            return p.id === scope.id;
          }) || {}
        ).name
      : scope.kind === 'container'
        ? (cById(scope.id) || {}).name
        : T.name;
  return (
    String(n || 'export')
      .replace(/[^\w .-]+/g, ' ')
      .trim()
      .slice(0, 80) || 'export'
  );
}
function xSave(scope, fmt) {
  var B = xBlocks(scope),
    name = xName(scope),
    data = fmt === 'md' ? toMd(B) : fmt === 'html' ? toHtml(B, name) : toCsv(B);
  if (!data) return Promise.reject(new Error('Nothing to export as a table here.'));
  var C = window.claude;
  return (C && C.use ? C.use('downloads') : Promise.resolve(null)).then(function (D) {
    if (!D || !D.save) {
      xCopyBox(data, 'Saving files is not available here. Copy this instead.');
      return;
    }
    return D.save({ filename: name + '.' + fmt, data: data }).then(
      function (r) {
        toast(r && r.status === 'delivered' ? 'Sent.' : 'Saved ' + name + '.' + fmt + '.');
      },
      function (e) {
        if (e && e.code === 'declined') return;
        if (e && e.code === 'host_unavailable') {
          toast('This app cannot save files. Open it in a browser to save.');
          return;
        }
        xCopyBox(data, 'The file could not be saved (' + ((e && e.code) || 'error') + '). Copy this instead.');
      },
    );
  });
}
function xShare(scope) {
  var B = xBlocks(scope),
    text = toText(B),
    title = xName(scope);
  if (navigator.share) {
    return navigator.share({ title: title, text: text }).then(
      function () {
        toast('Shared.');
      },
      function (e) {
        if (e && e.name === 'AbortError') return;
        xCopyBox(text, 'The share sheet is blocked here. Copy this and paste it into Notes or anywhere else.');
      },
    );
  }
  xCopyBox(text, 'No share sheet here. Copy this and paste it into Notes or anywhere else.');
  return Promise.resolve();
}
function xCopyBox(text, msg) {
  var ta = h('textarea', { rows: 14, readonly: true, 'aria-label': 'Export text', style: 'width:100%' });
  ta.value = text;
  modal(
    'Copy',
    h(
      'div',
      null,
      h('p', { class: 'small mute', text: msg }),
      ta,
      h(
        'div',
        { class: 'frow' },
        h('button', {
          class: 'btn primary',
          type: 'button',
          onclick: function () {
            ta.select();
            var ok = false;
            try {
              ok = document.execCommand('copy');
            } catch (e) {}
            (navigator.clipboard && navigator.clipboard.writeText
              ? navigator.clipboard.writeText(text).then(
                  function () {
                    return true;
                  },
                  function () {
                    return ok;
                  },
                )
              : Promise.resolve(ok)
            ).then(function (done) {
              toast(done ? 'Copied.' : 'Select the text and copy it.');
            });
          },
          text: 'Copy',
        }),
      ),
    ),
  );
  setTimeout(function () {
    ta.focus();
    ta.select();
  }, 50);
}
function exportDialog(scope) {
  scope = scope || { kind: 'workspace' };
  var what =
    scope.kind === 'workspace'
      ? 'the public snapshot of "' + T.name + '" (leaves out .Plan, .Rules, Review and internal pages)'
      : scope.kind === 'page'
        ? 'the page "' + xName(scope) + '"'
        : 'the container "' + xName(scope) + '"';
  var b = function (label, fn, primary) {
    return h('button', {
      class: 'btn' + (primary ? ' primary' : ''),
      type: 'button',
      onclick: function () {
        Promise.resolve().then(fn).catch(handleErr);
      },
      text: label,
    });
  };
  modal(
    'Export',
    h(
      'div',
      null,
      h('p', { text: 'Export ' + what + '.' }),
      (function () {
        var pf = typeof userSet === 'function' ? userSet('exportFmt') : 'md';
        return h(
          'div',
          { class: 'row' },
          b(
            'Markdown (.md)',
            function () {
              return xSave(scope, 'md');
            },
            pf === 'md',
          ),
          b(
            'Web page (.html)',
            function () {
              return xSave(scope, 'html');
            },
            pf === 'html',
          ),
          b(
            'Table (.csv)',
            function () {
              return xSave(scope, 'csv');
            },
            pf === 'csv',
          ),
        );
      })(),
      h(
        'div',
        { class: 'row', style: 'margin-top:8px' },
        b('Share\u2026 (Notes, Mail, Messages)', function () {
          return xShare(scope);
        }),
        b('Copy as text', function () {
          xCopyBox(toText(xBlocks(scope)), 'Paste into Notes, a doc or a message.');
        }),
      ),
      h('p', {
        class: 'small mute',
        text: 'To add to a shared Apple Note: Share, choose Notes, then pick the shared note. On the iPhone app, saving a file also opens the share sheet. Trust labels travel with every row, so nothing reads as official unless it is.',
      }),
    ),
  );
}
