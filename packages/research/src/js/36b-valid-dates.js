/* ---------- when a fact is true (spec/02, spec/03) ---------- */

/* A fact may hold for a time only. A rule is in force from one date, a price until another. validFrom and validTo say so.
   Both are optional ISO dates, and both days count. They say when it is true, not when it is planned: that is start and
   due. A fact out of its time stays where it is, with a mark. */
function validState(o) {
  /* most records have no dates, and tables ask for every row */
  if (!o || !(o.validFrom || o.validTo)) return '';
  var t = today();
  if (isoOk(o.validTo) && o.validTo < t) return 'ended';
  if (isoOk(o.validFrom) && o.validFrom > t) return 'not yet valid';
  return isoOk(o.validFrom) || isoOk(o.validTo) ? 'valid now' : '';
}
function validSay(o) {
  var a = o && isoOk(o.validFrom) ? dayLabel(o.validFrom) : '',
    b = o && isoOk(o.validTo) ? dayLabel(o.validTo) : '';
  return a && b ? 'Valid ' + a + ' to ' + b : a ? 'Valid from ' + a : b ? 'Valid to ' + b : '';
}
function validPill(o) {
  var st = validState(o);
  if (!st) return null;
  var text =
    st === 'ended'
      ? 'Ended ' + dayLabel(o.validTo)
      : st === 'not yet valid'
        ? 'Starts ' + dayLabel(o.validFrom)
        : validSay(o);
  return h('span', { class: 'pill ' + (st === 'valid now' ? 'neu' : 'todo'), title: validSay(o), text: text });
}
/* for Claude and other readers: nothing when no date is set */
function validOut(o) {
  var out = {},
    st = validState(o);
  if (!st) return out;
  if (isoOk(o.validFrom)) out.validFrom = o.validFrom;
  if (isoOk(o.validTo)) out.validTo = o.validTo;
  out.validity = st;
  return out;
}
function validFields(o) {
  return [
    {
      id: 'validFrom',
      label: 'True from',
      type: 'date',
      value: o && isoOk(o.validFrom) ? o.validFrom : '',
    },
    {
      id: 'validTo',
      label: 'True until',
      type: 'date',
      value: o && isoOk(o.validTo) ? o.validTo : '',
      hint: 'Optional. When the fact itself holds, such as a rule in force. The last day counts.',
    },
  ];
}
function validCheck(v) {
  [v.validFrom, v.validTo].forEach(function (d) {
    if (d && !isoOk(d)) throw new Error('Write a date as 2026-12-31.');
  });
  if (v.validFrom && v.validTo && v.validFrom > v.validTo) throw new Error('True from is after true until.');
}
/* what a tool or an import gives: dates as text, or nothing */
function validRead(a) {
  var v = { validFrom: str(a && a.validFrom).trim(), validTo: str(a && a.validTo).trim() },
    out = {};
  validCheck(v);
  if (v.validFrom) out.validFrom = v.validFrom;
  if (v.validTo) out.validTo = v.validTo;
  return out;
}
/* every save is checked, whoever makes it; a change to one date is checked against the other as stored */
gw.guard(function (w) {
  var o = w.data;
  if ((w.c !== 'items' && w.c !== 'relations') || !o || !('validFrom' in o || 'validTo' in o)) return;
  try {
    validCheck(Object.assign({}, w.kind === 'put' ? null : recNow(w.c, w.id), o));
  } catch (e) {
    throw IntegrityError(e.message);
  }
});
CHAT_PRE +=
  ' A record may carry validFrom, validTo and validity: when validity is "ended" or "not yet valid", say so and never give it as true today.';
