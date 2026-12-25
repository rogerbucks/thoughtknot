/* ---------- what a vault holds back stays out of what Claude reads (spec/19) ---------- */

/* An item from Obsidian that the owner has not cleared is held back from every route out. Claude is one of those routes.
   So a tool that reads runs with held records out of view, and every tool's answer has held names masked. The canvas that
   the review and the canvas watch are given is built the same way. */
var HELD_READS = /^(get|query|search|read|find)_/;

/* Runs fn with held records out of view. It covers what fn does before it returns, so fn must read before it waits. */
function heldOut(fn, self, args) {
  var ids = {},
    urls = {},
    was = { s: {}, I: I, R: R, EL: EL, CM: CM, SR: SR, P: P };
  (S.items || []).forEach(function (i) {
    if (!shareBlocked(i)) return;
    ids[i.id] = 1;
    if (i.url) urls[i.url] = 1;
  });
  (S.items || []).forEach(function (i) {
    if (!ids[i.id]) delete urls[i.url];
  });
  var free = {
    items: function (o) {
      return !ids[o.id];
    },
    rels: function (o) {
      return !ids[o.from] && !ids[o.to];
    },
    els: function (o) {
      /* what is attached to a mission is private too (spec/65) */
      return !o.mq && !vpHeldRec('boardels', o, ids);
    },
    cms: function (o) {
      return !vpHeldRec('comments', o, ids);
    },
    srcs: function (o) {
      return !urls[o.url];
    },
    plans: function (o) {
      return !(o.at && ids[o.at.id]);
    },
  };
  Object.keys(free).forEach(function (k) {
    was.s[k] = S[k];
    if (S[k]) S[k] = S[k].filter(free[k]);
  });
  I = I.filter(free.items);
  R = R.filter(free.rels);
  EL = EL.filter(free.els);
  CM = CM.filter(free.cms);
  SR = SR.filter(free.srcs);
  P = P.filter(free.plans);
  try {
    return fn.apply(self, args);
  } finally {
    Object.keys(free).forEach(function (k) {
      S[k] = was.s[k];
    });
    I = was.I;
    R = was.R;
    EL = was.EL;
    CM = was.CM;
    SR = was.SR;
    P = was.P;
  }
}
/* The names to mask: those of held items in this workspace. */
function heldNames() {
  return talkHeldNames(I.filter(shareBlocked));
}
/* The canvas watch tells Claude what the person just did, in words. A step that names something held is left out of it.
   A held item that is deleted is gone from the records, so its names are kept here until the page closes. */
var HELD_GONE = [];
gw.guard(function (w) {
  var o = w.kind === 'del' && w.c === 'items' ? recNow('items', w.id) : null;
  if (o && shareBlocked(o)) HELD_GONE = HELD_GONE.concat(talkHeldNames([o]));
});
function heldSteps(steps) {
  var names = heldNames().concat(HELD_GONE),
    ids = vpHeldIds();
  EL.forEach(function (e) {
    if (e.mq || vpHeldRec('boardels', e, ids)) names.push(e.id);
  });
  names = names.concat(Object.keys(ids));
  return steps.filter(function (s) {
    return !names.some(function (n) {
      /* a long name is cut short in some steps */
      return s.text.indexOf(n.slice(0, 40)) >= 0;
    });
  });
}
/* A tool answers in JSON or in words. In JSON only the values are masked, so it stays readable. */
function heldMask(v, names) {
  if (!names.length) return v;
  if (Array.isArray(v))
    return v.map(function (x) {
      return heldMask(x, names);
    });
  if (v && typeof v === 'object') {
    var o = {};
    Object.keys(v).forEach(function (k) {
      o[k] = heldMask(v[k], names);
    });
    return o;
  }
  return typeof v === 'string' ? talkMask(v, names) : v;
}
function heldMaskText(t, names) {
  if (typeof t !== 'string' || !names.length) return t;
  try {
    var o = JSON.parse(t);
    if (o && typeof o === 'object') return JSON.stringify(heldMask(o, names));
  } catch (e) {}
  return talkMask(t, names);
}
(function () {
  var list = toolList;
  toolList = function () {
    return list.apply(this, arguments).map(function (t) {
      var run = t.execute;
      if (typeof run !== 'function') return t;
      return Object.assign({}, t, {
        execute: function () {
          var names = heldNames(),
            r = HELD_READS.test(t.name) ? heldOut(run, this, arguments) : run.apply(this, arguments);
          return r && typeof r.then === 'function'
            ? r.then(function (x) {
                return heldMaskText(x, names);
              })
            : heldMaskText(r, names);
        },
      });
    });
  };
  var board = boardJson,
    review = reviewJson,
    ai = sqAi;
  boardJson = function () {
    return heldMaskText(heldOut(board, this, arguments), heldNames());
  };
  reviewJson = function () {
    return heldMaskText(heldOut(review, this, arguments), heldNames());
  };
  /* Ask Claude in Search: the records in scope without the held ones. Exact search still finds them, here on the page. */
  sqAi = function (recs, q) {
    var tids = {},
      free = {},
      names = heldNames();
    recs.forEach(function (r) {
      tids[r.topic] = 1;
    });
    heldOut(sqRecords, null, [tids]).forEach(function (r) {
      free[r.kind + r.id] = 1;
    });
    var left = recs
      .filter(function (r) {
        return free[r.kind + r.id];
      })
      .map(function (r) {
        return names.length
          ? Object.assign({}, r, { label: talkMask(r.label, names), text: talkMask(r.text, names) })
          : r;
      });
    return ai.call(this, left, q);
  };
})();
