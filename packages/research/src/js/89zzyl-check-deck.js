/* ---------- The Check page: what is left to answer, one card at a time (spec/58). ----------
   The cards are worked out from the workspace each time, so nothing about them is stored. CK holds only this visit. It
   knows where the person is, what they chose to leave open, and what they answered, so that they can go back to it. */
var CK = {};

function ckReset() {
  CK = { ws: T ? T.id : '', at: '', was: '', idx: 0, left: {}, held: {}, before: {}, found: {}, edit: null, peek: '' };
}
function ckMany(n, word) {
  return n + ' ' + word + (n === 1 ? '' : 's');
}

/* An item that stops the workspace from being shared until it is confirmed. The same two rules as checks() (04). */
function ckNeeds(i) {
  if ((i.status || 'not checked') === 'not checked') return i.impact === 'High';
  return (
    i.status === 'official' && (!i.owner || !i.version || !i.asOf || !/^https:\/\//.test(i.url || '') || !i.verifiedAt)
  );
}
function ckByAge(a, b) {
  return (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id));
}
function ckQuestions() {
  return Q.filter(function (q) {
    return q.state !== 'answered' || CK.held[q.id];
  })
    .sort(ckByAge)
    .map(function (q) {
      var busy = ckSearching(q.id);
      return {
        id: 'q:' + q.id,
        kind: 'q',
        step: 1,
        rec: q,
        busy: busy,
        open: q.state !== 'answered' && !busy && !CK.left[q.id],
      };
    });
}
/* The facts that must be confirmed come first. The rest of what is not checked follows, and is optional. */
function ckFacts() {
  var need = [],
    more = [];
  I.slice()
    .sort(ckByAge)
    .forEach(function (i) {
      var must = ckNeeds(i),
        open = must || (i.status || 'not checked') === 'not checked',
        group = open ? (must ? 'need' : 'more') : CK.held[i.id];
      if (!group) return;
      (group === 'need' ? need : more).push({ id: 'f:' + i.id, kind: 'f', step: 2, group: group, rec: i, open: open });
    });
  return { need: need, more: more };
}
/* A check of the whole workspace is a card only while it fails. */
function ckFailing(cs, ids, step) {
  return cs
    .filter(function (c) {
      return ids.indexOf(c.id) >= 0 && !c.ok;
    })
    .map(function (c) {
      return { id: 'k:' + c.id, kind: 'k', step: step, group: 'need', rec: c, open: true };
    });
}
/* Every card, in order. cs: the answers of checks(). */
function ckDeck(cs) {
  var f = ckFacts(),
    lr = newestReview(),
    run = REVIEWING[T.id] || {},
    stale = !cs.find(function (c) {
      return c.id === 'rev';
    }).ok;
  return [].concat(
    ckQuestions(),
    ckFailing(cs, ['cap'], 1),
    f.need,
    ckFailing(cs, ['asof', 'ord', 'orph'], 2),
    f.more,
    [{ id: 'c', kind: 'c', step: 3, rec: lr, busy: !!run.busy, fail: run.fail, open: stale && !run.busy }],
    ((lr && lr.findings) || []).map(function (x, i) {
      return {
        id: 'g:' + lr.id + '.' + i,
        kind: 'g',
        step: 3,
        rec: x,
        rv: lr,
        n: i,
        open: (x.state || 'open') === 'open',
      };
    }),
    [{ id: 'e', kind: 'e', step: 0, open: false }],
  );
}

/* ---------- moving on ---------- */
/* What has to be done, in the order that saves work. A fact confirmed after a challenge calls for a new one, and so does
   mending what the last challenge found. */
function ckLeft(deck) {
  var of = function (test) {
    return deck.filter(function (c) {
      return c.open && test(c);
    });
  };
  return of(function (c) {
    return c.group === 'need';
  }).concat(
    of(function (c) {
      return c.kind === 'g';
    }),
    of(function (c) {
      return c.kind === 'c';
    }),
  );
}
/* Where the page opens: on the open questions the first time, and after a challenge on what still has to be done. */
function ckStart(deck) {
  var q = deck.find(function (c) {
    return c.kind === 'q' && c.open;
  });
  return (q && !newestReview() ? q : ckLeft(deck)[0] || deck[deck.length - 1]).id;
}
/* After an answer: the next open card of the same sort, going round to the ones passed over, then what must be done.
   at: where to look from. The card itself may be gone, once nothing is left to do about it. */
function ckNext(deck, from, at) {
  var same = deck
    .slice(at)
    .concat(deck.slice(0, at))
    .find(function (c) {
      return c.open && c.kind === from.kind && c.group === from.group;
    });
  return (same || ckLeft(deck)[0] || deck[deck.length - 1]).id;
}
function ckMove(id) {
  CK.at = id;
  CK.was = '';
  CK.peek = '';
  CK.edit = null;
}
/* The card to show. It moves on by itself once the card that was open has its answer, however that answer was given. */
function ckSettle(deck) {
  var here = function () {
    return deck.find(function (c) {
      return c.id === CK.at;
    });
  };
  var c = here(),
    was = CK.card;
  if (!CK.at) ckMove(ckStart(deck));
  else if (!c) ckMove(ckNext(deck, was, CK.idx));
  else if (CK.was === c.id && !c.open && !(c.kind === 'c' && c.busy) && !CK.edit && !CK.peek)
    ckMove(ckNext(deck, c, deck.indexOf(c) + 1));
  c = here();
  CK.card = c;
  CK.idx = deck.indexOf(c);
  if (c.open) CK.was = c.id;
  return c;
}

/* ---------- the answer at the top ---------- */
var CK_FIX = {
  cap: 'close some questions',
  asof: 'set the as-of date',
  ord: 'reword a link',
  orph: 'repair a link',
};
function ckVerdict(deck) {
  var wait = gateWait();
  if (wait) return { title: 'No answer yet', sub: wait.text, wait: true, reload: wait.lasting };
  var n = { f: 0, g: 0 },
    left = ckLeft(deck),
    todo = [];
  left.forEach(function (c) {
    if (c.kind in n) n[c.kind]++;
  });
  if (n.f) todo.push('confirm ' + ckMany(n.f, 'fact'));
  left.forEach(function (c) {
    if (c.kind === 'k') todo.push(CK_FIX[c.rec.id]);
  });
  var ch = deck.find(function (c) {
    return c.kind === 'c';
  });
  if (n.g) todo.push('answer ' + ckMany(n.g, 'finding'));
  if (ch.busy) todo.push('wait for the challenge');
  else if (ch.open) todo.push(ch.rec ? 'challenge it again' : 'challenge it');
  if (!todo.length)
    return { title: 'Ready to share', sub: 'Every check passes, and nothing has changed since.', ready: true };
  return { title: 'Not ready to share yet', sub: 'Left: ' + todo.join(', ') + '.' };
}
/* The three steps, each with its state in a few words. */
function ckSteps(deck) {
  var of = function (step, test) {
    return deck.filter(function (c) {
      return c.step === step && test(c);
    }).length;
  };
  var open = function (c) {
      return c.open;
    },
    must = function (c) {
      return c.open && c.group === 'need';
    };
  var q = of(1, open),
    busy = of(1, function (c) {
      return c.busy;
    }),
    f = of(2, must),
    more = of(2, open) - f,
    g = of(3, function (c) {
      return c.kind === 'g' && c.open;
    }),
    ch = deck.find(function (c) {
      return c.kind === 'c';
    });
  return [
    {
      n: 1,
      name: 'Fill the gaps',
      done: !q && !busy,
      state: busy ? 'Searching ' + busy : of(1, must) ? 'Too many open' : q ? q + ' open, optional' : 'Done',
    },
    { n: 2, name: 'Confirm facts', done: !f, state: f ? f + ' to do' : more ? more + ' optional' : 'Done' },
    {
      n: 3,
      name: 'Challenge it',
      done: !ch.busy && !ch.open && !g,
      state: ch.busy
        ? 'Running\u2026'
        : ch.open
          ? ch.rec
            ? 'Out of date'
            : 'Not done yet'
          : g
            ? g + ' to answer'
            : 'Done',
    },
  ];
}
