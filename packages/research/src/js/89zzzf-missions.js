/* Missions (spec/65), part 1: the records and their saves. A mission has a goal and parts. Each part holds questions,
   and each question is a record of its own, so two devices can answer different ones without a clash. Both are in one
   collection, which costs one live listener: a question names its mission, and a mission names none.
   Only a person changes any of it. They are private: never in a shared workspace, a shared copy or an app. */
COLL.mis = 'missions';
KEYOF.missions = 'mis';
OWN_ONLY.missions = 1;
/* never shared, so its changes wait for no sign-off; earlier versions are kept as for any record */
PROV_SKIP.missions = 1;
var MI = { id: '', q: '', part: '', lv: 2, how: '', undo: [], busy: false, max: 200 };
var MI_HOME = '~mission';
var MI_LEVELS = ['Mission', 'Part', 'Question', 'Detail'];

/* ---------- reading ---------- */
function miMissions() {
  return arr(S.mis).filter(function (m) {
    return !m.mission;
  });
}
function miQuestions() {
  return arr(S.mis).filter(function (q) {
    return !!q.mission;
  });
}
function miRec(id) {
  return miMissions().find(function (m) {
    return m.id === id;
  });
}
/* the missions of the open workspace, newest first */
function miHere() {
  return miMissions()
    .filter(function (m) {
      return T && m.topic === T.id;
    })
    .sort(function (a, b) {
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
}
/* a mission's questions in the order of its parts */
function miQs(m) {
  var rank = {};
  m.parts.forEach(function (p, i) {
    rank[p.id] = i;
  });
  return miQuestions()
    .filter(function (q) {
      return q.mission === m.id && q.part in rank;
    })
    .sort(function (a, b) {
      return rank[a.part] - rank[b.part] || (a.at || 0) - (b.at || 0) || (a.id < b.id ? -1 : 1);
    });
}
/* the stored questions, also while a what if shows other answers (89zzzn) */
var miReal = miQs;
function miOf(m, pid) {
  return miQs(m).filter(function (q) {
    return q.part === pid;
  });
}
function miOpen(q) {
  return q.state !== 'answered' && q.state !== 'parked';
}
function miWaiting(m) {
  return miQs(m).filter(miOpen);
}
/* the words of an answer, or '' */
function miAnswer(q) {
  if (q.state !== 'answered') return '';
  var o = arr(q.opts).find(function (x) {
    return x.id === q.pick;
  });
  return o ? o.name : q.own || 'Answered with a note';
}

/* ---------- the rules of a save ---------- */
gw.schema('missions', function (o, partial) {
  var bad = function (msg) {
    throw IntegrityError(msg);
  };
  if ('state' in o && ['open', 'parked', 'answered'].indexOf(o.state) < 0)
    bad('A question is open, parked or answered.');
  if (partial) return;
  if (o.mission) return str(o.text).trim() && o.part ? null : bad('A question has words, and a part of its mission.');
  if (!str(o.name).trim()) bad('A mission needs a name.');
  if (!Array.isArray(o.parts)) bad('A mission keeps a list of parts.');
});
/* Claude and a sync only suggest. A note of a mission holds part of an answer, so the same rule covers it. */
gw.guard(function (w) {
  var was = w.c === 'boardels' ? recNow('boardels', w.id) : null,
    ours = w.c === 'missions' || !!((was && was.mq) || (w.data && w.data.mq));
  if (ours && !byPerson()) throw IntegrityError('Only a person can change a mission.', 'trust');
});

/* ---------- private ---------- */
function miOurs(c, o) {
  return c === 'missions' || (c === 'boardels' && !!o && !!o.mq);
}
(function () {
  /* a mission in a shared workspace stays in the person's own store */
  var home = homeOf;
  homeOf = function (c, id, o) {
    return miOurs(c, o) ? 'p' : home.apply(this, arguments);
  };
  var docs = topicDocs;
  topicDocs = function () {
    return docs.apply(this, arguments).filter(function (x) {
      return !miOurs(x.c, x.o);
    });
  };
})();

/* ---------- writing ---------- */
function miNew(id, o) {
  var p = opPath('missions', 'p', id),
    d = Object.assign({ topic: T.id }, o, { by: 'you', createdAt: now(), updatedAt: now(), rev: 1 });
  return { set: p, data: opCheck('missions', d), undo: { del: p } };
}
/* What was saved is in the page's own copy at once. The store tells of it a moment later. The next screen must not start
   from the copy before it. */
function miTold(ops) {
  ops.forEach(function (o) {
    var at = /(?:^|\/)missions\/([^/]+)$/.exec(o.set || o.upd || o.del),
      was = at && recNow('missions', at[1]);
    if (!at) return;
    if (o.del || o.set)
      S.mis = S.mis.filter(function (x) {
        return x !== was;
      });
    if (o.set) S.mis.push(Object.assign({}, o.data, { id: at[1], _home: was ? was._home : 'p' }));
    else if (o.upd && was) Object.assign(was, o.data);
  });
}
/* One change, with one Undo: in its message and on the mission's own bar. Undo goes back to the question it was on. */
function miRun(ops, label, msg) {
  var was = { q: MI.q, part: MI.part, lv: MI.lv };
  if (MI.busy || !ops.length) return Promise.resolve(false);
  MI.busy = true;
  return elRun(
    function () {
      return ops;
    },
    label,
    '',
  )
    .then(function (log) {
      var step = { log: log, was: was, ops: ops };
      miTold(ops);
      MI.undo.push(step);
      if (MI.undo.length > 40) MI.undo.shift();
      toastUndo(msg || label + '.', function () {
        return miUndo(step);
      });
      return true;
    })
    .finally(function () {
      MI.busy = false;
      render();
    });
}
function miUndo(step) {
  var i = step ? MI.undo.indexOf(step) : MI.undo.length - 1,
    s0 = MI.undo[i];
  if (!s0) return Promise.resolve();
  return undoOps(s0.log).then(function () {
    miTold(
      s0.ops
        .map(function (o) {
          return o.undo;
        })
        .reverse(),
    );
    MI.undo.splice(MI.undo.indexOf(s0), 1);
    miAt(s0.was, 'next');
    toast('Undone.');
  });
}
/* the notes that belong to a question go with it */
function miQuestionOps(shown) {
  var q = recNow('missions', shown.id);
  return arr(S.els)
    .filter(function (e) {
      return e.mq === q.id;
    })
    .map(elDel)
    .concat({
      del: opPath('missions', q._home, q.id),
      undo: { set: opPath('missions', q._home, q.id), data: bare(q) },
    });
}
function miDeleteOps(m) {
  var ops = [];
  miQuestions().forEach(function (q) {
    if (q.mission === m.id) ops = ops.concat(miQuestionOps(q));
  });
  return ops.concat({
    del: opPath('missions', m._home, m.id),
    undo: { set: opPath('missions', m._home, m.id), data: bare(m) },
  });
}

/* ---------- where the person is ---------- */
/* The place is kept on this device, so a mission opens where it was left. */
function miKeep() {
  try {
    localStorage.setItem('rb.mission', JSON.stringify({ id: MI.id, q: MI.q, part: MI.part, lv: MI.lv }));
  } catch (e) {}
}
function miAt(to, how) {
  Object.assign(MI, to, { how: how || '', focus: true, show: false, big: false });
  miKeep();
  render();
}
/* the mission in view, with a place in it that still exists */
function miNow() {
  var list = miHere(),
    m = list.find(function (x) {
      return x.id === MI.id;
    });
  if (!m) {
    var kept = {};
    try {
      kept = JSON.parse(localStorage.getItem('rb.mission') || '{}') || {};
    } catch (e) {}
    m =
      list.find(function (x) {
        return x.id === kept.id;
      }) || list[0];
    if (!m) return null;
    Object.assign(MI, { id: m.id, q: '', part: '', lv: 2, undo: [] }, kept.id === m.id ? kept : {});
  }
  var qs = miQs(m),
    q = qs.find(function (x) {
      return x.id === MI.q;
    });
  /* a part with no question yet can be in view by itself */
  var bare_ =
    !q &&
    m.parts.some(function (p) {
      return p.id === MI.part;
    });
  if (!q && !bare_) q = miWaiting(m)[0] || qs[0];
  MI.q = q ? q.id : '';
  MI.part = q ? q.part : bare_ ? MI.part : m.parts.length ? m.parts[0].id : '';
  if (!q && MI.lv > 1) MI.lv = MI.part && bare_ ? 1 : 0;
  return { m: m, q: q || null, qs: qs };
}
/* After an answer or a park: the next question of this part, then of the others. With none left, the whole picture. */
function miOnward(m, from) {
  var left = miWaiting(m).filter(function (q) {
      return q.id !== from.id;
    }),
    next =
      left.find(function (q) {
        return q.part === from.part;
      }) || left[0];
  miAt(next ? { q: next.id, part: next.part, lv: 2 } : { lv: 0 }, next ? 'next' : 'out');
}
function miSetState(m, q, f, label, msg) {
  if (MI.sc && f.state === 'answered') return miScPick(m, q, f);
  return miRun([opUpd('missions', q, f)], label, msg).then(function (ok) {
    if (ok) miOnward(m, q);
  });
}
function miChoose(m, q, o) {
  return miSetState(
    m,
    q,
    { state: 'answered', pick: o.id, own: '', answeredAt: now() },
    'Answer a question',
    'Saved: ' + o.name,
  );
}
function miSay(m, q, text) {
  return miSetState(
    m,
    q,
    { state: 'answered', pick: '', own: trunc(text, 8000), answeredAt: now() },
    'Answer a question',
    text ? 'Saved: ' + trunc(text, 80) : 'Saved.',
  );
}
function miPark(m, q) {
  return miSetState(m, q, { state: 'parked' }, 'Park a question', 'Parked. It waits in the whole picture.');
}
function miUnpark(m) {
  var parked = miQs(m).filter(function (q) {
    return q.state === 'parked';
  });
  return miRun(
    parked.map(function (q) {
      return opUpd('missions', q, { state: 'open' });
    }),
    'Bring questions back',
    parked.length === 1 ? 'The question is back.' : 'The questions are back.',
  ).then(function (ok) {
    if (ok) miAt({ q: parked[0].id, part: parked[0].part, lv: 2 }, 'in');
  });
}
/* opens a mission from any workspace */
function miGo(m, to) {
  if (S.topicId !== m.topic) {
    S.topicId = m.topic;
    S.wantTopic = S.sel = S.focus = S.fc = S.page = '';
    S.multi = [];
    save();
    pick();
  }
  if (MI.id !== m.id) MI.undo = [];
  MI.sc = '';
  Object.assign(MI, { id: m.id, q: '', part: '', lv: 2, how: '', focus: true }, to || {});
  miKeep();
  go('mission');
}
