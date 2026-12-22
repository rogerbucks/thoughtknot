/* Derived notes, part 2 (spec/29): what a derived note can be made from. A source is a note (its id alone),
   'item:<id>', 'section:<id>' or 'page:<id>'. A section or a page gives the words of everything it holds, but never
   another derived note. So a summary kept on its own page does not feed itself.
   A derived note also keeps fromItems, every item whose words went into it, and fromHeld, the ones that were held. Content from Obsidian stays held back
   from sharing in the derived note too, even after it is edited, copied or detached (spec/19). */
var DER_MOST = 60000;
function derRef(s) {
  var m = /^(item|section|page):(.+)$/.exec(String(s));
  return m ? { k: m[1], id: m[2] } : { k: 'note', id: String(s) };
}
function derRecOf(s) {
  var r = derRef(s);
  if (r.k === 'item') return itemById(r.id);
  if (r.k === 'section') return cById(r.id);
  return (r.k === 'page' ? pageById(r.id) : derNote(r.id)) || null;
}
/* a source by name, for the dialogs and the Outputs view */
function derName(s, n) {
  var o = derRecOf(s),
    k = derRef(s).k;
  if (!o) return 'a deleted ' + k;
  if (k === 'note') return '"' + trunc(o.text, n || 50) + '"';
  return (k === 'item' ? '' : k + ' ') + trunc(k === 'item' ? nameCode(o) : o.name, n || 50);
}
function derItemText(i) {
  var line = function (label, v) {
      return v == null || v === '' ? '' : label + ': ' + (Array.isArray(v) ? v.join(', ') : String(v));
    },
    f = i.f || {},
    props = i.props || {};
  return [nameCode(i), i.definition, i.note, line('Owner', i.owner), line('Version', i.version), line('Start', i.start)]
    .concat(
      line('Due', i.due),
      fieldsFor(i.kind).map(function (x) {
        return line(x.label, f[x.id]);
      }),
      Object.keys(props).map(function (k) {
        return typeof props[k] === 'object' && !Array.isArray(props[k]) ? '' : line(k, props[k]);
      }),
    )
    .filter(Boolean)
    .join('\n');
}
/* what a section holds, whatever tag filter the screen has on */
function derSectionEls(c) {
  if (c.kind === 'kanban') return { items: [], notes: [], plans: P };
  var E = tvAll(elemsOf, null, [c]);
  return {
    items: E.items,
    plans: [],
    notes: E.notes.filter(function (n) {
      return !derOf(n);
    }),
  };
}
/* the pieces of text a source gives, in reading order, and the items they came from */
function derPieces(s) {
  var r = derRef(s),
    o = derRecOf(s),
    out = { text: [], items: [], held: [] };
  if (!o) return out;
  var item = function (i) {
      out.text.push(derItemText(i));
      out.items.push(i.id);
    },
    note = function (n) {
      out.text.push(String(n.text || ''));
      out.items = out.items.concat(n.itemId ? [n.itemId] : [], n.itemIds || [], n.fromItems || []);
      out.held = out.held.concat(n.fromHeld || []);
    },
    section = function (c, order) {
      var E = derSectionEls(c);
      out.text.push('## ' + c.name);
      order(E.notes.concat(E.items)).forEach(function (e) {
        if (e.kind) item(e);
        else note(e);
      });
      E.plans.forEach(function (p) {
        out.text.push([p.action, p.why, p.owner, p.stage || p.status].filter(Boolean).join('. '));
      });
    };
  if (r.k === 'note') note(o);
  else if (r.k === 'item') item(o);
  else if (r.k === 'section')
    section(o, function (list) {
      return list;
    });
  else {
    out.text.push('# ' + o.name);
    (o.containers || [])
      .map(cById)
      .filter(Boolean)
      .forEach(function (c) {
        section(c, function (list) {
          return ordSort(list, ordAts(o.id));
        });
      });
  }
  return out;
}
/* Pieces are worked out once while the app draws, however many derived notes read the same page. */
var DER_ONCE = null;
function derPiecesOnce(s) {
  if (!DER_ONCE) {
    DER_ONCE = {};
    Promise.resolve().then(function () {
      DER_ONCE = null;
    });
  }
  return DER_ONCE[s] || (DER_ONCE[s] = derPieces(s));
}
function derSrcText(ids) {
  return ids
    .map(function (s) {
      return derPiecesOnce(s).text.join('\n\n');
    })
    .join('\n\n');
}
/* The fingerprint of the sources. A page's or section's pieces are sorted first, so moving things around does not
   make a derived note out of date. Notes alone keep the fingerprint they always had. */
function derPrint(ids) {
  var plain = ids.every(function (s) {
    return derRef(s).k === 'note';
  });
  return trHash(
    plain
      ? derSrcText(ids)
      : ids
          .map(function (s) {
            return derPiecesOnce(s).text.slice().sort().join('\n\n');
          })
          .join('\n\n'),
  );
}
function derItemsUsed(ids) {
  var seen = {};
  ids.forEach(function (s) {
    derPiecesOnce(s).items.forEach(function (i) {
      seen[i] = 1;
    });
  });
  return Object.keys(seen);
}
/* the used items that are held back now, so the note stays held back even if one of them is deleted later */
function derHeldNow(ids) {
  var was = {};
  ids.forEach(function (s) {
    derPiecesOnce(s).held.forEach(function (i) {
      was[i] = 1;
    });
  });
  return derItemsUsed(ids).filter(function (id) {
    var i = derItemAny(id);
    return i ? vpHeld(i) || shareBlocked(i) : was[id];
  });
}
function derItemAny(id) {
  return (S.items || []).find(function (x) {
    return x.id === id;
  });
}
/* what makes this set of sources unusable, in words; '' when it is fine */
function derCannot(ids) {
  if (!ids.length) return 'Choose what to make it from.';
  if (ids.length > 20) return 'Choose at most 20 sources, or the section or page that holds them.';
  var gone = ids.find(function (s) {
    return !derRecOf(s);
  });
  if (gone) return 'The source ' + derRef(gone).k + ' was deleted.';
  if (!derHasWords(ids)) return 'The source ' + derRef(ids[0]).k + ' is empty.';
  var n = derSrcText(ids).length;
  if (n > DER_MOST)
    return (
      'That is too much for one note: ' +
      n.toLocaleString('en') +
      ' characters, and the most is ' +
      DER_MOST.toLocaleString('en') +
      '. Choose one section or fewer sources.'
    );
  return '';
}
/* a page or section with only its own headings has nothing to say */
function derHasWords(ids) {
  return ids.some(function (s) {
    return derPiecesOnce(s).text.some(function (t) {
      return t.trim() && !/^##? /.test(t);
    });
  });
}
/* the canvas the new note goes on, and the box it goes beside */
function derPlace(ids, cid) {
  var on = function (s, c) {
    var r = derRef(s),
      o = derRecOf(s);
    if (r.k === 'note') return noteOn(o, c);
    return r.k === 'item' && !!layOf(r.id, c);
  };
  var home = function (s) {
    var r = derRef(s),
      o = derRecOf(s);
    if (r.k === 'note') return o.container || 'main';
    if (r.k === 'section' && o.kind === 'board') return o.id;
    var pg = r.k === 'page' ? o : r.k === 'section' ? pagesShowing(o.id)[0] : null,
      c =
        pg &&
        (pg.containers || []).map(cById).find(function (x) {
          return x && x.kind === 'board';
        });
    return c ? c.id : '';
  };
  var id =
      cid ||
      ids.map(home).find(function (x) {
        return x;
      }) ||
      'main',
    c = { cid: id, filter: {} },
    here = ids.filter(function (s) {
      return on(s, c);
    });
  return {
    c: c,
    links: here.map(function (s) {
      return derRef(s).id;
    }),
    near: here.length ? boxOf(derRef(here[0]).id, c) : null,
  };
}

/* ---------- content from Obsidian stays held back ---------- */
function derHeld(o) {
  if (!o || !(o.fromItems || o.fromHeld)) return false;
  return (
    (o.fromItems || []).some(function (id) {
      var i = derItemAny(id);
      return !!i && (vpHeld(i) || shareBlocked(i));
    }) ||
    (o.fromHeld || []).some(function (id) {
      return !derItemAny(id);
    })
  );
}
(function () {
  var rec0 = vpHeldRec;
  vpHeldRec = function (c, o) {
    return rec0.apply(this, arguments) || (c === 'boardels' && derHeld(o));
  };
  /* runs fn with held derived notes out of view; what it returns, and how many were left out */
  var without = function (fn, self, args) {
    var all = EL,
      n = 0;
    EL = EL.filter(function (e) {
      var h_ = e.type === 'note' && derHeld(e);
      if (h_) n++;
      return !h_;
    });
    try {
      return { r: fn.apply(self, args), n: n };
    } finally {
      EL = all;
    }
  };
  var blocks0 = xBlocks;
  xBlocks = function () {
    var x = without(blocks0, this, arguments);
    if (x.n && Array.isArray(x.r))
      x.r = x.r.concat([{ p: nOf(x.n, 'derived note', 'derived notes') + ' left out: made from Obsidian content.' }]);
    return x.r;
  };
  var boards0 = bnBoards;
  bnBoards = function (scope, opts) {
    if (opts && opts.keepHeld) return boards0.apply(this, arguments);
    var x = without(boards0, this, arguments);
    x.r.left += x.n;
    return x.r;
  };
})();
