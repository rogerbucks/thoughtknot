/* Missions (spec/65), part 11: a challenge. It argues against an answer, so a big decision is tested before it is used.
   The points are a draft, as every suggestion. Those the person keeps stand behind the question, with the answer they are
   about. The answer itself never changes here. */
MI_JOBS.challenge =
  'Argue against the answer named in "answer" to the question named in "question", as a fair and well-informed critic. ' +
  'Give 1 to 4 points that would really change a careful person\'s mind, the strongest first. Leave out what the ' +
  'person already knows from the choice\'s own risk. When nothing strong speaks against it, give no points and say so. ' +
  'Return ONLY JSON: {"say":"your verdict, at most 25 words","instead":"the name of a listed choice you would pick ' +
  'instead, or empty","points":[{"against":"at most 25 words","because":"at most 30 words","settle":"what would settle ' +
  'it, at most 15 words"}]}\n';
MI_MORE.challenge = {
  one: 'point',
  none: 'Nothing strong was found against it.',
  rows: function (m, job, d) {
    return arr(d.points)
      .slice(0, 4)
      .map(function (x) {
        var why = trunc(str(x && x.because).trim(), 1000),
          settle = trunc(str(x && x.settle).trim(), 500);
        return {
          on: true,
          text: trunc(str(x && x.against).trim(), 500),
          why: [why, settle ? 'To settle it: ' + settle : ''].filter(Boolean).join(' '),
        };
      })
      .filter(function (r) {
        return r.text;
      });
  },
  /* the verdict, and the choice it would rather see when that choice is there */
  say: function (job, d) {
    var o = arr(job.q.opts).find(function (x) {
      return x.name === str(d.instead).trim() && x.name !== job.of;
    });
    return [str(d.say).trim(), o ? 'It would pick “' + o.name + '” instead.' : ''].filter(Boolean).join(' ');
  },
  take: function (m, d, rows) {
    var q = recNow('missions', d.q);
    if (!q) throw new Error('That question is not here any more.');
    var add_ = rows.map(function (r) {
      return Object.assign({ of: d.of, text: r.text, why: r.why, who: d.who }, miPriv(d));
    });
    return [opUpd('missions', q, { against: arr(q.against).concat(add_).slice(-24) })];
  },
  then: function () {
    miAt({ lv: 3 }, 'out');
  },
};
/* the answer to argue against: the person's own, or the suggested one while the question is open */
function miClaim(q) {
  var o =
    q.state !== 'answered' &&
    arr(q.opts).find(function (x) {
      return x.id === q.sug;
    });
  return trunc(o ? o.name : q.state === 'answered' && (q.pick || q.own) ? miAnswer(q) : '', 1000);
}
function miChallengeBtn(q) {
  if (!miClaim(q)) return null;
  return miAskBtn('challenge', q.state === 'answered' ? 'Challenge my answer' : 'Challenge the suggestion');
}
/* What was kept, for the answer in view. Points about an earlier answer stay, and say which one they are about. */
function miAgainst(m, q) {
  var list = arr(q.against),
    now_ = miClaim(q);
  if (!list.length) return null;
  return h(
    'section',
    { class: 'tk-miagainst' },
    h('h3', { text: 'What speaks against it' }),
    h(
      'ul',
      { class: 'tk-miknown' },
      list.map(function (x) {
        return h(
          'li',
          null,
          h('b', { text: x.text }),
          x.why ? ' ' + x.why : null,
          h('span', {
            class: 'tk-mimute',
            text: ' ' + (x.of === now_ ? '' : 'About “' + trunc(x.of, 80) + '”. ') + 'From ' + x.who + ', not checked.',
          }),
        );
      }),
    ),
    MI.sc
      ? null
      : tbtn(
          'Clear these points',
          'quiet',
          guard(function () {
            return miRun([opUpd('missions', q, { against: [] })], 'Clear the points against it');
          }),
        ),
  );
}
