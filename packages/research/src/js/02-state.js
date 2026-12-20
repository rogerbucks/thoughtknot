/* ---------- state ---------- */
var S = {
  db: null,
  sample: null,
  limits: null,
  topics: [],
  items: [],
  rels: [],
  qs: [],
  plans: [],
  srcs: [],
  revs: [],
  els: [],
  lay: [],
  pgs: [],
  cns: [],
  cms: [],
  page: '',
  me: '',
  names: {},
  pres: [],
  navq: '',
  bev: [],
  feed: [],
  wseen: 0,
  watch: (function () {
    try {
      return localStorage.getItem('rb.watch') !== '0';
    } catch (e) {
      return true;
    }
  })(),
  tmpPos: {},
  resv: {},
  multi: [],
  undo: null,
  fit: window.innerWidth < 700,
  sel: '',
  from: '',
  connect: false,
  topicId: null,
  view: 'overview',
  running: {},
  loaded: {},
  hsig: '',
  raf: 0,
  focus: '',
  dbNull: false,
  slow: false,
};
var T, I, R, Q, P, SR, RV, EL, LY, PG, CN, CM;
var COLL = {
  topics: 'topics',
  items: 'items',
  rels: 'relations',
  qs: 'questions',
  plans: 'plans',
  srcs: 'sources',
  revs: 'reviews',
  els: 'boardels',
  lay: 'layout',
  pgs: 'pages',
  cns: 'containers',
  cms: 'comments',
  outs: 'outputs',
};
var toastT;
function toast(m) {
  var t = $('#toast');
  t.textContent = m;
  clearTimeout(toastT);
  toastT = setTimeout(function () {
    t.textContent = '';
  }, 5000);
}
function now() {
  return Date.now();
}
function put(c, id, o) {
  o.updatedAt = now();
  return S.db.doc(c + '/' + id).set(o);
}
function patch(c, id, f) {
  f.updatedAt = now();
  return S.db.doc(c + '/' + id).update(f);
}
function del(c, id) {
  return S.db.doc(c + '/' + id).delete();
}
function guard(fn) {
  return function () {
    var a = arguments;
    return Promise.resolve()
      .then(function () {
        return fn.apply(null, a);
      })
      .catch(function (e) {
        toast((e && e.message) || 'That did not save.');
      });
  };
}
