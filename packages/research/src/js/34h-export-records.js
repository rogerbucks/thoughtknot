/* ---------- what a diagram or linked data is made from (spec/33). ----------
   The records of one export, read inside the export (34). So what is held back from sharing is already out of view.
   `left` says in words what was left out. */
function xRecords(scope) {
  var ask = {
      kind: 'records',
      read: function () {
        return xRead(scope);
      },
    },
    said = xBlocks(ask).map(function (b) {
      return b.p;
    });
  return Object.assign(ask.got, { left: said.filter(Boolean) });
}
/* A workspace gives its public snapshot: items, relationships, sources and answered questions. A page, a section or a
   selection gives its items and notes, and what links them. secs are its sections, each {name, items, notes, groups}. */
function xRead(scope) {
  var open = function (i) {
      return !shareBlocked(i);
    },
    whole = scope.kind === 'workspace',
    secs = whole ? [{ name: '', items: I, notes: [], groups: [] }] : xSections(scope),
    out = { name: xTitle(scope), secs: secs, items: [], notes: [] },
    here = {};
  secs.forEach(function (x) {
    x.items = x.items.filter(open);
    ['items', 'notes'].forEach(function (k) {
      x[k].forEach(function (e) {
        if (!here[e.id]) out[k].push(e);
        here[e.id] = 1;
      });
    });
  });
  var both = function (l) {
    return here[l.from] && here[l.to];
  };
  out.rels = R.filter(both);
  out.links = EL.filter(function (e) {
    return e.type === 'link' && both(e);
  });
  out.qs = whole
    ? Q.filter(function (q) {
        return q.state === 'answered';
      })
    : [];
  out.srcs = SR.slice();
  return out;
}
function xSections(scope) {
  if (scope.kind === 'selection') {
    var all = cvWithin(scope.ids);
    return [Object.assign({ name: '', groups: all.map(grpById).filter(Boolean) }, xPicked(scope.ids))];
  }
  var ids = scope.kind === 'container' ? [scope.id] : (pageById(scope.id) || {}).containers || [];
  return ids
    .map(cById)
    .filter(Boolean)
    .map(function (c) {
      var E = elemsOf(c);
      return { name: c.name, items: E.items, notes: E.notes, groups: groupsIn(E.ctx) };
    });
}

/* ---------- saving text as a file, and the row in the Export dialog ---------- */
function xSaveText(file, data, said) {
  var C = window.claude;
  return (C && C.use ? C.use('downloads') : Promise.resolve(null)).then(function (D) {
    if (!D || !D.save) return xCopyBox(data, 'Saving files is not available here. Copy this instead.');
    return D.save({ filename: file, data: data }).then(
      function () {
        toast(said || 'Saved ' + file + '.');
      },
      function (e) {
        if (e && e.code === 'declined') return;
        xCopyBox(data, 'The file could not be saved. Copy this instead.');
      },
    );
  });
}
function xdRow(scope) {
  var b = function (label, fn) {
    return h('button', {
      class: 'btn',
      type: 'button',
      text: label,
      onclick: guard(function () {
        return fn(scope);
      }),
    });
  };
  return h(
    'div',
    { class: 'row', style: 'margin-top:8px' },
    b('Diagram (Mermaid)', mmDialog),
    b('Linked data (JSON-LD)', ldSave),
  );
}
