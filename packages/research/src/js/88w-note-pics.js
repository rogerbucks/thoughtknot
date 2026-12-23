/* Pictures in their place on a note (spec/56). A picture put on a note, or right beside it, becomes part of that note.
   It is an image block of the body (89zzp) with a place `on`, as a drawing has (88t). The place counts from the corner
   where the words begin. Below the words it counts from their end. */
var NKP = { gap: 8 };

/* how high a picture is for its width */
function nkTall(b) {
  return b.t === 'image' ? 1 / imgAspect(b) : b.h;
}
function nkPics(m) {
  return m.pics || [];
}
/* the note a picture belongs to, or null. m: the picture's record. */
function nkPicHost(m, c) {
  var f = boxOf(m.id, c),
    best = null,
    far = NKG.near;
  if (!f || nkPicHeld(m, c)) return null;
  allBoxes(null, c).forEach(function (b) {
    if (!b || !b.o || b.o.id === m.id || b.kind === 'group' || bHidden(c, b.o.id)) return;
    var d = nkGap(f, b);
    if (d > far || (best && d === far)) return;
    far = d;
    best = b;
  });
  return best && best.kind === 'note' && !shapeOf(best.o) && (nkSays(best.o) || nkRoom(best.o)) ? best.o : null;
}
/* a picture that something else points to stays a picture of its own, so nothing that points to it is lost */
function nkPicHeld(m, c) {
  return !(m.asset || m.svg) || nkHeld(m, c);
}
function nkHeld(m, c) {
  var id = m.id,
    f = boxOf(id, c);
  return (
    !!m.analysis ||
    !!m.copyOf ||
    !!cpOf(id) ||
    cpFrom(id).length > 0 ||
    CM.some(function (x) {
      return x.target === id;
    }) ||
    EL.some(function (e) {
      if (e.type === 'link') return e.from === id || e.to === id;
      if (e.type === 'group') return (e.members || []).indexOf(id) >= 0;
      return e.type === 'ink' && inC(e, c) && nkInkOn(e, f);
    })
  );
}
/* is loose ink mostly on this frame? A flat line has no height, so its middle decides. */
function nkInkOn(e, f) {
  var g = inkGeo(e);
  return g.ps.length > 0 && inkNear(f, { x: g.b.x + g.b.w / 2, y: g.b.y + g.b.h / 2 }, 0);
}
/* where a picture goes among the words: a picture over the words goes below them */
function nkPicOn(m, f) {
  var over = m.words.some(function (k) {
      return nkGap(k, f) < 0;
    }),
    low = m.end + NKP.gap,
    on = { x: Math.round(f.x), y: Math.round(f.y), w: Math.round(f.w) };
  if (over) on.y = low;
  if (!m.bare && (over || f.y >= m.end - 3)) {
    on.b = 1;
    on.y = Math.round(on.y - m.end);
  }
  return on;
}
/* below everything the note shows; for a picture added in the editor */
function nkPicEnd(n, body) {
  var m = nkRoom(Object.assign({}, n, { body: body })) || nkPlain(n),
    low = m.list.concat(nkPics(m)).reduce(function (y, f) {
      return Math.max(y, f.y + f.h);
    }, m.end);
  return { x: m.bare ? 0 : 10, y: Math.round(low + NKP.gap - (m.bare ? 0 : m.end)), w: noteWordsW(n) - 20, b: 1 };
}
/* the steps that make a picture part of a note */
function nkPicOps(m, n, c) {
  var b = boxOf(n.id, c),
    r = nkRoom(n) || Object.assign({ l: 0, t: 0 }, nkPlain(n)),
    body = Array.isArray(n.body) ? n.body : [],
    x = nkPicBlock(m, body, r, boxOf(m.id, c), { x: b.x + r.l, y: b.y + r.t });
  return nkBodyOps(n, body.concat([x]), c, {}).concat([elDel(m)]);
}
/* a picture at f on the canvas as a block of this body. r: the note's room. at: where its words begin. */
function nkPicBlock(m, body, r, f, at) {
  var x = { id: cardNewId(body), t: 'image', at: now(), alt: m.alt || '', name: m.name || '', nw: m.nw, nh: m.nh };
  ['asset', 'src', 'svg', 'crop'].forEach(function (k) {
    if (m[k]) x[k] = m[k];
  });
  x.on = nkPicOn(r, { x: f.x - at.x, y: f.y - at.y, w: f.w, h: f.h });
  return x;
}
/* a picture of a note as a picture by itself, with its corner at x, y */
function nkPicAlone(f, c, x, y) {
  var o = { topic: T.id, type: 'image', container: c.cid, uid: S.me || '', by: 'you', createdAt: now() };
  ['name', 'alt', 'asset', 'src', 'svg', 'crop', 'nw', 'nh'].forEach(function (k) {
    if (f.b[k]) o[k] = f.b[k];
  });
  o.x = Math.round(x);
  o.y = Math.round(y);
  o.w = Math.round(f.w);
  o.h = Math.round(f.h);
  return elAdd(uid(), o);
}
/* called when a person has put a picture somewhere */
function nkPicJoin(id, c) {
  var m = uiNew() && imgById(id),
    n = m && nkPicHost(m, c);
  if (!n) return Promise.resolve(false);
  var job = PZ.chain.then(function () {
    return elRun(function () {
      var pic = recNow('boardels', id),
        note_ = recNow('boardels', n.id);
      return pic && note_ ? nkPicOps(pic, note_, c) : [];
    }, 'Picture on a note');
  });
  PZ.chain = job.catch(function () {});
  return job.then(function (log) {
    if (!log.length) return false;
    S.sel = n.id;
    bev('You put a picture on a note (note ' + n.id + ')');
    toastUndo('The picture is part of the note.', function () {
      return undoOps(log);
    });
    render();
    return true;
  });
}
/* the steps that make the pictures of a note stand by themselves again, where they are now */
function nkPicOutOps(n, c) {
  var m = nkRoom(n),
    b = boxOf(n.id, c),
    gone = nkPics(m),
    left = n.body.filter(function (x) {
      return !gone.some(function (f) {
        return f.b === x;
      });
    }),
    bare = m.bare && !left.length;
  return gone
    .map(function (f, i) {
      /* clear of the note, so it is not taken back at once */
      return nkPicAlone(f, c, b.x + (bare ? 0 : b.w + 2 * NKG.near) + i * 24, b.y + m.t + f.y);
    })
    .concat(bare ? [elDel(n)] : nkBodyOps(n, left, c, {}));
}

(function () {
  var save = imgSave;
  imgSave = function (o, c) {
    return save.apply(this, arguments).then(function (r) {
      return nkPicJoin(S.sel, c || MAIN).then(function () {
        return r;
      });
    });
  };
  /* the picture is under the ink and over the paper */
  var ink = nkG;
  nkG = function (b, m) {
    var g = ink.apply(this, arguments),
      at = g.firstChild;
    nkPics(m).forEach(function (f) {
      var x = f.b,
        pic = imgPic(x, f.w, f.h);
      pic.setAttribute('x', b.x + m.l + f.x);
      pic.setAttribute('y', b.y + m.t + f.y);
      pic.setAttribute('role', 'img');
      pic.setAttribute('aria-label', imgLabel(x) + (x.alt ? ': ' + x.alt : ''));
      g.insertBefore(pic, at);
    });
    return g;
  };
  var acts = uiActs;
  uiActs = function (id, c) {
    var A = acts.apply(this, arguments),
      n = uiIsEl(id) && recNow('boardels', id),
      m = n && nkRoom(n);
    if (!m || !nkPics(m).length) return A;
    var one = nkPics(m).length === 1;
    A.extra = [
      uiAct('image', one ? 'Take the picture out' : 'Take the pictures out', function () {
        uiMenuClose();
        uiStripClose();
        elRun(
          function () {
            return nkPicOutOps(recNow('boardels', id), c);
          },
          'Picture out of a note',
          one ? 'The picture is by itself again.' : 'The pictures are by themselves again.',
        ).catch(handleErr);
      }),
    ].concat(A.extra || []);
    return A;
  };
})();
