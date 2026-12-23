/* A note opens as a page (spec/54). Its words after the first line, and its pieces, become notes on a canvas of its own.
   The note stays the same note: its card, links, comments and address are as they were. The page's record names its
   note, and the page takes its name from the note's first line. Nothing is kept twice. */
var NTP = { col: 3, colPhone: 2, w: 240, gap: 24, most: 100, thumb: 44, list: null, by: null, in: {} };

/* ---------- which page is a note's ---------- */
function ntRec(id) {
  return cvRec(id) || itemById(id) || null;
}
/* the oldest page that names the note; read once for each list of pages */
function ntPage(id) {
  if (NTP.list !== PG) {
    NTP.list = PG;
    NTP.by = {};
    PG.forEach(function (p) {
      var was = p.note && NTP.by[p.note];
      if (p.note && (!was || (p.createdAt || 0) < (was.createdAt || 0))) NTP.by[p.note] = p;
    });
  }
  return NTP.by[id] || null;
}
function ntCanvas(p) {
  return (p.containers || []).map(cById).filter(function (c) {
    return c && c.kind === 'board';
  })[0];
}
/* What is on a page's canvases, in reading order. The page's own note is not one of them. */
function ntOn(p) {
  return (p.containers || [])
    .map(cById)
    .filter(function (c) {
      return c && c.kind === 'board';
    })
    .reduce(function (out, c) {
      return ordCanvas(p, c).blocks.reduce(function (o, b) {
        return o.concat(
          b.els.filter(function (e) {
            return e.id !== p.note;
          }),
        );
      }, out);
    }, []);
}
/* The first line as plain words. A page made on an internal page stays internal, whatever the note says. */
function ntName(rec, dot) {
  var line = trunc(mdPlain(String(rec.name || rec.text || '').split('\n')[0]).trim(), 120) || nwBare(rec);
  return dot && !/^\./.test(line) ? '.' + line : line;
}

/* ---------- opening it for the first time ---------- */
/* paragraphs, with a code block kept whole and a heading kept with what follows it */
function ntParas(text) {
  var out = [],
    code = false,
    cur = [];
  var end = function () {
    if (cur.join('').trim()) out.push(cur.join('\n').trim());
    cur = [];
  };
  String(text || '')
    .split('\n')
    .forEach(function (l) {
      if (/^\s*```/.test(l)) code = !code;
      if (!code && !l.trim() && !(cur.length === 1 && /^#{1,6} /.test(cur[0]))) return end();
      if (l.trim() || code) cur.push(l);
    });
  end();
  if (out.length <= NTP.most) return out;
  return out.slice(0, NTP.most - 1).concat([out.slice(NTP.most - 1).join('\n\n')]);
}
/* the words split into the line that stays and the paragraphs that move */
function ntSplit(n) {
  var t = String(n.text || '').trim(),
    nl = t.indexOf('\n');
  if (nl < 0 || /^```/.test(t)) return { first: t, rest: [] };
  return { first: t.slice(0, nl).trim(), rest: ntParas(t.slice(nl + 1)) };
}
/* A recording goes with everything that keeps a moment in it, so the times still fit. */
function ntPieces(body) {
  var by = {},
    out = [];
  body.forEach(function (b) {
    if (b.t === 'el' || b.t === 'field') return;
    var k = (b.cue && cardAt(body, b.cue.tl) >= 0 && b.cue.tl) || b.id;
    if (!by[k]) out.push((by[k] = []));
    by[k].push(b);
  });
  return out;
}
/* typed words are a note's own words; anything with more to it stays the piece it was */
function ntWords(b) {
  var plain = Object.keys(b).every(function (k) {
    return ['id', 't', 'text', 'at', 'by', 'level'].indexOf(k) >= 0 || b[k] == null;
  });
  if (!plain || (b.t !== 'text' && b.t !== 'heading')) return '';
  return b.t === 'heading' ? (b.level === 1 ? '# ' : '## ') + b.text : b.text;
}
/* The new notes. An item keeps its fields, and an official one keeps everything it was confirmed with. */
function ntPlan(rec) {
  var note = !!cvRec(rec.id),
    words = note ? ntSplit(rec) : { first: '', rest: [] },
    body = Array.isArray(rec.body) && rec.status !== 'official' ? rec.body : [],
    base = { topic: rec.topic, type: 'note', by: rec.by || 'you', uid: rec.uid || S.me || '', createdAt: now() },
    at = {},
    parts = words.rest.map(function (t) {
      return Object.assign({ id: uid(), text: t }, base, rec.mkc ? { mkc: rec.mkc, mkl: rec.mkl || [] } : {});
    }),
    refs = parts.map(function (p, i) {
      return { id: 'bp' + i + cardNewId(body).slice(1, 8), t: 'el', e: p.id };
    });
  /* ink on a word goes with that word, and ink on the first line stays there */
  var inked = note ? nkSplit(body, words.first, parts) : {};
  ntPieces(body).forEach(function (list) {
    if (list.length === 1 && inked[list[0].id]) {
      if (inked[list[0].id] !== 'first') at[list[0].id] = inked[list[0].id];
      return;
    }
    var text = list.length === 1 ? ntWords(list[0]) : '',
      p = Object.assign({ id: uid(), text: text }, base, text ? {} : { body: list });
    if (text && list[0].by) p.by = list[0].by;
    list.forEach(function (b) {
      at[b.id] = p.id;
    });
    parts.push(p);
  });
  /* each piece keeps its address: its block now points at the note it became */
  var left = body.map(function (b) {
    return at[b.id] ? { id: b.id, t: 'el', e: at[b.id] } : b;
  });
  if (refs.length + left.length <= CARD.max) left = refs.concat(left);
  return { first: words.first, parts: parts, body: left, note: note };
}
/* rows from the top left, so they read in the order they were written */
function ntPlace(parts, cid) {
  var col = uiPhone() ? NTP.colPhone : NTP.col,
    y = 40,
    high = 0;
  parts.forEach(function (p, i) {
    var k = i % col;
    if (i && !k) {
      y += high + NTP.gap;
      high = 0;
    }
    Object.assign(p, { container: cid, x: 40 + k * (NTP.w + NTP.gap), y: y, w: NTP.w });
    high = Math.max(high, noteBoxH(p));
  });
}
/* room on the card for a small picture of its page, when nothing is under it */
function ntRoom(n) {
  if (shapeOf(n)) return null;
  var w = noteW(n),
    c = { cid: n.container || 'main', filter: {} },
    high = 26 + wrapPx(ntName(n), w - 20, 13).length * 17 + NTP.thumb + 34,
    was = noteBoxH(n);
  if (high <= was) return null;
  var hit = allBoxes(n.id, c).some(function (b) {
    return b.kind !== 'group' && b.x < n.x + w && b.x + b.w > n.x && b.y < n.y + high && b.y + b.h > n.y + was;
  });
  return hit ? null : high;
}
/* the page a new one goes under: the one on screen when it shows the note, else the first that does */
function ntUp(rec) {
  var pg = uiPage(),
    on = (brWhere()[rec.id] || { page: [] }).page;
  return (
    (pg && on.indexOf(pg.id) >= 0 && pg) ||
    on.map(pageById).filter(Boolean)[0] ||
    pagesShowing(rec.container || 'main')[0] ||
    null
  );
}
/* spread: its parts become notes on the page, instead of the note itself */
function ntOps(id, spread) {
  if (!plcLoaded()) throw plcNotLoaded();
  var rec = ntRec(id);
  if (!rec || (cvRec(id) && rec.type !== 'note')) throw new Error('That note is not here any more.');
  if (nwCan(rec) && !spread) return nwOps(rec);
  /* highlights still loose over its words become part of them first */
  var ink = cvRec(id) ? niMarks(rec) : { f: {}, ops: [] },
    pl = ntPlan(Object.assign({}, rec, ink.f)),
    old = nwOn(id) && ntPage(id),
    pid = old ? old.id : uid(),
    cid = old ? ntCanvas(old).id : uid(),
    up = ntUp(rec),
    name = ntName(rec, up && /^\./.test(up.name)),
    t = now();
  ntPlace(pl.parts, cid);
  var lay = old && recNow('layout', lkey(id, { cid: cid })),
    ops = (
      old
        ? [
            {
              del: opPath('layout', lay._home, lay.id),
              undo: { set: opPath('layout', lay._home, lay.id), data: bare(lay) },
            },
          ]
        : [
            opNew('containers', rec.topic, cid, {
              topic: rec.topic,
              name: name + ' canvas',
              kind: 'board',
              filter: {},
              createdAt: t,
            }),
            opNew('pages', rec.topic, pid, {
              topic: rec.topic,
              name: name,
              note: id,
              parent: up ? up.id : '',
              at: t,
              containers: [cid],
              createdAt: t,
            }),
          ]
    ).concat(
      pl.parts.map(function (p) {
        return elAdd(p.id, p);
      }),
    );
  if (pl.note)
    ops = ops.concat(
      ink.ops,
      niMoves(
        rec,
        pl.first,
        pl.parts,
        cid,
        ink.ops.map(function (o) {
          return o.del.split('/').pop();
        }),
      ),
    );
  var f = ink.f;
  if (pl.parts.length) f.body = pl.body;
  if (pl.note && pl.first !== String(rec.text || '').trim()) f.text = pl.first;
  var high = pl.note && ntRoom(Object.assign({}, rec, f));
  if (high) f.h = high;
  if (Object.keys(f).length)
    ops.push(opUpd(pl.note ? 'boardels' : 'items', recNow(pl.note ? 'boardels' : 'items', id), f));
  return { ops: ops, page: pid, parts: pl.parts.length };
}
/* Opens the note's page, and makes it the first time. `from` is where on the screen its parts come from. */
function ntOpen(id, from) {
  var p = ntPage(id);
  if (p) return Promise.resolve(ntShow(p.id, from));
  return ntMake(id, from, false);
}
function ntSpreadOut(id, from) {
  return ntMake(id, from, true);
}
function ntMake(id, from, spread) {
  var made;
  if (!canChange(T)) return Promise.resolve(false);
  /* ink on it that is still being saved is saved first */
  return inkSaved(Object.keys(INK_WAIT))
    .then(function () {
      return elRun(
        function () {
          made = ntOps(id, spread);
          return made.ops;
        },
        'Open as page',
        'Opened as a page.',
      );
    })
    .then(function () {
      bev('You opened a note as a page (note ' + id + ')');
      ntShow(made.page, from, now(), made.parts);
    })
    .catch(handleErr);
}
/* waits for the store to send the page back, and what is on it */
function ntShow(pid, from, t0, parts) {
  var p = pageById(pid),
    c = p && ntCanvas(p),
    here = c
      ? EL.filter(function (e) {
          return e.container === c.id;
        }).length
      : 0;
  if (t0 && (!c || here < parts) && now() - t0 < CVM.wait) {
    setTimeout(function () {
      ntShow(pid, from, t0, parts);
    }, 30);
    return;
  }
  if (!p) return;
  if (pmodeOf(pid) !== 'whiteboard') from = null;
  S.sel = '';
  S.multi = [];
  openPage(pid);
  if (from && !motionStill()) ntSpread(c, from, 0);
}
/* the parts glide from the card, or from the editor, to their places */
function ntSpread(c, from, n) {
  requestAnimationFrame(function () {
    var svg = c && document.querySelector('#view svg.board[data-cid="' + c.id + '"]');
    if (!svg) return n < 60 ? ntSpread(c, from, n + 1) : null;
    [].slice.call(svg.querySelectorAll('.note.drag,.item.drag'), 0, MOTION.most).forEach(function (g) {
      var r = g.getBoundingClientRect();
      glideSvg(g, from.left + (from.width - r.width) / 2 - r.left, from.top - r.top);
      if (g.animate) g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION.ms / 2, easing: 'ease-out' });
    });
  });
}
function ntCard(id, c) {
  var g = document.querySelector(
    '#view svg.board' + (c ? '[data-cid="' + c.cid + '"]' : '') + ' .drag[data-id="' + CSS.escape(id) + '"]',
  );
  return g && g.getBoundingClientRect();
}
function ntCan(id) {
  var r = ntRec(id);
  if (!r || (cvRec(id) && r.type !== 'note') || nnNew(id)) return false;
  return !!ntPage(id) || (canChange(T) && !(UI.scratch && UI.scratch.is(T.id)));
}
function ntLabel(id) {
  return ntPage(id) ? 'Open page' : 'Open as page';
}

/* ---------- its name ---------- */
/* Pages read their name from their note at every draw, so there is one name and nothing to keep in step. */
function ntNames() {
  var any = false,
    list = (S.pgs || []).map(function (p) {
      var rec = p.note && (recNow('boardels', p.note) || recNow('items', p.note));
      if (!rec) return p;
      var name = ntName(rec, /^\./.test(p.name));
      if (name === p.name) return p;
      any = true;
      return Object.assign({}, p, { name: name });
    });
  if (any) S.pgs = list;
}
/* the changes that give a page a new name: its note's first line changes with it */
function ntNameOps(p, name) {
  var note = recNow('boardels', p.note),
    it = !note && recNow('items', p.note),
    plain = name.replace(/^\./, '');
  if (note) {
    var t = String(note.text || ''),
      nl = t.indexOf('\n');
    return [opUpd('boardels', note, { text: plain + (nl < 0 ? '' : t.slice(nl)) }), opUpd('pages', p, { name: name })];
  }
  return [opUpd('items', it, { name: plain }), opUpd('pages', p, { name: name })];
}
function ntNamed(p) {
  return !!p && !!p.note && !!(recNow('boardels', p.note) || recNow('items', p.note));
}
