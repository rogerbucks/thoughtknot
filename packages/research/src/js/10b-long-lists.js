/* Long lists (spec/30, "Nothing is held back"). No list has a button for the rest, and none is cut short in silence.
   A list draws its first part, then adds the rest by itself as its end comes near the screen.
   How far a list has grown is kept until the page reloads, so a redraw never takes rows away. */
var ROWCAP = 200,
  GROWN = {};
/* the last node of each unfinished list is watched; it calls its step until nothing is left */
var growWatch = window.IntersectionObserver
  ? new IntersectionObserver(
      function (es) {
        es.forEach(function (e) {
          var end = e.target;
          if (!end.isConnected) {
            if (end._seen) growWatch.unobserve(end);
            return;
          }
          end._seen = true;
          var t = end.closest('table');
          if (t && end.tagName === 'TR') t.setAttribute('aria-rowcount', String(end._total + 1));
          if (e.isIntersecting) growStep(end);
        });
      },
      { rootMargin: '800px', scrollMargin: '800px' },
    )
  : null;
function growStep(end) {
  if (growWatch) growWatch.unobserve(end);
  if (!end._step()) end.remove();
  else if (growWatch) growWatch.observe(end);
}
/* `step` draws one more part before `end`, and answers whether any is left */
function growEnd(end, total, step) {
  end.classList.add('growend');
  end.setAttribute('aria-hidden', 'true');
  end._total = total;
  end._step = step;
  if (growWatch) growWatch.observe(end);
  return end;
}
/* draws every list under `root` to its end: for printing, for the browser's own find, and for search marks */
function growAll(root) {
  root.querySelectorAll('.growend').forEach(function (end) {
    while (end.isConnected) growStep(end);
  });
}
/* The nodes of a list, for its parent. `key` names the list and `fn(x, i)` draws one.
   opt.end: the node that marks the end, a list item unless given. opt.first: how many to draw at once.
   opt.least: draw at least this many, such as down to the chosen one. */
function growList(key, list, fn, opt) {
  opt = opt || {};
  var k = (T ? T.id : '') + ':' + key,
    first = opt.first || ROWCAP,
    n = Math.max(GROWN[k] || first, opt.least || 0),
    part = function (from, to) {
      return list.slice(from, to).map(function (x, i) {
        var el = fn(x, from + i),
          at = String(from + i + 1);
        if (el.tagName === 'TR') el.setAttribute('aria-rowindex', String(from + i + 2));
        else if (el.tagName === 'LI') {
          el.setAttribute('aria-posinset', at);
          el.setAttribute('aria-setsize', String(list.length));
        }
        return el;
      });
    };
  if (!growWatch) n = list.length;
  if (list.length <= n)
    return list.map(function (x, i) {
      return fn(x, i);
    });
  var out = part(0, n),
    end = growEnd(opt.end || h('li'), list.length, function () {
      end.before.apply(end, part(n, n + first));
      n += first;
      GROWN[k] = n;
      return n < list.length;
    });
  return out.concat([end]);
}
/* the rows of a table */
function capRows(key, list, fn, cols) {
  return growList(key, list, fn, { end: h('tr', null, h('td', { colspan: cols })) });
}
/* a full list in a box of its own that scrolls, so a long one does not push the rest of the page away */
function fullList(name, ul) {
  return scrolls(h('div', { class: 'fulllist' }, ul), name);
}
/* a line that says how many rows a long table has, as its end is not on the page yet */
function growCount(list) {
  return list.length > ROWCAP ? h('p', { class: 'small mute growcount', text: list.length + ' rows' }) : null;
}
window.addEventListener('beforeprint', function () {
  growAll(document);
});
window.addEventListener(
  'keydown',
  function (e) {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === 'f' || e.key === 'F')) growAll(document);
  },
  true,
);
