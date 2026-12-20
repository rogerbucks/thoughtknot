/* ---------- people: presence and names ---------- */
function startPeople() {
  var C = window.claude;
  if (!C || !C.use) return;
  C.use('user')
    .then(function (u) {
      if (!u) return;
      S.user = u;
      return Promise.resolve(u.id()).then(function (id) {
        S.me = id || '';
        beat();
        setInterval(beat, 60000);
        if (S.db)
          S.db.collection('presence').onSnapshot(
            function (snap) {
              S.pres = snap.docs.map(function (d) {
                return Object.assign({}, d.data() || {}, { id: d.id });
              });
              names();
              render();
            },
            function () {},
          );
      });
    })
    .catch(function () {});
}
function beat() {
  if (!S.db || !S.me) return;
  var t = now();
  if (t - (S.lastBeat || 0) < 20000 && S.lastView === S.view) return;
  S.lastBeat = t;
  S.lastView = S.view;
  S.db
    .doc('presence/' + S.me)
    .set({ topic: S.topicId || '', view: S.view, at: t })
    .catch(function () {});
}
function names() {
  if (!S.user || !S.user.profiles) return;
  var ids = {};
  (S.pres || []).forEach(function (p) {
    ids[p.id] = 1;
  });
  CM.concat(EL).forEach(function (x) {
    if (x.uid) ids[x.uid] = 1;
  });
  var list = Object.keys(ids).filter(function (i) {
    return !(i in S.names);
  });
  if (!list.length) return;
  Promise.resolve(S.user.profiles(list))
    .then(function (ps) {
      list.forEach(function (i) {
        S.names[i] = (ps && ps[i] && ps[i].name) || '';
      });
      render();
    })
    .catch(function () {});
}
function hereNow() {
  var t = now();
  return (S.pres || []).filter(function (p) {
    return p.id !== S.me && p.topic === S.topicId && t - (p.at || 0) < 150000;
  });
}
