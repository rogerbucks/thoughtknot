/* Missions (spec/65), part 4: the four levels. Mission shows the whole picture, Part its questions, Question one question
   with its choices, and Detail what lies behind it. */
function miState(q) {
  return q.state === 'answered' ? 'done' : q.state === 'parked' ? 'park' : q.id === MI.q ? 'now' : '';
}
function miDot(q) {
  return h('i', { class: 'tk-midot ' + miState(q), 'aria-hidden': 'true' });
}
function miHead(text) {
  return h('h2', { tabindex: '-1', text: text });
}
function miCard(m, p) {
  var qs = miOf(m, p.id),
    done = qs.filter(function (q) {
      return q.state === 'answered';
    }).length,
    here = p.id === MI.part;
  return h(
    'button',
    {
      type: 'button',
      class: 'tk-mipart' + (here ? ' here' : ''),
      'data-part': p.id,
      onclick: function () {
        miPart(m, p.id);
      },
    },
    h('b', { text: p.name }),
    h('span', { class: 'tk-midots', 'aria-hidden': 'true' }, qs.map(miDot)),
    h('span', {
      class: 'tk-mimute',
      text:
        (!qs.length
          ? 'No questions yet'
          : done === qs.length
            ? 'All answered'
            : done + ' of ' + qs.length + ' answered') + (here ? '. You are here' : ''),
    }),
  );
}
/* a part opens at its next open question, so zooming in from it goes on where the work is */
function miPart(m, pid) {
  var qs = miOf(m, pid),
    q = pid === MI.part && MI.q ? recNow('missions', MI.q) : qs.find(miOpen) || qs[0];
  miAt({ q: q ? q.id : '', part: pid, lv: 1 }, MI.lv < 1 ? 'in' : MI.lv > 1 ? 'out' : 'next');
}
function miTools(list) {
  return h('div', { class: 'tk-mitools' }, list);
}
function miWhole(at) {
  var m = at.m,
    left = at.qs.filter(miOpen).length,
    parked = at.qs.filter(function (q) {
      return q.state === 'parked';
    }).length;
  return [
    miHead('The whole picture'),
    m.goal ? h('div', { class: 'tk-migoal' }, h('b', { text: 'Goal' }), h('span', { text: m.goal })) : null,
    left || !at.qs.length
      ? null
      : h(
          'div',
          { class: 'tk-midone' },
          h('b', { text: parked ? 'Only parked questions are left' : 'Nothing needs you' }),
          h('span', {
            text: parked
              ? parked + ' parked. Bring them back when you are ready.'
              : 'Every question in this mission is answered.',
          }),
          parked
            ? tbtn(
                'Bring them back',
                'secondary',
                guard(function () {
                  return miUnpark(m);
                }),
                'tkMiBack',
              )
            : null,
        ),
    m.parts.length
      ? null
      : h('p', { class: 'tk-mimute', text: 'Split the goal into a few parts. Each part holds questions.' }),
    m.parts.length ? null : miTools([miAskBtn('plan', 'Let Claude suggest a plan', 'primary')]),
    m.parts.map(function (p) {
      return miCard(m, p);
    }),
    miIfs(m),
    MI.sc ? null : miTools([
      m.parts.length ? miAskBtn('plan', 'Let Claude suggest more') : null,
      tbtn('Add a part', m.parts.length || S.sample ? 'quiet' : 'primary', function () {
        miPartForm(m);
      }),
      tbtn('Change', 'quiet', function () {
        miMissionForm(m);
      }),
      tbtn(
        'Delete mission',
        'quiet',
        guard(function () {
          return miDrop(m);
        }),
      ),
      tbtn('What Claude may read', 'quiet', mayList),
      miCanPick() ? tbtn('Which AI helps', 'quiet', miWhoList) : null,
    ]),
  ];
}
function miPartView(at) {
  var m = at.m,
    p = m.parts.find(function (x) {
      return x.id === MI.part;
    }),
    qs = miOf(m, p.id);
  return [
    h('p', { class: 'tk-miwhere', text: 'One part of the mission' }),
    miHead(p.name),
    p.about ? h('p', { class: 'tk-miwhy', text: p.about }) : null,
    qs.map(function (q) {
      var st = { done: '', park: 'Parked', now: 'You are here', '': 'Waiting' }[miState(q)];
      return h(
        'button',
        {
          type: 'button',
          class: 'tk-mirow',
          'data-q': q.id,
          onclick: function () {
            miAt({ q: q.id, lv: 2 }, 'in');
          },
        },
        miDot(q),
        h('span', null, h('b', { text: q.text }), h('span', { class: 'tk-mimute', text: miAnswer(q) || st })),
      );
    }),
    MI.sc ? null : miTools([
      miAskBtn('questions', 'Let Claude suggest questions'),
      tbtn('Add a question', qs.length ? 'quiet' : 'primary', function () {
        miQuestionForm(m, p.id);
      }),
      tbtn('Change', 'quiet', function () {
        miPartForm(m, p);
      }),
      tbtn(
        'Delete part',
        'quiet',
        guard(function () {
          return miDropPart(m, p);
        }),
      ),
    ]),
  ];
}
function miYours() {
  return MI.sc ? 'In this what if' : 'Your answer';
}
function miOption(m, q, o) {
  var was = q.state === 'answered' && q.pick === o.id,
    rec = q.state !== 'answered' && q.sug === o.id,
    real = MI.sc && recNow('missions', q.id).pick === o.id;
  return h(
    'div',
    { class: 'tk-miopt' + (was ? ' was' : rec ? ' rec' : '') },
    h(
      'button',
      {
        type: 'button',
        'data-opt': o.id,
        onclick: guard(function () {
          return miChoose(m, q, o);
        }),
      },
      was || rec ? h('small', { text: was ? miYours() : 'Suggested' }) : null,
      h('b', { text: o.name }),
      o.says ? h('span', { text: o.says }) : null,
      real && !was ? h('span', { text: 'Your real answer' }) : null,
    ),
    miNoteShow(q, 'choice', o.id),
  );
}
function miOwn(q) {
  var own = q.state === 'answered' && !q.pick;
  return h(
    'div',
    { class: 'tk-miopt else' + (own ? ' was' : '') },
    h(
      'button',
      { type: 'button', id: 'tkMiElse', onclick: miDiscuss },
      own ? h('small', { text: miYours() }) : null,
      h('b', { text: own ? miAnswer(q) : arr(q.opts).length ? 'Something else' : 'Answer' }),
      own ? null : h('span', { text: 'In your own words, or with a picture, voice, file or drawing.' }),
    ),
  );
}
function miQuestion(at) {
  var m = at.m,
    q = at.q,
    list = miOf(m, q.part),
    part = m.parts.find(function (p) {
      return p.id === q.part;
    }),
    mine = MI.sc ? null : miNoteShow(q, 'answer');
  return [
    h('p', { class: 'tk-miwhere', text: part.name + ', question ' + (list.indexOf(q) + 1) + ' of ' + list.length }),
    miHead(q.text),
    q.why ? h('p', { class: 'tk-miwhy', text: q.why }) : null,
    miNoteShow(q, 'ask'),
    h(
      'div',
      { class: 'tk-miopts' },
      arr(q.opts).map(function (o) {
        return miOption(m, q, o);
      }),
      miOwn(q),
    ),
    mine
      ? h(
          'section',
          { class: 'tk-mimine' },
          h('h3', { text: 'What you added' }),
          mine,
          miTools([
            q.state === 'answered'
              ? null
              : tbtn(
                  'Use as my answer',
                  'primary',
                  guard(function () {
                    return miSay(m, q, '');
                  }),
                  'tkMiUseNote',
                ),
            miNoteBtn(q, 'answer'),
          ]),
        )
      : null,
    q.who && q.sug
      ? h('p', { class: 'tk-mifrom', text: ['Suggested by ' + q.who + '.', q.sure, q.from].filter(Boolean).join(' ') })
      : null,
  ];
}
function miDetail(at) {
  var m = at.m,
    q = at.q,
    known = arr(q.known);
  return [
    h('p', { class: 'tk-miwhere', text: 'Behind the question' }),
    miHead(q.text),
    miAnswer(q) ? h('p', { class: 'tk-miwhy', text: miYours() + ': ' + miAnswer(q) }) : null,
    arr(q.opts).length ? h('h3', { text: 'What if you choose' }) : null,
    h(
      'div',
      { class: 'tk-miif' },
      arr(q.opts).map(function (o) {
        return h(
          'div',
          { 'data-if': o.id },
          h('b', { text: o.name }),
          o.good ? h('p', { text: o.good }) : null,
          o.risk ? h('p', { class: 'tk-mimute', text: 'But: ' + o.risk }) : null,
          miNoteShow(q, 'choice', o.id),
          MI.sc ? null : miTools([
            h('button', {
              type: 'button',
              class: 'tk-btn tk-quiet',
              'aria-label': 'Say more: ' + o.name,
              text: 'Say more',
              onclick: function () {
                miChoiceForm(q, o);
              },
            }),
            h('button', {
              type: 'button',
              class: 'tk-btn tk-quiet',
              'aria-label': 'Try it: ' + o.name,
              text: 'Try it',
              onclick: guard(function () {
                return miTry(m, q, o);
              }),
            }),
            miNoteBtn(q, 'choice', o.id, o.name),
          ]),
        );
      }),
    ),
    h('h3', { text: 'What we know' }),
    known.length
      ? h(
          'ul',
          { class: 'tk-miknown' },
          known.map(miFact),
        )
      : h('p', { class: 'tk-mimute', text: 'Nothing is noted yet.' }),
    miNoteShow(q, 'ask'),
    miAgainst(m, q),
    miPrivSays(q),
    MI.sc ? null : miTools([
      miNoteBtn(q, 'ask'),
      miChallengeBtn(q),
      miAskBtn('choices', 'Let Claude suggest choices'),
      miAskBtn('facts', 'Look it up on the web'),
      tbtn('Change question', 'quiet', function () {
        miQuestionForm(m, q.part, q);
      }),
      tbtn(
        'Delete question',
        'quiet',
        guard(function () {
          return miDropQuestion(m, q);
        }),
      ),
    ]),
  ];
}
function miNone() {
  return h(
    'div',
    { class: 'tk-mi' },
    h(
      'section',
      { class: 'tk-homecard tk-welcome' },
      h('h2', { text: 'Plan it one question at a time' }),
      h('p', {
        text: 'A mission holds a goal, its parts and the questions you decide. Zoom out for the whole picture.',
      }),
      tbtn(
        'Start a mission',
        'primary',
        function () {
          miMissionForm();
        },
        'tkMiStart',
      ),
    ),
  );
}
function miView() {
  if (!S.loaded.mis) return h('p', { class: 'tk-homewait', role: 'status', text: 'Opening the mission…' });
  var at = miNow();
  if (!at) return miNone();
  var how = MI.how,
    left = at.qs.filter(miOpen).length;
  MI.how = '';
  return h(
    'div',
    { class: 'tk-mi', 'data-lv': MI.lv },
    h(
      'nav',
      { class: 'tk-mimap', 'aria-label': 'The whole mission' },
      h('h3', { text: 'The whole mission' }),
      at.m.parts.map(function (p) {
        return miCard(at.m, p);
      }),
    ),
    h(
      'div',
      { class: 'tk-mimain' + (how ? ' tk-mi' + how : '') },
      at.qs.length
        ? h('p', {
            class: 'tk-mileft',
            text: left ? left + (left === 1 ? ' question' : ' questions') + ' left' : 'No question waits',
          })
        : null,
      miScBar(at.m),
      miWaits(at.m),
      (MI.show && miMine(at.m) ? miDraftView : MI.big ? miPicView : [miWhole, miPartView, miQuestion, miDetail][MI.lv])(at),
    ),
    miBar(at),
  );
}
