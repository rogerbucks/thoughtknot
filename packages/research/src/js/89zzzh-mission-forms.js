/* Missions (spec/65), part 3: making a mission by hand, and changing or deleting a part or a question. */
function miMissionForm(m) {
  openForm(
    m ? 'Change the mission' : 'Start a mission',
    [
      { id: 'name', label: 'Name', value: m ? m.name : '' },
      { id: 'goal', label: 'What will be true when it is done?', type: 'textarea', value: m ? m.goal : '' },
    ],
    m ? 'Save' : 'Start',
    function (v) {
      if (!v.name) throw new Error('Give the mission a name.');
      var f = { name: trunc(v.name, 200), goal: trunc(v.goal, 2000) };
      if (m) return miRun([opUpd('missions', m, f)], 'Change the mission');
      var id = uid();
      return miRun([miNew(id, Object.assign({ parts: [] }, f))], 'Start a mission').then(function (ok) {
        if (ok) miGo({ id: id, topic: T.id }, { lv: 0 });
      });
    },
  );
}
function miPartForm(m, part) {
  openForm(
    part ? 'Change this part' : 'Add a part',
    [
      { id: 'name', label: 'Name', value: part ? part.name : '' },
      { id: 'about', label: 'What it covers', value: part ? part.about : '' },
    ],
    part ? 'Save' : 'Add',
    function (v) {
      if (!v.name) throw new Error('Give the part a name.');
      var f = { name: trunc(v.name, 200), about: trunc(v.about, 1000) },
        id = part ? part.id : uid(),
        parts = part
          ? m.parts.map(function (p) {
              return p.id === id ? Object.assign({}, p, f) : p;
            })
          : m.parts.concat(Object.assign({ id: id }, f));
      return miRun([opUpd('missions', m, { parts: parts })], part ? 'Change a part' : 'Add a part').then(function (ok) {
        if (ok && !part) miAt({ q: '', part: id, lv: 1 }, 'in');
      });
    },
  );
}
/* One choice on each line. Words after a colon say more about it. A choice that keeps its name keeps the rest. */
function miOpts(text, was) {
  var seen = {};
  return text
    .split('\n')
    .map(function (line) {
      var i = line.indexOf(': '),
        name = trunc((i > 0 ? line.slice(0, i) : line).trim(), 200),
        old = arr(was).find(function (o) {
          return o.name === name;
        });
      if (!name || seen[name]) return null;
      seen[name] = 1;
      return Object.assign({ good: '', risk: '' }, old, {
        id: old ? old.id : uid(),
        name: name,
        says: i > 0 ? trunc(line.slice(i + 2).trim(), 1000) : '',
      });
    })
    .filter(Boolean)
    .slice(0, 12);
}
function miQuestionForm(m, pid, q) {
  var lines = q
    ? arr(q.opts)
        .map(function (o) {
          return o.name + (o.says ? ': ' + o.says : '');
        })
        .join('\n')
    : '';
  openForm(
    q ? 'Change this question' : 'Add a question',
    [
      { id: 'text', label: 'Question', type: 'textarea', value: q ? q.text : '' },
      { id: 'why', label: 'Why it comes now', value: q ? q.why : '' },
      {
        id: 'opts',
        label: 'Choices, one on each line',
        type: 'textarea',
        rows: 4,
        value: lines,
        hint: 'After a colon you can say more, such as “From Home: one press to open it”.',
      },
      {
        id: 'known',
        label: 'What we know, one on each line',
        type: 'textarea',
        value: q ? arr(q.known).join('\n') : '',
      },
    ],
    q ? 'Save' : 'Add',
    function (v) {
      if (!v.text) throw new Error('Write the question.');
      var opts = miOpts(v.opts, q && q.opts),
        has = function (id) {
          return opts.some(function (o) {
            return o.id === id;
          });
        },
        f = {
          text: trunc(v.text, 1000),
          why: trunc(v.why, 1000),
          opts: opts,
          known: v.known
            .split('\n')
            .map(function (s0) {
              return s0.trim();
            })
            .filter(Boolean)
            .slice(0, 20),
        };
      if (q) {
        /* an answer keeps its words when its choice goes */
        if (q.pick && !has(q.pick)) Object.assign(f, { pick: '', own: miAnswer(q) });
        if (q.sug && !has(q.sug)) f.sug = '';
        return miRun([opUpd('missions', q, f)], 'Change a question');
      }
      var id = uid(),
        last = miOf(m, pid).pop();
      Object.assign(f, { mission: m.id, part: pid, at: last ? (last.at || 0) + 1 : 1, state: 'open' });
      return miRun([miNew(id, f)], 'Add a question').then(function (ok) {
        if (ok) miAt({ q: id, part: pid, lv: 2 }, 'in');
      });
    },
  );
}
function miChoiceForm(q, o) {
  openForm(
    o.name,
    [
      { id: 'says', label: 'What it means', type: 'textarea', value: o.says },
      { id: 'good', label: 'What you gain', type: 'textarea', value: o.good },
      { id: 'risk', label: 'What could go wrong', type: 'textarea', value: o.risk },
    ],
    'Save',
    function (v) {
      var opts = q.opts.map(function (x) {
        return x.id === o.id
          ? Object.assign({}, x, { says: trunc(v.says, 1000), good: trunc(v.good, 1000), risk: trunc(v.risk, 1000) })
          : x;
      });
      return miRun([opUpd('missions', q, { opts: opts })], 'Change a choice');
    },
  );
}

/* ---------- deleting, each with Undo ---------- */
function miDropQuestion(m, q) {
  return miRun(miQuestionOps(q), 'Delete a question', 'Question deleted.').then(function (ok) {
    if (ok) miAt({ q: '', part: q.part, lv: 1 }, 'out');
  });
}
function miDropPart(m, part) {
  var ops = [];
  miOf(m, part.id).forEach(function (q) {
    ops = ops.concat(miQuestionOps(q));
  });
  ops.push(
    opUpd('missions', m, {
      parts: m.parts.filter(function (p) {
        return p.id !== part.id;
      }),
    }),
  );
  return miRun(ops, 'Delete a part', 'Part deleted, with its questions.').then(function (ok) {
    if (ok) miAt({ q: '', part: '', lv: 0 }, 'out');
  });
}
function miDrop(m) {
  return miRun(miDeleteOps(m), 'Delete a mission', 'Mission deleted.').then(function (ok) {
    if (ok) go('home');
  });
}
