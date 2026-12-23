/* ---------- contains change-over: from one parent to contains links (spec/36) ----------
 Switching turns each part's parent field into a contains link with the same place. It takes a backup
 first, then writes every link and the switch as one change. Afterwards it counts: each part must have its link. If
 the counts differ, it goes back by itself and says so. The old parent fields stay for 30 days, so going back loses
 nothing. Going back writes each note's home container into its parent field and takes the links away.
 Until Roger has tried it, the app offers this only on a copy of a workspace. The copy is made the way a workspace
 template is, so it leaves out to-dos, decisions, questions, sources, comments and the history. */
var CHG = { last: null, keepDays: 30, tries: 200, step: 50 };

/* while a workspace is being switched, links may be written though reading still uses parent fields */
function ctnGoing(tid) {
  return (S.topics || []).some(function (t) {
    return t.id === tid && t.ctnLinks === 'going';
  });
}
/* the parts of a workspace whose parent is still there */
function chgParts(tid) {
  return ['items', 'boardels'].reduce(function (out, c) {
    (S[KEYOF[c]] || []).forEach(function (r) {
      var p = r.topic === tid && r.parent && partRec(r.parent);
      if (p && p.topic === tid) out.push({ c: c, r: r });
    });
    return out;
  }, []);
}
function chgLinks(tid) {
  return (S.plc || []).filter(function (l) {
    return l.in && l.topic === tid;
  });
}
function chgTopic(tid) {
  return (S.topics || []).find(function (t) {
    return t.id === tid;
  });
}
/* a link for each part, in the same place among its container's parts */
function chgOnOps(tid) {
  var have = {};
  chgLinks(tid).forEach(function (l) {
    have[l.id] = 1;
  });
  return chgParts(tid)
    .filter(function (x) {
      return !have[ctnId(x.r.parent, x.r.id)];
    })
    .map(function (x) {
      return opNew('placements', tid, ctnId(x.r.parent, x.r.id), {
        topic: tid,
        in: x.r.parent,
        el: { c: x.c, id: x.r.id },
        at: x.r.at || 0,
        by: 'you',
        createdAt: x.r.createdAt || now(),
      });
    });
}
/* each note's home container goes back into its parent field, and the links go */
function chgBackOps(tid) {
  var ops = [],
    seen = {};
  chgLinks(tid).forEach(function (l) {
    var id = ctnPart(l),
      r = partRec(id),
      home = ctnStored(ctnOf(id))[0];
    if (!r || seen[id] || !home) return;
    seen[id] = 1;
    if (r.parent !== home.in || (r.at || 0) !== (home.at || 0))
      ops.push(opUpd(l.el.c === 'items' ? 'items' : 'boardels', r, { parent: home.in, at: home.at || 0 }));
  });
  chgParts(tid).forEach(function (x) {
    if (!seen[x.r.id]) ops.push(opUpd(x.c, x.r, { parent: '', at: 0 }));
  });
  return ops.concat(
    dropOps(
      chgLinks(tid).map(function (l) {
        return { k: 'plc', o: l };
      }),
    ),
  );
}
/* is the workspace as it should be after the change */
function chgDone(tid, back) {
  var t = chgTopic(tid);
  if (!t) return false;
  if (back) return t.ctnLinks === false && !chgLinks(tid).length;
  var have = {};
  chgLinks(tid).forEach(function (l) {
    have[l.id] = 1;
  });
  return (
    t.ctnLinks === true &&
    chgParts(tid).every(function (x) {
      return have[ctnId(x.r.parent, x.r.id)];
    })
  );
}
/* waits for the stores to show a change; the app's own writes land a moment after they are sent */
function chgSettled(test) {
  return new Promise(function (ok) {
    var n = 0;
    (function look() {
      if (test()) return ok(true);
      if (n++ >= CHG.tries) return ok(false);
      setTimeout(look, CHG.step);
    })();
  });
}
function chgRun(tid, back) {
  var t = chgTopic(tid),
    how = { by: 'you', why: 'Contains change-over' };
  if (back) {
    var bops = [opUpd('topics', t, { ctnLinks: false })].concat(chgBackOps(tid));
    return gw.run(bops, 'Keep one parent for each part', how);
  }
  return gw
    .patch('topics', tid, { ctnLinks: 'going', ctnSince: now() }, how)
    .then(function () {
      return chgSettled(function () {
        return ctnGoing(tid);
      });
    })
    .then(function () {
      var ops = chgOnOps(tid).concat([opUpd('topics', chgTopic(tid), { ctnLinks: true })]);
      return gw.run(ops, 'Let notes sit inside many notes', how).catch(function (e) {
        return gw.patch('topics', tid, { ctnLinks: false }, how).then(function () {
          throw e;
        });
      });
    });
}
/* switch a workspace, or switch it back, with a backup first and a count after */
function ctnChangeOver(tid, back) {
  back = !!back;
  if (!plcLoaded()) return Promise.reject(plcNotLoaded());
  var t = chgTopic(tid);
  if (!t) return Promise.reject(new Error('Open the workspace first.'));
  if (!back && t.ctnLinks === true) return Promise.resolve(0);
  var before = back ? chgLinks(tid).length : chgParts(tid).length;
  return (typeof bkSnapshot === 'function' ? bkSnapshot(false) : Promise.resolve())
    .then(
      function () {
        return chgRun(tid, back);
      },
      function () {
        throw new Error('The backup did not finish, so nothing was changed.');
      },
    )
    .then(function () {
      return chgSettled(function () {
        return chgDone(tid, back);
      });
    })
    .then(function (ok) {
      CHG.last = { tid: tid, back: back, before: before, links: chgLinks(tid).length, ok: ok };
      if (ok) return before;
      if (back) throw new Error('Going back did not finish. Your backup from just now holds everything.');
      return chgRun(tid, true).then(function () {
        throw new Error('The counts did not match after the change, so it was put back. Nothing was lost.');
      });
    });
}

/* ---------- trying it on a copy ---------- */
function ctnCopyOps(tid) {
  var t = chgTopic(tid),
    nid = uid(),
    topic = Object.assign({}, bare(t), { name: trunc(t.name, 60) + ' (trial copy)', createdAt: now() });
  ['ctnLinks', 'ctnSince', 'sharedBy', 'sharedAt', 'rev', 'updatedAt'].forEach(function (k) {
    delete topic[k];
  });
  var made = wtOps(nid, topic, { topic: tid, recs: wtRecs(tid), ws: wtSetup(t) });
  return { id: nid, ops: made.ops };
}
/* a private copy of the workspace, switched to contains links, for trying before the real one */
function ctnTryOnCopy(tid) {
  if (!plcLoaded()) return Promise.reject(plcNotLoaded());
  if (!chgTopic(tid)) return Promise.reject(new Error('Open the workspace first.'));
  var made = ctnCopyOps(tid);
  return gw
    .run(made.ops, 'Trial copy made', { by: 'you', why: 'Contains change-over' })
    .then(function () {
      return chgSettled(function () {
        return !!chgTopic(made.id) && plcLoaded();
      });
    })
    .then(function () {
      return ctnChangeOver(made.id);
    })
    .then(function () {
      return made.id;
    });
}
