/* ---------- what each AI was asked (spec/04) ---------- */

/* Every request to an AI leaves one line on this device. It says when, which AI, from which screen and how much was sent.
   It also says whether the web was searched, and which private notes went along. It never holds the words themselves.
   A device that cannot keep the list still asks. The check on held content (83a) says what the person let go. */
var AI_LOG = 'rb.ailog',
  AI_LOG_MAX = 500;
function aiLog() {
  try {
    return arr(JSON.parse(localStorage.getItem(AI_LOG) || '[]'));
  } catch (e) {
    return [];
  }
}
function aiLogKeep(list) {
  try {
    localStorage.setItem(AI_LOG, JSON.stringify(list.slice(-AI_LOG_MAX)));
  } catch (e) {}
}
/* two windows write one list, so each line is found again by its own id */
function aiLogEnd(id, f) {
  aiLogKeep(
    aiLog().map(function (x) {
      return x.id === id ? Object.assign(x, f) : x;
    }),
  );
}
(function () {
  var make = aiSample;
  aiSample = function () {
    var f = make.apply(this, arguments),
      g = function (msgs, o) {
        var opts = Object.assign({}, o),
          line = {
            id: uid(),
            t: now(),
            ai: str(opts.model) || 'Claude',
            from: str(S.view),
            chars: (typeof msgs === 'string' ? msgs : JSON.stringify(msgs)).length,
            web: !!opts.webSearch,
            tools: !!arr(opts.tools).length,
            pics: opts.images ? opts.images.length || 1 : 0,
            held: arr(opts.sent),
          };
        delete opts.sent;
        aiLogKeep(aiLog().concat(line));
        var going;
        try {
          going = f.call(this, msgs, opts);
        } catch (e) {
          going = Promise.reject(e);
        }
        return going.then(
          function (r) {
            aiLogEnd(line.id, { end: 'ok' });
            return r;
          },
          function (e) {
            aiLogEnd(line.id, { end: trunc(str((e && e.message) || 'It failed.'), 200) });
            throw e;
          },
        );
      };
    Object.keys(f).forEach(function (k) {
      g[k] = f[k];
    });
    return g;
  };
})();

function aiLogLine(x) {
  var size = x.chars < 2000 ? 'a short text' : 'about ' + Math.round(x.chars / 6000) + ' pages of text',
    more = [
      x.chars >= 2000 && x.chars < 9000 ? 'about a page of text' : size,
      x.pics ? x.pics + (x.pics === 1 ? ' picture' : ' pictures') : '',
      x.web ? 'with a web search' : '',
      x.tools ? 'could use the app’s own tools' : '',
    ]
      .filter(Boolean)
      .join(', ');
  return h(
    'li',
    null,
    h('b', { text: x.ai }),
    ' from ' + viewLabel(x.from) + ', ' + new Date(x.t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }),
    h('p', { class: 'small mute', text: 'Sent ' + more + '.' + (x.end === 'ok' ? '' : ' ' + (x.end || 'No answer yet.')) }),
    arr(x.held).length ? h('p', { class: 'small', text: 'Private, and you allowed it: ' + x.held.join(', ') }) : null,
  );
}
/* how many requests each AI got since the start of today, and in the last 7 days */
function aiLogCount(list) {
  var day = new Date(now()).setHours(0, 0, 0, 0),
    by = {};
  list.forEach(function (x) {
    var c = (by[x.ai] = by[x.ai] || { day: 0, week: 0 });
    if (x.t >= day) c.day++;
    if (x.t >= now() - 7 * 864e5) c.week++;
  });
  return Object.keys(by).map(function (a) {
    return a + ': ' + by[a].day + ' today, ' + by[a].week + ' in 7 days';
  });
}
function aiLogShow() {
  var list = aiLog().reverse();
  modal(
    'What each AI was asked',
    h(
      'div',
      { class: 'ailog' },
      h('p', {
        text: 'The last ' + AI_LOG_MAX + ' requests from this device. The list holds no words of what was asked, and it stays here.',
      }),
      list.length
        ? [
            h(
              'ul',
              { class: 'ailog-sum' },
              aiLogCount(list).map(function (t) {
                return h('li', { text: t });
              }),
            ),
            h('h3', { text: 'Newest first' }),
            h('ul', null, growList('ailog', list, aiLogLine)),
            h('button', {
              type: 'button',
              class: 'btn',
              text: 'Clear the list',
              onclick: function () {
                aiLogKeep([]);
                /* closed, so that Undo can be reached */
                dlg.close();
                toastUndo('The list is empty.', function () {
                  aiLogKeep(list.slice().reverse().concat(aiLog()));
                });
              },
            }),
          ]
        : h('p', { class: 'mute', text: 'Nothing was asked yet.' }),
    ),
  );
}
(function () {
  var view = VIEWS.settings;
  VIEWS.settings = function () {
    var root = view.apply(this, arguments);
    root.append(
      sec(
        'What each AI was asked',
        h('p', { class: 'sowhat', text: 'When, which AI, how much, and which private notes went along.' }),
        h('button', { type: 'button', class: 'btn', id: 'aiLogOpen', text: 'See the list', onclick: aiLogShow }),
      ),
    );
    return root;
  };
})();
