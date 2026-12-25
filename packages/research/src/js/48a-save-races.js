/* ---------- saves that race (spec/12, integrity rule 3) ----------
 The store has no conditional write: the last writer wins. So the version check reads the stored copy just before it
 writes, and two windows can still both read the same copy and both write. Two things close that gap.
 1. One save at a time per record. A page's next save of a record starts when the one before it has ended.
 2. A look back. After each save the page remembers what it wrote. When the store then shows a copy that is not newer
    and lacks it, another window wrote over it in the same moment. A field only this page changed is saved again. One
    that both changed keeps the other copy, and the person is told which. */
/* records whose id is made from what they place, so two windows can make the same one */
var FIXED_ID = { layout: 1, layouts: 1, placements: 1 };
var TURN = { on: null, tail: {}, most: 10000 };
/* check() starts at once, so a refusal comes before anything waits. It reads the store only after TURN.on.after. */
function saveTurn(c, id, check, write) {
  var key = c + '/' + id,
    after = TURN.tail[key] || null,
    job;
  TURN.on = { after: after && Promise.race([after, turnLimit()]) };
  try {
    job = check();
  } finally {
    TURN.on = null;
  }
  job = job.then(write).then(function (r) {
    raceWatch(RACE.prep[key]);
    delete RACE.prep[key];
    return r;
  });
  var end = job.then(
    function () {},
    function () {
      delete RACE.prep[key];
    },
  );
  TURN.tail[key] = end;
  end.then(function () {
    if (TURN.tail[key] === end) delete TURN.tail[key];
  });
  return job;
}
/* A many-record change waits for the saves of its records, and holds the next ones. Resolves to what lets them go. */
function turnMany(keys) {
  var free,
    before = keys
      .map(function (k) {
        return TURN.tail[k];
      })
      .filter(Boolean),
    end = new Promise(function (ok) {
      free = ok;
    });
  keys.forEach(function (k) {
    TURN.tail[k] = end;
  });
  end.then(function () {
    keys.forEach(function (k) {
      if (TURN.tail[k] === end) delete TURN.tail[k];
    });
  });
  return (before.length ? Promise.race([Promise.all(before), turnLimit()]) : Promise.resolve()).then(function () {
    return free;
  });
}
/* a save that gets no answer does not hold the next one for ever */
function turnLimit() {
  return new Promise(function (ok) {
    setTimeout(ok, TURN.most);
  });
}

/* what each recent save wrote, by record; it is looked at for `keep` ms */
var RACE = { on: {}, prep: {}, tries: {}, keep: 60000, most: 3 };
/* A place two windows can both make for the first time is started from nothing. The app's own places are not watched. */
function raceNone(c, data) {
  return FIXED_ID[c] && data.by !== 'auto' ? {} : null;
}
function raceEq(a, b) {
  return same(bkSort(a), bkSort(b));
}
/* The stored value still holds what was saved. The store merges a changed object into the old one, key by key. */
function raceHolds(cur, mine) {
  if (!mine || typeof mine !== 'object' || Array.isArray(mine)) return raceEq(cur, mine);
  return (
    !!cur &&
    typeof cur === 'object' &&
    Object.keys(mine).every(function (k) {
      return raceHolds(cur[k], mine[k]);
    })
  );
}
/* the fields in which two copies differ */
function raceDiff(a, b) {
  return Object.keys(Object.assign({}, a, b)).filter(function (k) {
    return !META[k] && !raceEq((a || {})[k], (b || {})[k]);
  });
}
function raceTrust(k, v) {
  return (k === 'status' || k === 'fstatus') && v === 'official';
}
/* what a save is about to write, over which stored copy, and for whom. A guest's change goes to the owner's app, which
   checks it there. */
function raceNote(c, id, base, data, partial) {
  if (!base || homeOf(c, id) === 'g') return null;
  return {
    c: c,
    id: id,
    base: base,
    data: data,
    partial: partial,
    src: writeSrc(),
    act: typeof curAct === 'function' ? curAct().act : '',
  };
}
/* the save went through: remember its fields. Those of the save before it stay, unless they were changed again. */
function raceWatch(p, later) {
  if (!p) return;
  var c = p.c,
    id = p.id,
    key = c + '/' + id,
    was = RACE.on[key],
    keys = Object.keys(Object.assign({}, p.data, p.partial ? null : p.base)),
    w = { c: c, id: id, rev: p.data.rev || 0, base: p.base, want: {}, was: {}, at: now(), src: p.src, act: p.act };
  keys.forEach(function (k) {
    if (META[k] || raceEq(p.data[k], p.base[k])) return;
    w.want[k] = p.data[k];
    w.was[k] = p.base[k];
  });
  if (was && (p.base.rev || 0) <= was.rev)
    raceLost(was, p.base).forEach(function (k) {
      if (k in w.want) return;
      w.want[k] = was.want[k];
      w.was[k] = was.was[k];
    });
  RACE.on[key] = w;
  if (!later) raceLook(KEYOF[c]);
}
/* this page deleted the record or took its change back: what it saved before is no longer what it wants */
function raceDrop(c, id) {
  delete RACE.on[c + '/' + id];
}
/* Nothing to put back. A newer copy was made by someone who had read this one. One older than what this save started
   from is no race: the record was put back from outside. */
function raceOver(w, cur) {
  return (cur.rev || 0) > w.rev || (cur.rev || 0) < (w.base.rev || 0);
}
function raceLost(w, cur) {
  return Object.keys(w.want).filter(function (k) {
    return !raceHolds(cur[k], w.want[k]);
  });
}
/* Fields that someone else changed while this page's Confirm was being saved. A Confirm covers only what was seen. */
function raceUnder(w, cur) {
  var ok = Object.keys(w.want).some(function (k) {
    return raceTrust(k, w.want[k]) && raceTrust(k, cur[k]);
  });
  return ok
    ? raceDiff(w.base, cur).filter(function (k) {
        return !(k in w.want);
      })
    : [];
}
/* Runs on every update from the store, so it does no work unless this page saved something a moment ago. */
function raceLook(k) {
  Object.keys(RACE.on).forEach(function (key) {
    var w = RACE.on[key];
    if (now() - w.at > RACE.keep) {
      delete RACE.on[key];
      return;
    }
    if (KEYOF[w.c] !== k || w.busy) return;
    var cur = idxOf(S[k] || []).get(w.id);
    if (!cur) return raceDrop(w.c, w.id);
    /* a later save from this page, shown before its answer came: raceWatch carries this one over to it */
    var o = OWNW[key];
    if ((cur.rev || 0) > w.rev && o && o.rev === cur.rev && o.at === cur.updatedAt) return;
    if (raceOver(w, cur)) return raceDrop(w.c, w.id);
    /* the store has not shown this save yet */
    if ((cur.rev || 0) === (w.base.rev || 0) && cur.updatedAt === w.base.updatedAt) return;
    if (!raceLost(w, cur).length && !raceUnder(w, cur).length) return;
    w.busy = true;
    raceFix(key, w);
  });
}
/* An update can be late, so the stored copy decides. */
function raceFix(key, w) {
  return Promise.resolve(TURN.tail[key])
    .then(function () {
      return S.db.doc(key).get();
    })
    .then(function (sn) {
      w.busy = false;
      if (RACE.on[key] !== w) return;
      var cur = sn && sn.exists ? sn.data() || {} : null;
      if (!cur || raceOver(w, cur)) return raceDrop(w.c, w.id);
      var lost = raceLost(w, cur),
        under = raceUnder(w, cur);
      if (!lost.length && !under.length) return;
      delete RACE.on[key];
      var t = RACE.tries[key];
      if (!t || now() - t.at > RACE.keep) t = RACE.tries[key] = { n: 0, at: now() };
      if (++t.n > RACE.most) throw new Error('saved over again and again');
      return under.length ? raceUnconfirm(w, cur) : raceAgain(w, cur, lost);
    })
    .catch(function (e) {
      w.busy = false;
      writeFailed('A change that another window saved over', e);
    });
}
function raceSave(w, f, cur) {
  var gone = Object.keys(f).some(function (k) {
    return f[k] === undefined;
  });
  return asSrc(w.src, function () {
    return withAct(w.act || 'Save again', null, function () {
      return gone ? put(w.c, w.id, Object.assign({}, bare(cur), f)) : patch(w.c, w.id, f);
    });
  });
}
/* Save again what only this page changed. A lost Confirm is asked for again, since the record is not what was seen. */
function raceAgain(w, cur, lost) {
  var sure = lost.some(function (k) {
      return raceTrust(k, w.want[k]);
    }),
    f = {},
    clash = [];
  lost.forEach(function (k) {
    if (sure && /^(f?status|verified\w*)$/.test(k)) return;
    if (raceEq(cur[k], w.was[k])) f[k] = w.want[k];
    else clash.push(k);
  });
  return Promise.resolve(Object.keys(f).length ? raceSave(w, f, cur) : null).then(function () {
    if (sure) toast('Someone else changed it while you confirmed it. Check it, then confirm again.');
    else if (clash.length)
      toast(
        'Someone else changed ' +
          clash.join(', ') +
          ' at the same moment, and their copy was kept. Make your change again if you still want it.',
      );
    else toast('Someone else saved this at the same moment. Both changes are kept.');
  });
}
function raceUnconfirm(w) {
  var f = {};
  Object.keys(w.want).forEach(function (k) {
    if (raceTrust(k, w.want[k])) f[k] = 'not checked';
  });
  return raceSave(w, f).then(function () {
    toast('Someone else changed it while you confirmed it. Check it, then confirm again.');
  });
}
/* First places are made by every open window at once. One that is stored already, perhaps moved by hand, stays. So does
   one the person moves here while the store is being read. An item that is gone gets no place. An Undo or a delete takes
   away an item and its place together, and the canvas can hear that the place is gone first. */
function placesFree(list) {
  var t0 = now(),
    topics = {},
    paths = list.map(function (x) {
      var p = (topicHome(x[1].topic) === 's' ? sPath('layout') : pPath('layout')) + '/' + x[0];
      topics[p] = x[1].topic;
      return p;
    }),
    /* indexed: a big canvas places hundreds at once */
    held = idxOf(S.items),
    at = { s: storePath('items', 's') + '/', p: storePath('items', 'p') + '/' },
    holds = list.map(function (x) {
      var it = held.get(x[1].item),
        p = it && at[it._home === 's' ? 's' : 'p'] + it.id;
      if (p) topics[p] = it.topic;
      return p;
    });
  return freshRead(paths.concat(holds.filter(Boolean)), topics).then(function (got) {
    held = idxOf(S.items);
    var placed = idxOf(S.lay);
    return list.filter(function (x, i) {
      if (!held.get(x[1].item) || got[holds[i]] === null) {
        /* if the item is only on its way to the store, the next draw gives it a place */
        delete PLQ.echo[x[0]];
        delete S.tmpPos[x[0]];
        return false;
      }
      var key = 'layout/' + x[0],
        own = OWNW[key],
        there = got[paths[i]] || placed.get(x[0]) || TURN.tail[key] || (own && own.at >= t0);
      if (there) delete PLQ.echo[x[0]];
      return !there;
    });
  });
}
/* the mock runtime's scenarios read what is being watched */
if (window.__calls && window.__store) window.__race = { on: RACE, turn: TURN };
