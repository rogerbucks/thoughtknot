/* ---------- what the review reads (spec/03) ----------
   The review once saw only items, relationships and questions. So it reported gaps that were already recorded. It now
   also reads the decisions, the plans, the theses and assumptions, and the links between notes. Chat and the canvas watch keep the shorter boardJson. */
var REVIEW_CAPS = { decisions: 60, plans: 150, claims: 80, links: 200 };

// A list cut to its cap says how many it left out, so the reviewer never takes a cut list for the whole.
function reviewCut(list, cap) {
  return list.length > cap ? { shown: list.slice(0, cap), leftOut: list.length - cap } : { shown: list, leftOut: 0 };
}
// Answers to suggestions go to the reviewer apart, without the ones about held items (18c).
function reviewDecisions() {
  var own = decsHere().filter(function (d) {
    return !isAnswered(d);
  });
  return own.map(function (d) {
    var picked = d.status === 'open' || d.chosen == null ? null : (d.options || [])[d.chosen];
    return {
      question: d.question,
      status: d.status,
      context: trunc(d.context || '', 400),
      options: (d.options || []).map(function (o) {
        return { text: o.text, for: o.pro || '', against: o.con || '' };
      }),
      chosen: picked ? picked.text : '',
      why: trunc(d.why || '', 400),
      effects: trunc(d.effects || '', 400),
      decidedAt: d.decidedAt || '',
      proposedByClaude: d.by === 'claude',
    };
  });
}
// Open actions first, highest priority first, so a cut list keeps what matters most.
function reviewPlans() {
  return P.slice()
    .sort(function (a, b) {
      return planOpen(b) - planOpen(a) || PRI[a.pri] - PRI[b.pri] || (a.createdAt || 0) - (b.createdAt || 0);
    })
    .map(function (r) {
      return {
        action: trunc(r.action || '', 300),
        priority: r.pri || '',
        why: trunc(r.why || '', 300),
        where: whereText(r),
        owner: r.owner || '',
        when: r.when || '',
        start: r.start || '',
        due: r.due || '',
        status: planOpen(r) ? r.status || 'Open' : 'Done',
      };
    });
}
// A link's end is named by what it is: an item's name, or a note's own words.
function reviewEnd(id) {
  var e = EL.find(function (x) {
    return x.id === id;
  });
  return e && e.type === 'note' ? 'Note "' + trunc(e.text || '', 120) + '"' : elLabel(id);
}
function reviewLinks() {
  return EL.filter(function (e) {
    return e.type === 'link';
  }).map(function (l) {
    return {
      from: reviewEnd(l.from),
      to: reviewEnd(l.to),
      label: l.label || '',
      on: cName(l.container || 'main'),
    };
  });
}
function reviewJson() {
  var o = JSON.parse(boardJson()),
    left = {},
    add = function (key, list) {
      var c = reviewCut(list, REVIEW_CAPS[key]);
      if (c.leftOut) left[key] = c.leftOut;
      return c.shown;
    };
  o.decisions = add('decisions', reviewDecisions());
  o.plans = add('plans', reviewPlans());
  o.claims = add('claims', reasoningJson());
  o.board.links = add('links', reviewLinks());
  if (Object.keys(left).length) o.leftOut = left;
  return JSON.stringify(o);
}
var REVIEW_READS =
  'The JSON holds the whole workspace: items, relationships, questions, decisions, plans (the backlog), claims and the links between notes. ' +
  'Before you report something as missing, look for it in all of these. A gap that already has an open plan is known: raise it only if the plan does not cover it. ' +
  'leftOut counts records too many to show, so never call one of those lists incomplete.';
