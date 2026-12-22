/* ---------- search marks: after a search result opens, its matches stay marked on the page (spec/07) ---------- */
/* The opened record gets an outline. Every match of the search words is marked, in text and on boards. A bar at
   the top says what is marked; Clear or Escape removes the marks. They stay while the person moves between views. */
var SQM = { q: '', terms: [], id: '' };
function sqmSet(q, id) {
  SQM.q = String(q || '').trim();
  SQM.terms = sqTerms(SQM.q).filter(function (t) {
    return t.length > 1;
  });
  SQM.id = id || '';
}
function sqmClear() {
  sqmSet('', '');
  render();
}
/* wrap each match in one text node; the text is folded for matching, so case and accents never hide a match */
function sqmText(node) {
  var text = node.nodeValue,
    f = sqFold(text);
  if (f.length !== text.length) return 0;
  var hits = [];
  SQM.terms.forEach(function (t) {
    for (var j = f.indexOf(t); j >= 0; j = f.indexOf(t, j + t.length)) hits.push([j, j + t.length]);
  });
  if (!hits.length) return 0;
  hits.sort(function (a, b) {
    return a[0] - b[0];
  });
  var frag = document.createDocumentFragment(),
    at = 0,
    n = 0;
  hits.forEach(function (x) {
    if (x[0] < at) return;
    if (x[0] > at) frag.append(text.slice(at, x[0]));
    frag.append(h('mark', { class: 'sqm', text: text.slice(x[0], x[1]) }));
    at = x[1];
    n++;
  });
  if (at < text.length) frag.append(text.slice(at));
  node.replaceWith(frag);
  return n;
}
/* text in the page's own HTML: never inside a field, an editor, a script or the marks bar */
function sqmHtml(root) {
  var skip = 'input,textarea,select,script,style,[contenteditable="true"],svg,#sqmBar,mark.sqm';
  var walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: function (n) {
      var p = n.parentElement;
      return p && !p.closest(skip) && n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  var list = [];
  while (walk.nextNode()) list.push(walk.currentNode);
  return list.reduce(function (n, t) {
    return n + sqmText(t);
  }, 0);
}
/* text drawn on boards: an SVG text cannot hold a mark, so the whole line is lit */
function sqmSvg(root) {
  var n = 0;
  root.querySelectorAll('svg text').forEach(function (t) {
    var f = sqFold(t.textContent);
    if (
      SQM.terms.some(function (w) {
        return f.indexOf(w) >= 0;
      })
    ) {
      t.classList.add('sqm-svg');
      n++;
    }
  });
  return n;
}
/* the record that was opened: outlined wherever this view shows it, and brought into sight once */
function sqmRecord(root) {
  if (!SQM.id) return false;
  var sel = '[data-id="' + CSS.escape(SQM.id) + '"]',
    els = root.querySelectorAll(sel);
  els.forEach(function (e) {
    e.classList.add('sqm-hit');
  });
  if (els.length && SQM.scrolled !== SQM.id + S.view) {
    SQM.scrolled = SQM.id + S.view;
    els[0].scrollIntoView({ block: 'center', inline: 'center' });
  }
  return els.length > 0;
}
function sqmBar(found) {
  var bar = document.getElementById('sqmBar');
  if (!SQM.terms.length && !SQM.id) {
    if (bar) bar.remove();
    return;
  }
  if (!bar) {
    bar = h('div', { id: 'sqmBar', role: 'status' });
    document.body.append(bar);
  }
  bar.replaceChildren(
    h('span', {
      text: 'Marked: \u201c' + SQM.q + '\u201d \u00b7 ' + (found ? found + ' on this page' : 'none on this page'),
    }),
    h('button', { type: 'button', class: 'btn small', id: 'sqmClear', onclick: sqmClear, text: 'Clear' }),
  );
}
function sqmApply() {
  var root = document.getElementById('view');
  if (!root || S.view === 'search' || (!SQM.terms.length && !SQM.id)) {
    sqmBar(0);
    return;
  }
  growAll(root); // a match further down a long list counts too
  var n = (sqmRecord(root) ? 1 : 0) + sqmHtml(root) + sqmSvg(root);
  sqmBar(n);
}
var SQM_CSS = [
  'mark.sqm{background:#FDE68A;color:inherit;border-radius:2px;padding:0 1px}',
  'svg text.sqm-svg{paint-order:stroke;stroke:#FDE68A;stroke-width:6px;stroke-linejoin:round}',
  '.sqm-hit{outline:3px solid #EAB308;outline-offset:2px;border-radius:6px}',
  'svg .sqm-hit{outline:none}',
  'svg .sqm-hit>rect:first-of-type{stroke:#EAB308;stroke-width:3px}',
  '#sqmBar{position:fixed;z-index:60;top:8px;left:50%;transform:translateX(-50%);display:flex;gap:10px;align-items:center;background:#1C1C1E;color:#fff;border-radius:999px;padding:6px 8px 6px 14px;font-size:13px;box-shadow:0 4px 16px rgba(0,0,0,.2)}',
  '@media (prefers-reduced-motion:no-preference){.sqm-hit{transition:outline-color .3s}}',
].join('\n');
(function () {
  document.head.append(h('style', { id: 'sqmCss', text: SQM_CSS }));
  var open = sqOpen;
  sqOpen = function (r) {
    sqmSet(SQ.q, r && (r.kind === 'comment' ? r.target : r.id));
    SQM.scrolled = '';
    return open.apply(this, arguments);
  };
  var drawn = draw;
  draw = function () {
    var out = drawn.apply(this, arguments);
    sqmApply();
    return out;
  };
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && document.getElementById('sqmBar') && !document.querySelector('dialog[open]')) sqmClear();
  });
})();
