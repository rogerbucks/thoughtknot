/* ---------- Graph, links that ink implies (spec/44).
   Ink drawn from one element to another may mean a link. The ink views (89zzm) work out which, and keep the answer.
   Graph shows each one as a suggested link.
   The ink views set S.inkLinks = { all(topicId), accept(id, reason), drop(id, reason) }. Until then there are none. */
function grInkAll() {
  if (!S.inkLinks) return [];
  return S.inkLinks.all(T.id).map(function (x) {
    return {
      key: 'ink:' + x.id,
      pair: bridgeKey(x.a, x.b),
      a: x.a,
      b: x.b,
      ink: x.id,
      why: x.why || 'Your ink joins these two.',
      way: x.arrow,
      sure: 'It is your own ink. Graph only reads what it seems to mean.',
      from: 'your ink',
    };
  });
}
/* what was drawn comes first, so the same pair is not suggested twice */
function grInkFirst(list) {
  var ink = grInkAll(),
    has = {};
  if (!ink.length) return list;
  ink.forEach(function (x) {
    has[x.pair] = 1;
  });
  return ink.concat(
    list.filter(function (x) {
      return !has[bridgeKey(x.a, x.b)];
    }),
  );
}
/* a suggestion card reads items. A note stands in with its own words. */
function grSugItem(M, id) {
  var e = M.C.by[id];
  return (
    itemById(id) ||
    Object.assign({}, e.rec, { name: e.full, kind: e.kind, note: e.full === e.rec.text ? '' : e.text || '' })
  );
}
function grInkEffect(M, x) {
  var a = M.C.by[x.a].name,
    b = M.C.by[x.b].name,
    way =
      x.way === 'to'
        ? 'It points from ' + a + ' to ' + b + ', as you drew it.'
        : x.way === 'both'
          ? 'It points both ways, as you drew it.'
          : 'It has no direction, as you drew no arrowhead.';
  return 'the two are linked, as your own link. ' + way + ' You can undo it.';
}
function grInkDone(v, x, say, done) {
  toastUndo(say, function () {
    return Promise.resolve(done.undo()).then(render);
  });
  render();
}
function grInkAccept(v, x, why) {
  var st = v.M.st;
  return S.inkLinks.accept(x.ink, why || '').then(function (done) {
    st.sel = st.sel === x.b ? x.b : x.a;
    st.road = st.group = '';
    grInkDone(v, x, 'Linked. Saved as your own link.', done);
  });
}
function grInkDrop(v, x, why) {
  return S.inkLinks.drop(x.ink, why || '').then(function (done) {
    grInkDone(v, x, 'Turned down. Your ink stays as it is.', done);
  });
}
