/* ---------- "Ready to share?" stays true to the data (spec/03, section 9) ---------- */
/* The checks in 04-derived ask two questions here. Can they answer at all? Has anything changed since the review? */

/* ---------- can the checks answer? ---------- */
var CHECK_READS = {
  topics: 'workspaces',
  items: 'items',
  rels: 'relationships',
  qs: 'questions',
  els: 'notes',
  decs: 'decisions',
  revs: 'reviews',
};
/* Null when every record the checks read is here and updating. Otherwise a label and the reason, because a check over
   part of the data can pass by mistake. lasting: it will not clear by itself in a moment, as start-up does. */
function gateWait() {
  if (!T) return null;
  var shared =
      T._home === 's' ||
      (SH.s.topics || []).some(function (t) {
        return t.id === T.id;
      }),
    keys = Object.keys(CHECK_READS),
    names = function (ks) {
      return ks
        .map(function (k) {
          return CHECK_READS[k];
        })
        .join(', ');
    },
    bad = keys.filter(function (k) {
      return (S.storeErr || {})[k];
    }),
    late = keys.filter(function (k) {
      return !S.loaded[k] || (shared && !SH.s[k]);
    }),
    still = keys.filter(function (k) {
      return SH.still[COLL[k]] || (shared && SH.still['shared ' + COLL[k]]);
    });
  if (bad.length)
    return {
      label: 'Cannot check yet',
      text: 'Your ' + names(bad) + ' could not be read, so this cannot be checked. Reload to try again.',
      lasting: true,
    };
  if (late.length)
    return {
      label: 'Checking\u2026',
      text: 'Still loading your ' + names(late) + '. The checks run when they are here.',
      lasting: !!S.slow,
    };
  if (still.length)
    return {
      label: 'Cannot check now',
      text: 'Your ' + names(still) + ' stopped updating on this page. Reload to check the latest.',
      lasting: true,
    };
  return null;
}
/* how many things to fix, for a badge: none while the checks cannot answer */
function gateCount() {
  return T ? gate().fails.length : 0;
}
/* The as-of date goes stale while a tab just stays open, so the page draws again at that moment. A timer holds at most
   24 days, so a later moment is reached in steps. */
var FRESH_TIMER = 0;
function freshTimer() {
  clearTimeout(FRESH_TIMER);
  var left = T && T.asOf ? Date.parse(T.asOf) + FRESH_DAYS * 864e5 - now() : -1;
  if (left >= 0) FRESH_TIMER = setTimeout(render, Math.min(left + 1000, 20 * 864e5));
}

/* ---------- has anything changed since the review? ---------- */
/* A review saves a short mark of each record it read. A record counts as changed when its mark differs, and as deleted
   when it is gone. So an Undo or a restore makes the review current again, and a change made during the review counts.
   These fields are left out: where a thing sits, how it looks, and the app's own notes about it. A new field counts
   until it is listed here, so the check errs towards asking for a review. */
var SAW_SKIP = {};
(
  'id _home rev updatedAt createdAt restoredAt uid by sharedBy sharedAt shareOk vault zSent copyOf ' +
  'x y w h z minW minH container members layoutBoxes hl hlc tc shape flow'
)
  .split(' ')
  .forEach(function (k) {
    SAW_SKIP[k] = 1;
  });
/* cyrb53, a 53-bit hash: two different texts all but never share a mark */
function sawHash(s) {
  var a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
/* a record is a new object each time it is read from the store, so its mark is worked out once */
var SAW_MARKS = new WeakMap();
function sawMark(o) {
  var m = SAW_MARKS.get(o);
  if (m) return m;
  var kept = {};
  Object.keys(o).forEach(function (k) {
    if (!SAW_SKIP[k] && !provEmpty(o[k])) kept[k] = o[k];
  });
  m = sawHash(JSON.stringify(bkSort(kept)));
  SAW_MARKS.set(o, m);
  return m;
}
/* The records a review covers. Left out: drawings, which it cannot read, and plans and comments, which are the work a
   review leads to. Answers to suggestions are left out too, as the review is not given them as decisions. */
function sawRecords() {
  return I.concat(
    R,
    Q,
    EL.filter(function (e) {
      return e.type !== 'ink';
    }),
    decsHere().filter(function (d) {
      return !isAnswered(d);
    }),
  );
}
function sawNow() {
  var m = { workspace: sawHash(JSON.stringify(bkSort({ name: T.name || '', w5: T.w5 || {} }))) };
  sawRecords().forEach(function (o) {
    m[o.id] = sawMark(o);
  });
  return m;
}
/* saved as a few long texts, "id:mark id:mark", because a record may hold neither thousands of fields nor one huge text */
function sawPack(m) {
  var out = [''];
  Object.keys(m).forEach(function (id) {
    var x = id + ':' + m[id] + ' ';
    if (out[out.length - 1].length + x.length > 15000) out.push('');
    out[out.length - 1] += x;
  });
  return out;
}
function sawUnpack(list) {
  var m = {};
  list
    .join('')
    .split(' ')
    .forEach(function (x) {
      var i = x.lastIndexOf(':');
      if (i > 0) m[x.slice(0, i)] = x.slice(i + 1);
    });
  return m;
}
/* '' when the review still covers everything, or what changed since, in words */
function sinceReview(r) {
  if (!Array.isArray(r.saw)) return (r.ts || 0) >= lastChange() ? '' : 'Something changed after the last review.';
  var was = sawUnpack(r.saw),
    is = sawNow(),
    n = { changed: 0, added: 0, deleted: 0 };
  Object.keys(is).forEach(function (id) {
    if (!(id in was)) n.added++;
    else if (was[id] !== is[id]) n.changed++;
  });
  Object.keys(was).forEach(function (id) {
    if (!(id in is)) n.deleted++;
  });
  var said = Object.keys(n)
    .filter(function (k) {
      return n[k];
    })
    .map(function (k) {
      return n[k] + ' ' + k;
    });
  return said.length ? 'Since the last review: ' + said.join(', ') + '.' : '';
}
