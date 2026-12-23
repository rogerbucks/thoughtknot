/* A note opens as a page in one piece (spec/54, spec/56). Its page shows the same note, larger, with its words, drawings
   and pictures where they are. So the note is on two canvases, and there is still one record. Spreading its parts out as
   notes of their own is a choice (89zzyc). */
var NWH = { zoom: 2, back: null };

/* a plain note opens in one piece; a note with a kind shows its fields on its card, so its parts are spread out */
function nwCan(rec) {
  return !!cvRec(rec.id) && rec.type === 'note';
}
/* is the note itself on its page? */
function nwOn(id) {
  var p = ntPage(id),
    c = p && cvRec(id) && ntCanvas(p);
  return !!c && !!layOf(id, { cid: c.id });
}
/* is its page the one on screen? */
function nwHere(id) {
  var p = nwOn(id) && ntPage(id),
    pg = uiPage();
  return !!p && !!pg && pg.id === p.id;
}
/* the loose ink that lies on a note goes in it, so its page shows it too */
function nwInk(rec) {
  var c = { cid: rec.container || 'main', filter: {} },
    f = boxOf(rec.id, c),
    list = f
      ? inksIn(c).filter(function (e) {
          return !e.inNote && !e.hl && nkInkOn(e, f);
        })
      : [],
    body = list.length && nkJoined(rec, Array.isArray(rec.body) ? rec.body : [], list, c);
  return body ? { body: body, list: list, c: c } : null;
}
function nwOps(rec) {
  var marks = niMarks(rec),
    now_ = Object.assign({}, rec, marks.f),
    ink = nwInk(now_),
    pid = uid(),
    cid = uid(),
    up = ntUp(rec),
    name = ntName(now_, up && /^\./.test(up.name)),
    c = { cid: cid, filter: {} },
    t = now(),
    ops = [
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
        note: rec.id,
        parent: up ? up.id : '',
        at: t,
        containers: [cid],
        createdAt: t,
      }),
      opNew('layout', rec.topic, lkey(rec.id, c), {
        topic: rec.topic,
        item: rec.id,
        container: cid,
        x: 40,
        y: 40,
        by: 'you',
      }),
    ].concat(marks.ops);
  if (ink) ops = ops.concat(nkBodyOps(recNow('boardels', rec.id), ink.body, ink.c, marks.f), ink.list.map(elDel));
  else if (Object.keys(marks.f).length) ops.push(opUpd('boardels', recNow('boardels', rec.id), marks.f));
  return { ops: ops, page: pid, parts: 0 };
}
/* the page shows the note larger, in the middle; the zoom from before comes back with the page from before */
function nwZoom(pid, c, id) {
  var pg = uiPage(),
    v = pg && pg.id === pid && cvFirst(),
    b = v && boxOf(id, { cid: c.id, filter: {} });
  if (!b || NWH.back) return;
  var z = Math.min(NWH.zoom, (v.wrap.clientWidth - 48) / b.w, (v.wrap.clientHeight - 220) / b.h);
  NWH.back = { z: S.bzoom, fit: S.fit, pid: pid };
  S.fit = false;
  S.bzoom = cvLimit(Math.max(1, z));
  draw();
  v = cvFirst();
  if (!v) return;
  var k = svgScale(v.svg),
    up = Math.max(24, (v.wrap.clientHeight * k - b.h) / 2 - 40 * k);
  cvScrollTo(v, { x: b.x + b.w / 2 - (v.wrap.clientWidth * k) / 2, y: b.y - up });
}

(function () {
  var draw_ = draw,
    left = function () {
      var k = NWH.back,
        pg = k && uiPage();
      if (!k || (pg && pg.id === k.pid)) return false;
      S.bzoom = k.z;
      S.fit = k.fit;
      NWH.back = null;
      return true;
    };
  draw = function () {
    left();
    var r = draw_.apply(this, arguments);
    /* drawing can lead to another page, when this one is gone */
    return left() ? draw_.apply(this, arguments) : r;
  };
  var show = ntShow;
  ntShow = function (pid) {
    var r = show.apply(this, arguments),
      p = pageById(pid),
      c = p && ntCanvas(p);
    if (c && nwOn(p.note) && ntOn(p).length < 1)
      requestAnimationFrame(function () {
        nwZoom(pid, c, p.note);
      });
    return r;
  };
  var acts = uiActs;
  uiActs = function (id, c) {
    var A = acts.apply(this, arguments),
      rec = ntCan(id) && cvRec(id);
    if (!rec || !nwCan(rec) || (ntPage(id) && !nwOn(id)) || !nwParts(rec)) return A;
    A.extra = (A.extra || []).concat([
      uiAct('page', 'Spread out on its page', function () {
        var from = ntCard(id, c);
        uiMenuClose();
        uiStripClose();
        ntSpreadOut(id, from);
      }),
    ]);
    return A;
  };
})();
/* what a note without words is called */
function nwBare(rec) {
  var m = !!cvRec(rec.id) && nkRoom(rec);
  return m && m.bare ? (m.list.length ? 'Drawing' : 'Picture') : noWords(rec);
}
/* has it more than one part to spread out? */
function nwParts(rec) {
  return (
    !(nkRoom(rec) || {}).bare && (ntSplit(rec).rest.length > 0 || (Array.isArray(rec.body) && rec.body.length > 0))
  );
}
