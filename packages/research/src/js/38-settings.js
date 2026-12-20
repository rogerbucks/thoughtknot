/* ---------- settings: user, workspace and app ----------
 User settings follow the person: a private document, data/users/<id>/settings, readable by nobody else.
   Until the store answers, the last copy on this device (localStorage rb.user) is used.
 Workspace settings live on the topic record (topic.settings), so they move with it when it is shared or split.
 App settings are one shared document, app/settings. Everyone reads it; only the app owner can change it here.
 Precedence where two levels set the same thing: workspace, then user, then app, then the built-in default. */
var USER_DEF = {
  pinNav: true,
  watch: true,
  openView: 'last',
  exportFmt: 'md',
  textSize: 'normal',
  motion: 'device',
  contrast: 'device',
  minimap: true,
};
/* presets are named by need, never by diagnosis; each choice still saves on its own (lesson from the earlier ThoughtKnot) */
var PRESETS = [
  ['Standard', { textSize: 'normal', motion: 'device', contrast: 'device', minimap: true }],
  ['Easier to read', { textSize: 'large', contrast: 'more', motion: 'device', minimap: true }],
  ['Fewer distractions', { motion: 'less', minimap: false, textSize: 'normal', contrast: 'device' }],
];
var APP_DEF = { newUserPinNav: true, newUserView: 'overview' };
var WS_DEF = { cap: 12, freshDays: 30, watch: '' };
var SET = { user: null, app: null, started: false };
function userSet(k) {
  var u = SET.user || {};
  if (u[k] != null) return u[k];
  if (k === 'pinNav') return appSet('newUserPinNav');
  return USER_DEF[k];
}
function appSet(k) {
  var a = SET.app || {};
  return a[k] != null ? a[k] : APP_DEF[k];
}
function wsSet(k) {
  var s = (T && T.settings) || {};
  return s[k] != null && s[k] !== '' ? s[k] : WS_DEF[k];
}
function setPath() {
  return 'data/users/' + S.me + '/settings';
}
function loadLocalSettings() {
  try {
    var v = JSON.parse(localStorage.getItem('rb.user') || 'null');
    if (v && typeof v === 'object') SET.user = v;
  } catch (e) {}
}
function startSettings() {
  if (SET.started || !S.me || typeof SH === 'undefined' || !SH.raw) return;
  SET.started = true;
  try {
    SH.raw.doc(setPath()).onSnapshot(
      function (sn) {
        if (sn && sn.exists) {
          SET.user = Object.assign({}, sn.data() || {});
          try {
            localStorage.setItem('rb.user', JSON.stringify(SET.user));
          } catch (e) {}
          settingsApplied();
          render();
        }
      },
      function () {},
    );
    SH.raw.doc('app/settings').onSnapshot(
      function (sn) {
        SET.app = sn && sn.exists ? Object.assign({}, sn.data() || {}) : {};
        settingsApplied();
        render();
      },
      function () {},
    );
  } catch (e) {}
}
function saveUser(f) {
  var u = Object.assign({ pinNav: userSet('pinNav') }, SET.user || USER_DEF, f, { updatedAt: now() });
  SET.user = u;
  try {
    localStorage.setItem('rb.user', JSON.stringify(u));
  } catch (e) {}
  settingsApplied();
  return S.me && SH && SH.raw ? SH.raw.doc(setPath()).set(u) : Promise.resolve();
}
function saveApp(f) {
  if (!SH || !SH.owner) return Promise.reject(new Error('Only the app owner can change app settings.'));
  var a = Object.assign({}, SET.app || {}, f, { updatedAt: now() });
  SET.app = a;
  return SH.raw.doc('app/settings').set(a);
}
function saveWs(f) {
  if (!T) return Promise.resolve();
  return patch('topics', T.id, { settings: Object.assign({}, T.settings || {}, f) });
}
/* apply what the settings change: navigator pin, question cap, freshness, Claude follows the board */
function settingsApplied() {
  if (typeof sideApply === 'function') sideApply();
  var b = document.body;
  if (!b) return;
  b.classList.toggle('ts-large', userSet('textSize') === 'large');
  b.classList.toggle('ts-larger', userSet('textSize') === 'larger');
  b.classList.toggle('less-motion', userSet('motion') === 'less');
  b.classList.toggle('more-contrast', userSet('contrast') === 'more');
  b.classList.toggle('no-minimap', userSet('minimap') === false);
}
function applyWsSettings() {
  CAP = Math.max(1, Math.min(12, parseInt(wsSet('cap'), 10) || 12));
  FRESH_DAYS = Math.max(1, Math.min(365, parseInt(wsSet('freshDays'), 10) || 30));
  var lw = null;
  try {
    lw = localStorage.getItem('rb.watch');
  } catch (e) {}
  if (lw != null) return;
  var w = wsSet('watch');
  S.watch = w === 'on' ? true : w === 'off' ? false : !!userSet('watch');
}
/* the view to open on a fresh load with no address: a new person gets the app's choice, others their own */
function firstView() {
  var v = SET.user ? userSet('openView') : appSet('newUserView');
  return v === 'last' ? '' : VIEWNAMES.indexOf(v) >= 0 ? v : '';
}
VIEWNAMES.push('settings');
VIEWS.settings = function () {
  var root = h('div', { class: 'stack' });
  var row = function (label, ctrl, hint) {
    return h(
      'div',
      { class: 'setrow' },
      h(
        'label',
        { class: 'setlab' },
        h('b', { text: label }),
        hint ? h('span', { class: 'small mute', text: hint }) : null,
      ),
      ctrl,
    );
  };
  var chk = function (val, fn) {
    var c = h('input', { type: 'checkbox' });
    c.checked = !!val;
    c.addEventListener('change', function () {
      Promise.resolve(fn(c.checked))
        .then(function () {
          toast('Saved.');
        })
        .catch(handleErr);
    });
    return c;
  };
  var sel = function (val, opts, fn) {
    var x = h(
      'select',
      null,
      opts.map(function (o) {
        return h('option', { value: o[0], text: o[1], selected: String(o[0]) === String(val) });
      }),
    );
    x.addEventListener('change', function () {
      Promise.resolve(fn(x.value))
        .then(function () {
          toast('Saved.');
        })
        .catch(handleErr);
    });
    return x;
  };
  var num = function (val, min, max, fn) {
    var x = h('input', { type: 'number', min: min, max: max, value: val, style: 'width:6em' });
    x.addEventListener('change', function () {
      var n = Math.max(min, Math.min(max, parseInt(x.value, 10) || min));
      x.value = n;
      Promise.resolve(fn(n))
        .then(function () {
          toast('Saved.');
        })
        .catch(handleErr);
    });
    return x;
  };
  var views = [
    ['last', 'Where I left off'],
    ['overview', 'Overview'],
    ['nav', 'Navigator'],
    ['map', 'Board'],
    ['pages', 'Pages'],
  ];
  root.append(
    sec(
      'Your settings',
      h('p', { class: 'sowhat', text: 'These follow you to every device. Nobody else can see them.' }),
      row(
        'Pin the navigator open',
        chk(userSet('pinNav'), function (v) {
          return saveUser({ pinNav: v });
        }),
        'Docked beside the page and stays open. You can still unpin it on any screen.',
      ),
      row(
        'Claude follows the board',
        chk(userSet('watch'), function (v) {
          try {
            localStorage.removeItem('rb.watch');
          } catch (e) {}
          return saveUser({ watch: v }).then(function () {
            applyWsSettings();
          });
        }),
        'Default for workspaces that do not set their own.',
      ),
      row(
        'Open the app on',
        sel(userSet('openView'), views, function (v) {
          return saveUser({ openView: v });
        }),
      ),
      row(
        'Export format',
        sel(
          userSet('exportFmt'),
          [
            ['md', 'Markdown'],
            ['html', 'Web page'],
            ['csv', 'Table (CSV)'],
          ],
          function (v) {
            return saveUser({ exportFmt: v });
          },
        ),
        'Highlighted first in the Export dialog.',
      ),
    ),
  );
  var cur = PRESETS.find(function (pr) {
    return Object.keys(pr[1]).every(function (k) {
      return userSet(k) === pr[1][k];
    });
  });
  root.append(
    sec(
      'Display',
      h('p', {
        class: 'sowhat',
        text: "Pick a preset, or set each choice on its own. Your device's own settings (reduce motion, more contrast, text size) always win. Changing these never moves your place.",
      }),
      row(
        'Preset',
        h(
          'div',
          { class: 'row' },
          PRESETS.map(function (pr) {
            return h('button', {
              class: 'btn small' + (cur && cur[0] === pr[0] ? ' primary' : ''),
              type: 'button',
              'aria-pressed': cur && cur[0] === pr[0] ? 'true' : 'false',
              onclick: function () {
                saveUser(pr[1])
                  .then(function () {
                    toast(pr[0] + ' applied.');
                    render();
                  })
                  .catch(handleErr);
              },
              text: pr[0],
            });
          }),
        ),
        cur ? '' : 'Custom: your own mix.',
      ),
      row(
        'Text size',
        sel(
          userSet('textSize'),
          [
            ['normal', 'Standard'],
            ['large', 'Large'],
            ['larger', 'Larger'],
          ],
          function (v) {
            return saveUser({ textSize: v });
          },
        ),
      ),
      row(
        'Motion',
        sel(
          userSet('motion'),
          [
            ['device', 'Follow my device'],
            ['less', 'Less motion'],
          ],
          function (v) {
            return saveUser({ motion: v });
          },
        ),
      ),
      row(
        'Contrast',
        sel(
          userSet('contrast'),
          [
            ['device', 'Follow my device'],
            ['more', 'More contrast'],
          ],
          function (v) {
            return saveUser({ contrast: v });
          },
        ),
      ),
      row(
        'Board minimap',
        chk(userSet('minimap'), function (v) {
          return saveUser({ minimap: v });
        }),
      ),
    ),
  );
  if (T)
    root.append(
      sec(
        'Workspace settings: ' + T.name,
        h('p', {
          class: 'sowhat',
          text: 'These belong to this workspace and travel with it when it is shared, split or merged.',
        }),
        row(
          'Open questions at most',
          num(wsSet('cap'), 1, 12, function (n) {
            return saveWs({ cap: n });
          }),
          'The standard caps the queue at 12. You can set it lower, not higher.',
        ),
        row(
          'As-of date goes stale after (days)',
          num(wsSet('freshDays'), 1, 365, function (n) {
            return saveWs({ freshDays: n });
          }),
          'Used by the sharing gate.',
        ),
        row(
          'Claude follows this board',
          sel(
            wsSet('watch'),
            [
              ['', 'Use my setting'],
              ['on', 'On'],
              ['off', 'Off'],
            ],
            function (v) {
              try {
                localStorage.removeItem('rb.watch');
              } catch (e) {}
              return saveWs({ watch: v });
            },
          ),
        ),
        row('Name and scope', btn('Edit topic', editTopic)),
      ),
    );
  var own = !!(SH && SH.owner);
  root.append(
    sec(
      'App settings',
      h('p', {
        class: 'sowhat',
        text: own
          ? 'For everyone who opens this copy of the app. Only you, the owner, can change them.'
          : 'Set by the app owner. Shown so you know what applies.',
      }),
      row(
        'New people start with the navigator pinned',
        own
          ? chk(appSet('newUserPinNav'), function (v) {
              return saveApp({ newUserPinNav: v });
            })
          : h('span', { text: appSet('newUserPinNav') ? 'Yes' : 'No' }),
      ),
      row(
        'New people open the app on',
        own
          ? sel(appSet('newUserView'), views.slice(1), function (v) {
              return saveApp({ newUserView: v });
            })
          : h('span', {
              text: (views.find(function (x) {
                return x[0] === appSet('newUserView');
              }) || ['', ''])[1],
            }),
      ),
      h('p', {
        class: 'small mute',
        text: "Some things are not settings, on purpose: nothing becomes official without your Confirm, Claude's additions always start as not checked, and private records never leave by export.",
      }),
    ),
  );
  return root;
};
loadLocalSettings();
if (document.body) settingsApplied();
else document.addEventListener('DOMContentLoaded', settingsApplied);
