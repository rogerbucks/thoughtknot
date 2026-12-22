/* Timelines that need no sound (spec/47). Playing one without sound steps through its words and pieces by a clock. A
   timeline can be started with no talking, and any note can be replayed whole, in the order its pieces were added. */
var RP = {
  id: '*',
  wait: 3,
  step: 1,
  pen: 0.3,
  all: null,
  el: h('div', { id: 'tkPzReplay', hidden: true }),
  line: null,
};

/* ---------- playing by a clock ---------- */
/* the moments at which something appears, in order */
function rpTimes(b) {
  if (b.id === RP.id) return b.times;
  return b.p
    .map(function (x) {
      return x.t;
    })
    .concat(tlCues(pzBody(PZ.id), b.id))
    .sort(function (x, y) {
      return x - y;
    });
}
/* Long waits are cut short: after three seconds with nothing new, it goes on to the next moment. */
function rpPlay(b) {
  clearInterval(TL.tick);
  var times = rpTimes(b),
    /* what comes last stays long enough to be read */
    end = Math.max(tlEnd(b), (times[times.length - 1] || 0) + RP.wait),
    was = performance.now(),
    since = 0;
  TL.playing = true;
  tlShow();
  TL.tick = setInterval(function () {
    var n = performance.now(),
      d = (n - was) / 1000,
      from = TL.t;
    was = n;
    since += d;
    TL.t += d;
    var next = times.find(function (t) {
      return t > from + 0.05;
    });
    if (next == null) next = end;
    if (TL.t >= next || since >= RP.wait) {
      TL.t = next;
      since = 0;
    }
    if (TL.t >= end) return tlClear();
    tlShow();
  }, 100);
}

/* ---------- a timeline with no talking ---------- */
/* It is saved at once, so a closed page leaves each piece tied to something. Stopped with nothing added, it goes. */
function rpBegin(id, bid) {
  RP.job = pzEdit(id, function (body) {
    return body.concat([{ id: bid, t: 'voice', line: true, at: VO.at, secs: 0, p: [] }]);
  });
  RP.job.catch(handleErr);
}
function rpEnd(id, bid, secs) {
  var used = false;
  return RP.job
    .catch(function () {})
    .then(function () {
      return pzEdit(id, function (body) {
        var i = cardAt(body, bid);
        used = tlCues(body, bid).length > 0;
        if (i < 0) return null;
        if (used) body[i] = Object.assign({}, body[i], { secs: secs });
        else body.splice(i, 1);
        return body;
      });
    })
    .then(function (kept) {
      if (!used) npSay('Nothing was added, so there is no timeline.');
      else if (kept)
        toastUndo('Timeline kept. Press Play on it to watch it.', function () {
          return pzEdit(id, pzWithout(bid));
        });
    })
    .catch(handleErr)
    .then(function () {
      VO.bid = '';
      VO.ending = false;
      VO.quiet = false;
      voShow();
      pzDraw();
    });
}
function rpShow() {
  var b = document.getElementById('tkPzLine'),
    on = voOn(PZ.id) && VO.quiet;
  if (!b) return;
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.lastChild.textContent = on ? 'Stop ' + pzClock(voSecs()) : 'Timeline';
}

/* ---------- the whole note ---------- */
/* Everything in the note by when it was added, with the waits between cut to three seconds. at: piece to moment.
   ph: a recording's phrases, or a sketch's strokes, to theirs. Strokes follow one another sooner. */
function rpAll(id) {
  var body = pzBody(id),
    list = [];
  body.forEach(function (b) {
    var tl = b.cue && body[cardAt(body, b.cue.tl)];
    if (b.t === 'voice' && b.line) return;
    list.push({ b: b.id, at: tl ? tl.at + b.cue.t * 1000 : b.at || 0 });
    if (b.t === 'voice')
      b.p.forEach(function (x, i) {
        list.push({ b: b.id, i: i, at: (b.at || 0) + x.t * 1000 });
      });
    if (b.t === 'sketch')
      b.s.forEach(function (x) {
        list.push({ b: b.id, i: x.i, pen: 1, at: Math.max(x.at || 0, b.at || 0) });
      });
  });
  list.sort(function (x, y) {
    return x.at - y.at;
  });
  var t = 0,
    all = { id: RP.id, t: 'voice', line: true, p: [], times: [], at: {}, ph: {} };
  list.forEach(function (x, i) {
    /* a recording and its first words come together */
    var gap = i ? (x.at - list[i - 1].at) / 1000 : 0;
    if (i && gap > 0) t += x.pen ? Math.max(RP.pen, Math.min(RP.step, gap)) : Math.max(RP.step, Math.min(RP.wait, gap));
    all.times.push(t);
    if (x.i == null) all.at[x.b] = t;
    else (all.ph[x.b] = all.ph[x.b] || {})[x.i] = t;
  });
  all.secs = t + RP.wait;
  return all;
}
function rpMark() {
  var a = RP.all,
    late = function (t) {
      return t != null && t > TL.t + 0.05;
    },
    last = a.times
      .filter(function (t) {
        return !late(t);
      })
      .pop();
  Object.keys(PZ.rows).forEach(function (k) {
    var r = PZ.rows[k];
    r.el.classList.toggle('tk-tllater', late(a.at[k]));
    r.el.classList.toggle('tk-tlnow', a.at[k] === last);
    if (r.v.later)
      r.v.later(function (x) {
        return late((a.ph[k] || {})[x.i]);
      });
    if (!r.v.line) return;
    [].forEach.call(r.v.list.children, function (li, i) {
      var t = (a.ph[k] || {})[i];
      li.classList.toggle('tk-tllater', late(t));
      li.classList.toggle('tk-tlnow', t === last);
    });
  });
  RP.el.hidden = false;
  RP.line.set(a, TL.t, true);
}
function rpReplay(id) {
  tlClear();
  RP.all = rpAll(id);
  RP.line = tlLine(id, RP.all);
  RP.el.replaceChildren(RP.line.el);
  return tlGo(RP.id, 0, true);
}
(function () {
  var name = pzName;
  pzName = function (id, b) {
    return b.id === RP.id ? 'the whole note' : name.apply(this, arguments);
  };
  var top_ = pzTop;
  pzTop = function (id) {
    var el = top_.apply(this, arguments);
    el.replay = ibtn({
      icon: 'timeline',
      label: 'Replay this note',
      id: 'tkPzPlay',
      onclick: function () {
        if (TL.bid === RP.id) return tlClear();
        return rpReplay(id);
      },
    });
    el.prepend(el.replay);
    return el;
  };
  var open = pzOpen;
  pzOpen = function () {
    var r = open.apply(this, arguments);
    PZ.top.after(RP.el);
    return r;
  };
  var drawn = pzDraw;
  pzDraw = function () {
    var r = drawn.apply(this, arguments);
    /* one piece alone has nothing to replay */
    if (PZ.top && PZ.top.replay) PZ.top.replay.hidden = !PZ.el || rpAll(PZ.id).times.length < 2;
    return r;
  };
  var adds = pzAdds;
  pzAdds = function (id) {
    var list = adds.apply(this, arguments);
    list.splice(list.length - 1, 0, {
      id: 'tkPzLine',
      icon: 'timeline',
      label: 'Timeline',
      run: function () {
        if (voOn(id) && VO.quiet) voStop();
        else voStart(id, true);
      },
    });
    return list;
  };
})();
