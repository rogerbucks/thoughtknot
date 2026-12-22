/* ---------- A reason for an answer (spec/42). ---------- */
/* A suggestion can be accepted or turned down with a reason. The reason is optional: a press works without one. With one,
   the answer is also kept as a decided decision, so it can be read later. */
var SAY = {};

function sayId(key) {
  return (T ? T.id : '') + '|' + key;
}
/* The field, closed until it is wanted. What was typed survives a redraw. */
function sayField(key) {
  var id = sayId(key),
    q = h('textarea', {
      rows: 2,
      'data-say': id,
      'aria-label': 'Your reason (optional)',
      placeholder: 'Why you accept it or turn it down',
      oninput: function () {
        SAY[id] = q.value;
      },
    });
  q.value = SAY[id] || '';
  return h(
    'details',
    { class: 'small ctx-say', open: SAY[id] ? true : null },
    h('summary', { text: 'Add your reason (optional)' }),
    q,
  );
}
/* The answers to a suggestion, "Discuss", and the reason field. acts: [{label, run, cls, form}], where run gets the
   reason. form marks an answer that opens a form, which saves the reason itself. make gives the spec for 18a, and why. */
function suggestActs(key, acts, make) {
  var id = sayId(key);
  var given = acts.map(function (a, n) {
    return {
      label: a.label,
      cls: a.cls,
      run: guard(function () {
        var why = String(SAY[id] || '').trim(),
          spec = why && !a.form ? make() : null;
        return Promise.resolve(a.run(why)).then(function () {
          if (a.form) return;
          delete SAY[id];
          if (spec) return sayKeep(spec, acts, n, why);
        });
      }),
    };
  });
  return talkActs(given, function () {
    return Object.assign({ key: key }, make());
  }).concat(sayField(key));
}
/* keepAs is a title that leaves out what must not be saved here, and then the reason for the suggestion stays out too.
   The item ids go along, so an answer about an item held back from Obsidian is held back too. */
function sayKeep(spec, acts, n, why) {
  return put('decisions', uid(), {
    topic: T.id,
    from: 'suggestion',
    question: trunc(spec.keepAs || spec.title, 300),
    context: spec.why && !spec.keepAs ? 'Why it was suggested: ' + trunc(spec.why, 400) : '',
    options: acts.map(function (a) {
      return { text: a.label, pro: '', con: '' };
    }),
    status: 'decided',
    chosen: n,
    why: trunc(why, 1000),
    effects: '',
    by: 'you',
    itemIds: (spec.items || []).map(function (i) {
      return i.id;
    }),
    decidedBy: S.me || '',
    decidedAt: today(),
    createdAt: now(),
  });
}
function isAnswered(d) {
  return d.from === 'suggestion';
}
function sayEdit(d) {
  openForm(
    'Your reason',
    [{ id: 'why', label: 'Reason', type: 'textarea', value: d.why || '', hint: d.question }],
    'Save',
    function (v) {
      if (!v.why) throw new Error('Give a reason, or delete this record.');
      return patch('decisions', d.id, { why: v.why });
    },
  );
}
/* A reason can hold a new thought. It can go to the question queue. One about a held item cannot, as a question is not held. */
function sayAsk(d) {
  if (vpHeldRec('decisions', d, vpHeldIds())) return null;
  return btn(
    'Ask as a question',
    guard(function () {
      if (openQs().length >= CAP) throw new Error('The question queue is full.');
      return put('questions', uid(), {
        topic: T.id,
        text: d.why,
        why: 'Your reason when you answered: ' + d.question,
        state: 'open',
        createdAt: now(),
      }).then(function () {
        toast('Added to the questions.');
      });
    }),
  );
}
/* The latest reasons, for a prompt that asks Claude for new suggestions. Empty when there are none. */
function sayBrief() {
  var held = vpHeldIds(),
    names = talkHeldNames(),
    list = decsHere()
      .filter(function (d) {
        return isAnswered(d) && d.status === 'decided' && !vpHeldRec('decisions', d, held);
      })
      .slice(0, 20)
      .map(function (d) {
        return {
          suggestion: talkMask(d.question, names),
          answer: ((d.options || [])[d.chosen] || {}).text || '',
          reason: talkMask(d.why, names),
        };
      });
  return list.length
    ? '\nEarlier suggestions the person answered, with their reasons. Learn from them, and do not repeat what they turned down: ' +
        JSON.stringify(list)
    : '';
}
/* A redraw while a reason is being typed puts the cursor back. */
(function () {
  var d0 = draw;
  draw = function () {
    var a = document.activeElement,
      id = a && a.getAttribute && a.getAttribute('data-say'),
      at = id ? a.selectionStart : 0,
      r = d0.apply(this, arguments);
    if (!id || a.isConnected) return r;
    var q = document.querySelector('[data-say="' + CSS.escape(id) + '"]');
    if (q) {
      q.closest('details').open = true;
      q.focus();
      q.setSelectionRange(at, at);
    }
    return r;
  };
})();
