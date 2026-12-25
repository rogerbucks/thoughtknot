/* Missions (spec/65), part 9: "What if". A what if is another set of answers, kept on its mission in ifs, a list of
   {id, name, about, note, who, picks: {question: {pick, own}}}. While one is open the screen shows its answers in place of
   the real ones, and an answer goes into it. The real answers change only by "Use these answers". */
Object.assign(MI, { sc: '', big: false });

/* ---------- reading ---------- */
function miSc(m, id) {
  return (
    arr(m.ifs).find(function (x) {
      return x.id === id;
    }) || null
  );
}
miQs = function (m) {
  var sc = MI.sc && MI.id === m.id ? miSc(m, MI.sc) : null,
    list = miReal(m);
  return sc
    ? list.map(function (q) {
        var p = sc.picks[q.id];
        return p ? Object.assign({}, q, { state: 'answered', pick: p.pick, own: p.own }) : q;
      })
    : list;
};
/* the answers that differ: [{q, was, now, opt}]. An answer whose choice was deleted counts no more. */
function miDiff(m, sc) {
  return miReal(m)
    .map(function (q) {
      var p = sc.picks[q.id],
        o =
          p &&
          arr(q.opts).find(function (x) {
            return x.id === p.pick;
          });
      if (!p || (p.pick && !o)) return null;
      var then = Object.assign({}, q, { state: 'answered', pick: p.pick, own: p.own }),
        d = { q: q, was: miAnswer(q), now: miAnswer(then), opt: o || null, p: p };
      return d.was === d.now ? null : d;
    })
    .filter(Boolean);
}
function miDiffers(n) {
  return n ? n + (n === 1 ? ' answer differs' : ' answers differ') : 'The same answers as now';
}
/* the open what if in one line, for Claude */
function miScSays(m) {
  var sc = MI.sc && miSc(m, MI.sc);
  return sc ? 'This is about a what if, not the real plan: ' + sc.name + '. ' + sc.about : '';
}
function miScBrief(m, sc, may) {
  return {
    name: sc.name,
    about: sc.about,
    changes: miDiff(m, sc)
      .filter(function (d) {
        return miLet([d.q], may).length;
      })
      .map(function (d) {
        return { question: d.q.text, now: d.was || 'not decided', what_if: d.now };
      }),
  };
}

/* ---------- changing ---------- */
function miScOps(m, list) {
  return [opUpd('missions', miRec(m.id), { ifs: list })];
}
/* change is given a copy of the what if to change */
function miScEdit(m, id, change, label, msg) {
  var list = arr(miRec(m.id).ifs).map(function (x) {
    if (x.id !== id) return x;
    var c = Object.assign({}, x, { picks: Object.assign({}, x.picks) });
    change(c);
    return c;
  });
  return miRun(miScOps(m, list), label, msg);
}
function miScPick(m, q, f) {
  var id = MI.sc;
  return miScEdit(
    m,
    id,
    function (c) {
      c.picks[q.id] = { pick: f.pick || '', own: f.own || '' };
    },
    'Answer in a what if',
    'Kept in this what if.',
  );
}
function miScAdd(m, o) {
  var list = arr(miRec(m.id).ifs),
    sc = Object.assign({ id: uid(), name: '', about: '', note: '', picks: {} }, o);
  if (list.length >= 12) return Promise.reject(new Error('A mission holds 12 what ifs. Delete one first.'));
  return miRun(miScOps(m, list.concat(sc)), 'Add a what if').then(function (ok) {
    if (ok) miScOpen(sc.id);
  });
}
function miScOpen(id) {
  MI.sc = id;
  miAt({ lv: 0 }, 'in');
  MI.big = true;
  render();
}
function miScLeave() {
  MI.sc = '';
  miAt({}, 'out');
}
/* a choice, tried out. The same try again opens the one that is there. */
function miTry(m, q, o) {
  var same = arr(m.ifs).find(function (x) {
    var k = Object.keys(x.picks);
    return k.length === 1 && k[0] === q.id && x.picks[q.id].pick === o.id;
  });
  if (same) return miScOpen(same.id);
  var picks = {};
  picks[q.id] = { pick: o.id, own: '' };
  return miScAdd(m, { name: o.name, about: 'Another answer to: ' + trunc(q.text, 300), picks: picks });
}
function miScForm(m, sc) {
  openForm(
    sc ? 'Change this what if' : 'Add a what if',
    [
      { id: 'name', label: 'What if', value: sc ? sc.name : '', placeholder: 'The budget is halved' },
      { id: 'about', label: 'What happens', type: 'textarea', value: sc ? sc.about : '' },
    ],
    sc ? 'Save' : 'Add',
    function (v) {
      if (!v.name) throw new Error('Say what changes.');
      var f = { name: trunc(v.name, 200), about: trunc(v.about, 1000) };
      if (!sc) return miScAdd(m, f);
      return miScEdit(
        m,
        sc.id,
        function (c) {
          Object.assign(c, f);
        },
        'Change a what if',
      );
    },
  );
}
function miScDrop(m, sc) {
  var list = arr(miRec(m.id).ifs).filter(function (x) {
    return x.id !== sc.id;
  });
  return miRun(miScOps(m, list), 'Delete a what if', 'What if deleted.').then(function (ok) {
    if (ok) miScLeave();
  });
}
/* its answers become the real ones, as one change */
function miScUse(m, sc) {
  var diff = miDiff(m, sc);
  return miRun(
    diff.map(function (d) {
      return opUpd('missions', d.q, { state: 'answered', pick: d.p.pick, own: d.p.own, answeredAt: now() });
    }),
    'Use a what if',
    diff.length === 1 ? 'One answer changed.' : diff.length + ' answers changed.',
  ).then(function (ok) {
    if (ok) miScLeave();
  });
}

/* ---------- on the screen ---------- */
function miIfs(m) {
  if (MI.sc || !miReal(m).length) return null;
  return h(
    'section',
    { class: 'tk-miifs' },
    miTools([
      tbtn(
        'See it in one picture',
        'secondary',
        function () {
          miAt({ lv: 0 }, 'out');
          MI.big = true;
          render();
        },
        'tkMiPic',
      ),
    ]),
    h('h3', { text: 'What if' }),
    arr(m.ifs).map(function (sc) {
      return h(
        'button',
        {
          type: 'button',
          class: 'tk-mirow',
          'data-if-id': sc.id,
          onclick: function () {
            miScOpen(sc.id);
          },
        },
        h(
          'span',
          null,
          h('b', { text: sc.name }),
          h('span', { class: 'tk-mimute', text: miDiffers(miDiff(m, sc).length) }),
        ),
        icon('chevron', 18),
      );
    }),
    arr(m.ifs).length
      ? null
      : h('p', { class: 'tk-mimute', text: 'Try other answers without changing the real ones.' }),
    miTools([
      miAskBtn('ifs', 'Let Claude suggest what ifs'),
      tbtn('Add a what if', 'quiet', function () {
        miScForm(m);
      }),
    ]),
  );
}
/* over every level while a what if is open */
function miScBar(m) {
  if (MI.sc && !miSc(m, MI.sc)) MI.sc = '';
  var sc = MI.sc && miSc(m, MI.sc);
  if (!sc) return null;
  return h(
    'div',
    { class: 'tk-miwaits tk-misc', role: 'note' },
    h('span', null, h('b', { text: 'What if: ' + sc.name }), ' Your real answers stay as they are.'),
    MI.big || MI.show
      ? null
      : tbtn('See the difference', 'secondary', function () {
          miScOpen(sc.id);
        }),
    tbtn('Leave', 'quiet', miScLeave, 'tkMiLeave'),
  );
}

/* ---------- with Claude ---------- */
MI_JOBS.ifs =
  'Suggest 2 to 4 likely things that could happen and that would change this plan, the most likely first. For each, give ' +
  'the answers that should then be different, using only questions and choices that are there. Return ONLY JSON: ' +
  '{"say":"at most 25 words","ifs":[{"name":"what happens, at most 6 words","about":"at most 25 words","follows":"what it ' +
  'means for the plan, at most 40 words","changes":[{"question":"its exact words","choice":"the exact name"}]}]}\n';
MI_JOBS.follows =
  'The person looks at the what if in "what_if". Say what follows from it, and which other answers should then be ' +
  'different, using only questions and choices that are there. Return ONLY JSON: {"say":"what you are unsure of, at most ' +
  '25 words","follows":"at most 50 words","changes":[{"question":"its exact words","choice":"the exact name","because":' +
  '"at most 20 words"}]}\n';
/* changes that name a question and a choice that are there: [{q, o, because}] */
function miChanges(m, list) {
  var same = function (a, b) {
    return heldPlain(a).toLowerCase() === heldPlain(b).toLowerCase();
  };
  return arr(list)
    .map(function (c) {
      var q =
          c &&
          miReal(m).find(function (x) {
            return same(x.text, c.question);
          }),
        o =
          q &&
          arr(q.opts).find(function (x) {
            return same(x.name, c.choice);
          });
      return o ? { q: q, o: o, because: trunc(str(c.because), 500) } : null;
    })
    .filter(Boolean);
}
MI_MORE.ifs = {
  one: 'what if',
  rows: function (m, job, d) {
    return arr(d.ifs)
      .slice(0, 5)
      .map(function (x) {
        var picks = {},
          to = miChanges(m, x && x.changes);
        to.forEach(function (c) {
          picks[c.q.id] = { pick: c.o.id, own: '' };
        });
        return {
          on: true,
          text: trunc(str(x && x.name).trim(), 200),
          why: [str(x && x.about)]
            .concat(
              to.map(function (c) {
                return c.q.text + ' ' + c.o.name + '.';
              }),
            )
            .join(' '),
          sc: { about: trunc(str(x && x.about), 1000), note: trunc(str(x && x.follows), 2000), picks: picks },
        };
      })
      .filter(function (r) {
        return r.text;
      });
  },
  take: function (m, d, rows) {
    var add_ = rows.map(function (r) {
      return Object.assign({ id: uid(), name: r.text, who: d.who }, r.sc, miPriv(d));
    });
    return miScOps(m, arr(miRec(m.id).ifs).concat(add_).slice(0, 12));
  },
  then: function () {
    miAt({ lv: 0 }, 'out');
  },
};
MI_MORE.follows = {
  one: 'line',
  rows: function (m, job, d) {
    var note = trunc(str(d.follows).trim(), 2000);
    return (note ? [{ on: true, text: note, note: true }] : []).concat(
      miChanges(m, d.changes)
        .filter(function (c) {
          return (job.sc.picks[c.q.id] || {}).pick !== c.o.id;
        })
        .map(function (c) {
          return { on: true, text: c.q.text + ' ' + c.o.name, why: c.because, qid: c.q.id, pick: c.o.id };
        }),
    );
  },
  take: function (m, d, rows) {
    if (!miSc(miRec(m.id), d.sc)) throw new Error('That what if is not here any more.');
    return miScOps(
      m,
      miRec(m.id).ifs.map(function (x) {
        if (x.id !== d.sc) return x;
        var c = Object.assign({}, x, { picks: Object.assign({}, x.picks) }, miPriv(d, x.priv));
        rows.forEach(function (r) {
          if (r.note) Object.assign(c, { note: r.text, who: d.who });
          else c.picks[r.qid] = { pick: r.pick, own: '' };
        });
        return c;
      }),
    );
  },
  then: function (m, d) {
    miScOpen(d.sc);
  },
};
