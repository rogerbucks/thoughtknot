/* ---------- filing glides (spec/35, spec/20) ----------
 A note filed from the Inbox travels to its new home. That is the row of the page or workspace in the list beside the
 canvas. With no such row on screen it goes to the message that says where it went. This is a picture of
 the move only. The note itself is already filed, and nothing here writes data. */
var FILING = { ms: 520 };
/* what the person sees of each note before it goes */
function filingFrom(ids) {
  var out = [];
  ids.forEach(function (id) {
    var el = document.querySelector('#view [data-id="' + CSS.escape(id) + '"]'),
      r = el && el.getBoundingClientRect(),
      e = scrEl(id);
    if (!r || !r.width || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return;
    var box = el.querySelector('rect');
    out.push({
      r: r,
      text: trunc(String((e && (e.text || e.label || e.alt)) || ''), 80),
      fill: box ? getComputedStyle(box).fill : '',
    });
  });
  return out;
}
/* the row of the new home, if one is on screen, or else the message */
function filingTo(key) {
  var m = /^(\w):(.+)$/.exec(key) || [],
    id = CSS.escape(m[2] || ''),
    rows = [];
  if (m[1] === 'p') rows.push('[data-drop-page="' + id + '"]', '[data-key="p:' + id + '"]');
  if (m[1] === 'c') rows.push('[data-key$=":' + id + '"]');
  if (m[1] === 'w') rows.push('[data-key="w:' + id + '"]');
  rows.push('#toast');
  for (var i = 0; i < rows.length; i++) {
    var el = document.querySelector(rows[i]),
      r = el && el.getBoundingClientRect();
    if (r && r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth) return el;
  }
  return null;
}
function filingGlide(from, key) {
  var to = from.length && from.length <= MOTION.most && !motionStill() && filingTo(key);
  if (!to || !to.animate) return;
  var t = to.getBoundingClientRect();
  from.forEach(function (f) {
    var g = h('div', { class: 'scrGhost', 'aria-hidden': 'true', text: f.text });
    g.style.cssText =
      'left:' + f.r.left + 'px;top:' + f.r.top + 'px;width:' + f.r.width + 'px;height:' + f.r.height + 'px';
    if (f.fill && f.fill !== 'none') g.style.background = f.fill;
    document.body.append(g);
    var dx = t.left + t.width / 2 - f.r.left - f.r.width / 2,
      dy = t.top + t.height / 2 - f.r.top - f.r.height / 2,
      a = g.animate(
        [
          { transform: 'none', opacity: 1 },
          { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.15)', opacity: 0.4 },
        ],
        { duration: FILING.ms, easing: 'cubic-bezier(.4,0,.2,1)' },
      ),
      end = function () {
        g.remove();
        var k = MOTION.runs.indexOf(end);
        if (k >= 0) MOTION.runs.splice(k, 1);
      };
    /* a press ends it, as it ends every glide */
    MOTION.runs.push(end);
    a.onfinish = a.oncancel = end;
  });
}
(function () {
  var file = scrFile;
  scrFile = function (ids, key) {
    var from = filingFrom(ids);
    return Promise.resolve(file.apply(this, arguments)).then(function (log) {
      filingGlide(from, key);
      return log;
    });
  };
})();
if (window.__calls && window.__store)
  window.__filing = {
    file: function (ids, key) {
      return scrFile(ids, key);
    },
  };
