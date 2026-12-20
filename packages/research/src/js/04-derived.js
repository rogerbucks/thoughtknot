/* ---------- derived data ---------- */
function pill(st) {
  var m = { official: ['ok', 'Official'], 'my link': ['link', 'My link'], 'not checked': ['todo', 'Not checked'] }[
    st || 'not checked'
  ] || ['todo', 'Not checked'];
  return h('span', { class: 'pill ' + m[0], text: m[1] });
}
function stats() {
  var off = I.filter(function (i) {
      return i.status === 'official';
    }).length,
    lk = I.filter(function (i) {
      return i.status === 'my link';
    }).length;
  return { y: I.length, off: off, lk: lk, x: off + lk, nc: I.length - off - lk };
}
function countLine() {
  var st = stats();
  return 'Checked ' + st.x + ' of ' + st.y + ' items, ' + st.nc + ' not checked';
}
function itemById(id) {
  return I.find(function (i) {
    return i.id === id;
  });
}
function openQs() {
  return Q.filter(function (q) {
    return q.state !== 'answered';
  });
}
function lastChange() {
  var m = 0;
  I.concat(R, Q).forEach(function (o) {
    if ((o.updatedAt || 0) > m) m = o.updatedAt;
  });
  return m;
}
function lastReview() {
  var m = 0;
  RV.forEach(function (r) {
    if ((r.ts || 0) > m) m = r.ts;
  });
  return m;
}
function nameCode(i) {
  return i.name + (i.code ? ' (' + i.code + ')' : '');
}
function checks() {
  var out = [],
    st = stats();
  var hi = I.filter(function (i) {
    return i.impact === 'High' && (i.status || 'not checked') === 'not checked';
  });
  out.push({
    id: 'hi',
    block: true,
    rule: '2, 20',
    view: 'data',
    ok: !hi.length,
    title: 'No High-impact item is still not checked',
    detail: hi.length ? hi.map(nameCode).slice(0, 5).join('; ') : 'All High-impact items have been checked.',
  });
  var inc = I.filter(function (i) {
    return (
      i.status === 'official' &&
      (!i.owner || !i.version || !i.asOf || !/^https:\/\//.test(i.url || '') || !i.verifiedAt)
    );
  });
  out.push({
    id: 'inc',
    block: true,
    rule: '3, 20',
    view: 'data',
    ok: !inc.length,
    title: 'Every official item names its owner, version, date and source',
    detail: inc.length ? inc.map(nameCode).slice(0, 5).join('; ') : 'Complete.',
  });
  var age = T && T.asOf ? ageDays(T.asOf) : null;
  out.push({
    id: 'asof',
    block: true,
    rule: '4',
    view: 'overview',
    ok: age != null && age <= FRESH_DAYS,
    title: 'As-of date is set and under ' + FRESH_DAYS + ' days old',
    detail: age == null ? 'No as-of date yet.' : 'As of ' + T.asOf + ' (' + Math.floor(age) + ' days ago).',
  });
  var oq = openQs().length;
  out.push({
    id: 'cap',
    block: true,
    rule: '19',
    view: 'research',
    ok: oq <= CAP,
    title: 'Open questions at or under ' + CAP,
    detail: oq + ' open.',
  });
  var ord = R.filter(function (r) {
    return ORDER_WORDS.test(r.label || '');
  });
  out.push({
    id: 'ord',
    block: true,
    rule: '8',
    view: 'map',
    ok: !ord.length,
    title: 'No relationship label implies an order',
    detail: ord.length
      ? ord
          .map(function (r) {
            return '"' + r.label + '"';
          })
          .join(', ')
      : 'None found.',
  });
  var orph = R.filter(function (r) {
    return !itemById(r.from) || !itemById(r.to);
  });
  out.push({
    id: 'orph',
    block: true,
    rule: '9',
    view: 'map',
    ok: !orph.length,
    title: 'Every relationship connects two existing items',
    detail: orph.length ? orph.length + ' broken.' : 'None broken.',
  });
  var lr = lastReview(),
    lc = lastChange();
  out.push({
    id: 'rev',
    block: true,
    rule: '18',
    view: 'review',
    ok: lr > 0 && lr >= lc,
    title: 'A review is newer than the last change',
    detail: lr
      ? lr >= lc
        ? 'Reviewed ' + new Date(lr).toLocaleDateString()
        : 'Items changed after the last review.'
      : 'No review yet.',
  });
  var codey = I.filter(function (i) {
    return /^[A-Z]{2,}[.\-:][A-Z0-9.\-:]+$/.test(i.name || '');
  });
  out.push({
    id: 'code',
    block: false,
    rule: '6',
    view: 'data',
    ok: !codey.length,
    title: 'Names come first, codes in brackets after',
    detail: codey.length
      ? codey
          .map(function (i) {
            return i.name;
          })
          .slice(0, 5)
          .join(', ') + ' look like codes.'
      : 'None look like codes.',
  });
  var seen = {},
    dup = [];
  I.forEach(function (i) {
    var k = i.kind + '|' + (i.name || '').toLowerCase();
    if (seen[k]) dup.push(i.name);
    seen[k] = 1;
  });
  out.push({
    id: 'dup',
    block: false,
    rule: '4',
    view: 'data',
    ok: !dup.length,
    title: 'One fact lives in one place: no duplicate names',
    detail: dup.length ? dup.slice(0, 5).join(', ') : 'No duplicates.',
  });
  return out;
}
function gate() {
  var c = checks().filter(function (x) {
    return x.block && !x.ok;
  });
  return { ready: !c.length, fails: c };
}
/* version label: never doubles a leading v ("v4" stays "v4") */
function ver(v) {
  v = String(v == null ? '' : v).trim();
  return v ? (/^v/i.test(v) ? v : 'v' + v) : '';
}
