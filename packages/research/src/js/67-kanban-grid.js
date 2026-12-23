/* ---------- Kanban, rows and other columns (spec/62) ----------
   Rows put the cards in lanes, such as a lane for each owner. Columns can be any property with a few values, in
   place of the stage. Moving a card changes both on the note, in one step, with Undo. The choice is part of how
   this person sees the page. */
/* what a lane or the list is called for the cards with no value */
function kgNone(f) {
  return f.none || 'No ' + f.label.toLowerCase();
}
var KG = {
  none: { key: '', label: 'None' },
  stage: { key: 'stage', label: 'Stage', get: kbnStage, values: STAGES, set: true },
  kind: {
    key: 'kind',
    label: 'Kind',
    get: function (r) {
      return r.kind === 'note' || r.kind === 'to-do' ? r.kind : kgKind(r.kind);
    },
  },
};
function kgKind(id) {
  var k = KINDS.find(function (x) {
    return x[0] === id;
  });
  return k ? k[1] : String(id);
}
function kgText(v) {
  return v === true ? 'Yes' : v === false ? 'No' : Array.isArray(v) ? v.join(', ') : String(v == null ? '' : v);
}
/* what rows and columns can be: always stage, kind, owner and who does it, then any property with 2 to 12 values */
function kgFields(rows) {
  var out = [
      KG.stage,
      KG.kind,
      { key: 'own:owner', label: 'Owner', get: function (r) { return r.owner; }, src: 'own:owner', free: true, set: true },
      { key: 'actor', label: 'Who does it',
        none: 'No one named', get: function (r) { return r.actor; }, role: 'actor', free: true, set: true },
    ], // prettier-ignore
    skip = ROLE_PROPS.actor.concat('stage', ROLE_PROPS.next, ROLE_PROPS.dependsOn);
  mxFields(rows).forEach(function (f) {
    if (f.key === 'own:owner' || (f.key.indexOf('p:') === 0 && skip.indexOf(f.key.slice(2).toLowerCase()) >= 0)) return;
    var seen = {};
    rows.forEach(function (r) {
      var t = kgText(f.get(r));
      if (t) seen[t] = 1;
    });
    var n = Object.keys(seen).length;
    if ((n < 2 && !f.levels) || n > 12) return;
    out.push({
      key: f.key,
      label: f.label,
      values: f.levels ? f.levels.map(kgText) : null,
      free: f.key.indexOf('p:') === 0,
      set: true,
      src: f.key,
      raw: f.get,
      get: function (r) {
        return kgText(f.get(r));
      },
      takes: function (r) {
        return mxTakes(r, f);
      },
    });
  });
  return out;
}
function kgField(fields, key) {
  return fields.find(function (f) {
    return f.key === key;
  });
}
/* the values it always has, in their order, then the others by name, so a lane never jumps when a card moves */
function kgValues(f, rows, more) {
  var fixed = f.values || [],
    seen = {};
  rows.forEach(function (r) {
    seen[f.get(r) || ''] = 1;
  });
  (more || []).forEach(function (v) {
    seen[v] = 1;
  });
  return fixed.concat(
    Object.keys(seen)
      .filter(function (v) {
        return v && fixed.indexOf(v) < 0;
      })
      .sort(function (a, b) {
        return a.localeCompare(b, undefined, { numeric: true });
      }),
  );
}
/* the change that gives a row this value; a yes, a number or a choice keeps its type */
function kgChange(f, rows, r, v) {
  if (f.key === 'stage') {
    var own = r.ref.c === 'plans',
      p = own ? null : propOf(r.rec, ['stage']);
    return { row: r, role: 'stage', src: own ? 'own:stage' : p ? p.src : 'p:stage', value: v };
  }
  var like =
    f.raw &&
    rows.find(function (x) {
      return f.get(x) === v;
    });
  return { row: r, role: f.role || f.key, src: f.src, value: like ? f.raw(like) : v };
}
function kgPut(K, r, col, row) {
  var ch = [],
    say = [];
  [
    [K.col, col],
    [K.row, row],
  ].forEach(function (x) {
    var f = x[0];
    if (!f.key || x[1] == null || f.get(r) === x[1]) return;
    if (!f.set) throw new Error('A card keeps its kind. Change it on the note itself.');
    if (f.takes && !f.takes(r)) throw new Error(wfTitle(r) + ' has no "' + f.label + '" to set.');
    if (f.key === 'stage' && !x[1] && r.ref.c === 'plans') throw new Error('A to-do always has a stage.');
    ch.push(kgChange(f, K.rows, r, x[1]));
    say.push(f.label.toLowerCase() + ' ' + (x[1] || 'none'));
  });
  if (!ch.length) return;
  S.pvFocus = r.ref.id;
  plSet(ch, wfTitle(r) + ': ' + say.join(', '));
}
function kgTry(K, r, col, row) {
  try {
    kgPut(K, r, col, row);
  } catch (e) {
    handleErr(e);
  }
}
function kgDrag(K) {
  return {
    over: function (x, y) {
      var at = document.elementFromPoint(x, y),
        cell = at && at.closest('#view .kg-cell, #view .kbn-wait .pl-wait');
      if (!cell) return null;
      var col = cell.getAttribute('data-col') || '',
        row = cell.getAttribute('data-row');
      return {
        el: cell,
        say: [col || kgNone(K.col), row].filter(Boolean).join(', '),
        col: col,
        row: row,
      };
    },
    drop: function (r, hit) {
      kgTry(K, r, hit.col, hit.row);
    },
  };
}
