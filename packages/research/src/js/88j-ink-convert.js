/* Convert (spec/14): one button turns the picked ink into what it most likely is, at once and with one Undo. When it
   could be more than one thing, the others are listed under the button. The shapes decide; Claude only reads the
   words, and gives a drawing its name. */
var INKC = { on: false };

/* ---------- what the pick could become, the likeliest first ---------- */
/* [{label, run}], or [] when there is nothing to convert */
function inkWays() {
  var list = inkPicked(),
    c = INKP.c;
  if (!list.length) return [];
  if (
    list.every(function (e) {
      return e.hl;
    })
  )
    return inkMarkWays(list, c);
  var an = inkSense(c, INKP.ids),
    way = function (label, o) {
      return {
        label: label,
        run: function () {
          return inkConvert(an, o || {});
        },
      };
    };
  /* a scribble on its own scratches out the ink that lies beneath it */
  if (!an.out.length && list.length === 1) {
    var all = inkSense(c),
      out = all.out.indexOf(list[0].id) >= 0 ? inkSense(c, inkTouching(list[0], c)).out : [];
    if (out[0] === list[0].id) an = Object.assign({}, an, { out: out, free: [] });
  }
  var boxes = an.shapes.length + an.holds.length;
  if (an.out.length || boxes || an.links.length) {
    var name = inkWaysName(an);
    return [way(name), way('Keep it as a drawing', { draw: true })];
  }
  if (!inkWritten(list) || !an.free.length) return [];
  var many = an.free.length > 1;
  return [
    way(many ? 'Make ' + an.free.length + ' notes' : 'Make a note'),
    many ? way('Make one note', { one: true }) : null,
    list.length > 1 ? way('Make a note for each word', { words: true }) : null,
    way('Keep it as a drawing', { draw: true }),
  ].filter(Boolean);
}
/* what the Convert button does with the ink that is picked */
function inkConvertPicked() {
  var way = inkWays()[0];
  return way ? Promise.resolve(way.run()) : Promise.resolve();
}
function inkTouching(r, c) {
  var b = inkGeo(r).b;
  return inkIds(
    inksWith(r, c).filter(function (e) {
      return !e.hl && inkGeo(e).ps.length && inkNear(b, inkMid(inkGeo(e).b), 4);
    }),
  );
}
function inkCount(n, one) {
  return n === 1 ? (/^[aeiou]/.test(one) ? 'an ' : 'a ') + one : n + ' ' + one + 's';
}
function inkAnd(l) {
  return l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0] || '';
}
function inkMadeOf(notes, links, groups) {
  return inkAnd(
    [
      notes && inkCount(notes, 'note'),
      links && inkCount(links, 'link'),
      groups && inkCount(groups, 'group') + (notes ? ' around ' + (notes > 1 ? 'them' : 'it') : ''),
    ].filter(Boolean),
  );
}
function inkWaysName(an) {
  var loose = an.free.filter(function (f) {
      return !f.names;
    }).length,
    made = inkMadeOf(an.shapes.length + loose, an.links.length, an.holds.length);
  if (!made) return 'Remove what is scratched out';
  return 'Make ' + made;
}
/* writing is several strokes, or one that turns back on itself; a plain line or curve is a drawing */
function inkWritten(list) {
  if (list.length > 1) return true;
  var g = inkGeo(list[0]);
  return inkLen(g.ps) > 1.5 * Math.hypot(g.b.w, g.b.h);
}

/* ---------- doing it ---------- */
function inkBusy(on) {
  INKC.on = on;
  if (INKP.mark) INKP.mark.classList.toggle('inkbusy', on);
}
/* o: {one, words, draw} picks another way than the likeliest */
function inkConvert(an, o) {
  var c = INKP.c,
    ids = INKP.ids.concat(
      an.out.filter(function (id) {
        return INKP.ids.indexOf(id) < 0;
      }),
    );
  uiMenuClose();
  if (INKC.on) return Promise.resolve();
  if (o.draw) an = { shapes: [], holds: [], links: [], out: [], free: [{ ids: ids, b: inkPickBox() }] };
  else if (o.one)
    an = Object.assign({}, an, {
      free: [{ ids: ids, b: inkPickBox() }],
    });
  inkBusy(true);
  if (S.sample && an.shapes.concat(an.free, an.links).length) toast('Claude is reading your ink\u2026');
  return inkSaved(ids)
    .then(function () {
      return inkRead(c, an, ids, !o.one);
    })
    .then(function (r) {
      inkBusy(false);
      var still = inkIds(inksAll(c));
      if (
        !ids.every(function (id) {
          return still.indexOf(id) >= 0;
        })
      ) {
        toast('The ink changed while Claude was reading it, so nothing was converted.');
        return;
      }
      return inkMake(c, ids, inkPlan(an, r, o), r.why);
    })
    .catch(function (er) {
      inkBusy(false);
      handleErr(er);
    });
}
/* what a tag was read as: {text} or {name} of a drawing */
function inkSaid(t) {
  var m = /^drawing:\s*(.*)$/i.exec(t || '');
  return m ? { text: '', name: m[1].slice(0, 60) } : { text: t || '', name: '' };
}
/* What will be made: {notes, links, groups, names, gone}. Ink that Claude cannot read, and that is in no box, stays. */
function inkPlan(an, r, o) {
  var p = { notes: [], links: [], groups: [], names: [], gone: an.out.slice(), left: 0 },
    use = function (x) {
      p.gone = p.gone.concat(x.ids);
    },
    linked = {};
  an.links.forEach(function (l) {
    linked[l.from] = linked[l.to] = 1;
  });
  an.shapes.forEach(function (x, i) {
    var t = inkSaid(r.read['B' + (i + 1)]);
    x.id = '';
    if (t.name && !linked[x.ref]) {
      p.names.push({ ids: x.ids, name: t.name });
      return;
    }
    x.id = uid();
    p.notes.push({ id: x.id, text: t.text || t.name, b: x.b, box: true, shape: x.kind, ids: x.ids });
    use(x);
  });
  an.free.forEach(function (f, i) {
    var t = inkSaid(r.read['T' + (i + 1)]);
    f.text = t.text;
    f.made = [];
    if (o.draw || t.name) {
      p.names.push({ ids: f.ids, name: t.name || t.text });
      return;
    }
    if (!t.text) {
      p.left++;
      return;
    }
    use(f);
    if (f.names) return;
    var x = f.b.x;
    (o.words ? t.text.split(/\s+/) : [t.text]).forEach(function (w) {
      var n = { id: uid(), text: w, b: { x: x, y: f.b.y, w: o.words ? MINW.note : f.b.w, h: f.b.h }, ids: f.ids };
      x += MINW.note + 16;
      f.made.push(n.id);
      p.notes.push(n);
    });
  });
  var idOf = function (ref) {
    if (ref.charAt(0) === '#') return ref.slice(1);
    return an.shapes.find(function (x) {
      return x.ref === ref;
    }).id;
  };
  an.links.forEach(function (l, i) {
    var t = inkSaid(r.read['L' + (i + 1)]);
    p.links.push({ from: idOf(l.from), to: idOf(l.to), arrow: l.arrow, label: t.text, ids: l.ids });
    use(l);
  });
  inkHolding(an, p);
  return p;
}
/* the groups, the inner ones first: a loop's boxes, its loose writing and the notes that were there already */
function inkHolding(an, p) {
  an.holds.forEach(function (g) {
    var mem = [];
    g.has.forEach(function (x) {
      var id = typeof x === 'string' ? inkTopGroup(x.slice(1), g.b) : x.id;
      if (id && mem.indexOf(id) < 0) mem.push(id);
    });
    an.free.forEach(function (f) {
      if (f.hold === g) mem = mem.concat(f.made);
    });
    if (!mem.length) return;
    g.id = uid();
    p.gone = p.gone.concat(g.ids);
    p.groups.push({ id: g.id, label: (g.name && g.name.text) || 'Group', members: mem, b: g.b });
  });
}
/* a note that has a group already comes with that group when all of it is inside, and stays where it is otherwise */
function inkTopGroup(id, b) {
  for (var g = parentGroup(id), n = 0; g && n < 6; g = parentGroup(id), n++) {
    var f = groupBox(g, INKP.c);
    if (!f || !inkNear(b, { x: f.x, y: f.y }, 12) || !inkNear(b, { x: f.x + f.w, y: f.y + f.h }, 12)) return '';
    id = g.id;
  }
  return id;
}
/* would a new note lie over ink that stays? Then all of it goes just below. */
function inkCovers(c, p) {
  var rest = inksIn(c).filter(function (e) {
    return !e.hl && p.gone.indexOf(e.id) < 0;
  });
  return p.notes.some(function (n) {
    var b = { x: n.b.x, y: n.b.y, w: Math.max(MINW.note, n.b.w), h: Math.max(MINH.note, n.b.h) };
    return rest.some(function (e) {
      return inkGeo(e).ps.some(function (q) {
        return inkNear(b, q, 0);
      });
    });
  });
}
function inkMake(c, ids, p, why) {
  var t0 = now(),
    box = inkPickBox(),
    down = box && inkCovers(c, p) ? box.h + 24 : 0,
    base = function (type) {
      return { topic: T.id, type: type, container: c.cid, by: 'you', createdAt: t0 };
    },
    named = p.names.filter(function (n) {
      return n.name;
    });
  if (!p.notes.length && !p.links.length && !p.groups.length && !p.gone.length && !named.length) {
    toast(inkLeft(p, why));
    inkMenu();
    return;
  }
  /* a drawing that was a note by itself stays that note, with its links, and has words now */
  var same = p.notes.length === 1 && !p.links.length && !p.groups.length && !named.length && nkWhole(p.gone);
  return elRun(
    function () {
      if (same) return [opUpd('boardels', same, nkTyped(same, p.notes[0], down))];
      var ops = p.notes.map(function (n) {
        var o = Object.assign(base('note'), {
          uid: S.me || '',
          text: n.text,
          x: Math.round(n.b.x),
          y: Math.round(n.b.y + down),
          w: Math.max(MINW.note, Math.min(420, Math.round(n.b.w))),
          fromInk: n.ids.slice(0, 200),
        });
        if (n.box) o.h = Math.max(MINH.note, Math.round(n.b.h));
        if (n.shape) o.shape = n.shape;
        return elAdd(n.id, o);
      });
      p.links.forEach(function (l) {
        var o = { from: l.from, to: l.to, label: l.label, arrow: l.arrow, fromInk: l.ids.slice(0, 200) };
        ops.push(elAdd(uid(), Object.assign(base('link'), o)));
      });
      p.groups.forEach(function (g) {
        var o = {
          uid: S.me || '',
          label: g.label,
          members: g.members,
          minW: Math.round(g.b.w),
          minH: Math.round(g.b.h),
        };
        ops.push(elAdd(g.id, Object.assign(base('group'), o)));
      });
      inksAll(c).forEach(function (e) {
        var n = named.find(function (x) {
          return x.ids.indexOf(e.id) >= 0;
        });
        if (p.gone.indexOf(e.id) >= 0) ops.push(elDel(e));
        else if (n) ops.push(opUpd('boardels', e, { nm: n.name, ig: n.ids[0] }));
      });
      return ops;
    },
    'Convert ink',
    inkMade(p, named, why),
  ).then(function () {
    inkClear();
    bev(
      'You turned a drawing into ' + (inkMadeOf(p.notes.length, p.links.length, p.groups.length) || 'something tidier'),
    );
  });
}
/* the words for what happened, and for what did not */
function inkMade(p, named, why) {
  var made = inkMadeOf(p.notes.length, p.links.length, p.groups.length),
    say = [];
  if (made) say.push('Made ' + made + '.');
  else if (p.gone.length) say.push('Removed what was scratched out.');
  if (named.length)
    say.push(
      'Kept the drawing of ' +
        inkAnd(
          named.map(function (n) {
            return '"' + n.name + '"';
          }),
        ) +
        '.',
    );
  if (p.left) say.push(inkLeft(p, why));
  return say.join(' ');
}
function inkLeft(p, why) {
  return why
    ? 'Claude cannot read ink in this view, so the writing stays as ink.'
    : 'Claude could not make out ' +
        (p.left || p.names.length ? 'some of the ink' : 'the ink') +
        ', so it stays as it is.';
}
