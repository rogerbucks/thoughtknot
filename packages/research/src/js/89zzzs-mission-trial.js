/* Missions (spec/65), part 14: a trial. Before a model on this Mac gets a job, it answers questions that the person has
   already answered. It is given the choices and never the answer, so the two can be compared. Nothing is saved. */
var MI_TRY_MAX = 12;
var MI_TRY =
  MI_RULES +
  'Pick one choice for each question in "questions", as the person in "goal" would. Use only the choices that are ' +
  'there. Return ONLY JSON: {"picks":[{"n":the number of the question,"choice":"the exact name of the choice"}]}\n';
/* Answered by picking one of two or more choices, newest first. Words from a private note stay out (89zzzr). */
function miTryQs() {
  return miLet([].concat.apply([], miHere().map(miReal)), [])
    .filter(function (q) {
      return (
        q.state === 'answered' &&
        arr(q.opts).length > 1 &&
        q.opts.some(function (o) {
          return o.id === q.pick;
        })
      );
    })
    .sort(function (a, b) {
      return (b.answeredAt || 0) - (a.answeredAt || 0);
    })
    .slice(0, MI_TRY_MAX);
}
function miTryAsk(model, qs) {
  var data = {
    questions: qs.map(function (q, n) {
      var m = miRec(q.mission) || {};
      return {
        n: n + 1,
        mission: m.name,
        goal: m.goal,
        text: q.text,
        choices: q.opts.map(function (o) {
          return { name: o.name, means: o.says, gain: o.good, risk: o.risk };
        }),
      };
    }),
  };
  return ask(MI_TRY + JSON.stringify(data), {
    modelTier: 'default',
    cache: false,
    model: model,
    json: true,
    mission: qs[0].mission,
    may: [],
  }).then(function (r) {
    var picks = arr(r.data && r.data.picks);
    return qs.map(function (q, n) {
      var p = picks.find(function (x) {
          return x && Number(x.n) === n + 1;
        }),
        name = heldPlain(p && p.choice).toLowerCase(),
        o = q.opts.find(function (x) {
          return heldPlain(x.name).toLowerCase() === name;
        });
      return { q: q, mine: miAnswer(q), its: o ? o.name : '', same: !!o && o.id === q.pick };
    });
  });
}
function miTryShow(model, rows) {
  var same = rows.filter(function (r) {
      return r.same;
    }).length,
    luck = Math.round(
      rows.reduce(function (n, r) {
        return n + 1 / r.q.opts.length;
      }, 0),
    );
  return h(
    'div',
    { class: 'tk-mitry', role: 'status' },
    h('p', null, h('b', { text: model + ' picked your answer on ' + same + ' of ' + rows.length + '.' }), ' Guessing would give about ' + luck + '.'),
    h(
      'ul',
      null,
      rows.map(function (r) {
        return h(
          'li',
          null,
          h('b', { text: r.q.text }),
          h('span', {
            class: 'tk-mimute',
            text: r.same ? 'Same: ' + r.mine : 'You: ' + r.mine + '. ' + model + ': ' + (r.its || 'no usable answer') + '.',
          }),
        );
      }),
    ),
    h('p', { class: 'small mute', text: 'Another answer is not always a wrong one. This only shows how close it is to you.' }),
  );
}
/* under the list of jobs, when there is a model to try */
function miTryPart(names) {
  if (!names.length) return null;
  var qs = miTryQs(),
    out = h('div'),
    sel = h(
      'select',
      { id: 'tkMiTry' },
      names.map(function (n) {
        return h('option', { value: n, text: n });
      }),
    ),
    go_ = h('button', {
      type: 'button',
      class: 'btn',
      text: 'Try it',
      onclick: guard(function () {
        var model = sel.value;
        go_.disabled = true;
        out.replaceChildren(h('p', { role: 'status', text: model + ' is answering. This can take a few minutes.' }));
        return miTryAsk(model, qs)
          .then(
            function (rows) {
              out.replaceChildren(miTryShow(model, rows));
            },
            function (e) {
              out.replaceChildren();
              throw e;
            },
          )
          .finally(function () {
            go_.disabled = false;
          });
      }),
    });
  return h(
    'section',
    null,
    h('h3', { text: 'Try a model first' }),
    qs.length
      ? [
          h('p', {
            class: 'small mute',
            text:
              'It answers ' +
              (qs.length === 1 ? 'a question' : qs.length + ' questions') +
              ' that you already answered, without seeing your answers. Nothing is saved, and nothing leaves this Mac.',
          }),
          h('div', { class: 'tk-mayrow' }, h('label', { for: 'tkMiTry', text: 'Model' }), sel, go_),
          out,
        ]
      : h('p', { class: 'small mute', text: 'Answer a few questions of a mission here. Then a model can be compared with you.' }),
  );
}
