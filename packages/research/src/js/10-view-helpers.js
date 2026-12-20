/* ---------- views ---------- */
function sec(title) {
  var k = [].slice.call(arguments, 1);
  return h('section', { class: 'card' }, title ? h('h2', { text: title }) : null, k);
}
function noTopic() {
  return sec(
    'No topic yet',
    h('p', { class: 'mute', text: 'Start a topic first. Every view works inside one topic.' }),
    h('button', { class: 'btn primary', type: 'button', onclick: newTopic, text: 'Start a topic' }),
  );
}
function tbl(heads, rows) {
  return h(
    'div',
    { class: 'scroll' },
    h(
      'table',
      null,
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          heads.map(function (x) {
            return h('th', { text: x });
          }),
        ),
      ),
      h('tbody', null, rows),
    ),
  );
}
function td() {
  var k = [].slice.call(arguments);
  return h('td', null, k);
}
function btn(label, fn, cls) {
  return h('button', { class: 'btn small ' + (cls || ''), type: 'button', onclick: fn, text: label });
}

var VIEWS = {};
