/* Missions (spec/65), part 12: which AI does which job. In the Mac app a model that runs on that Mac can suggest and
   challenge in Claude's place, and then nothing leaves the machine. The choice is kept on this device, since the models
   are. A chosen model that is gone is never replaced by Claude: the request stops and says so. */
var MI_ROLES = {
  suggest: ['Suggests plans, questions, choices and what ifs', ['plan', 'questions', 'choices', 'ifs', 'follows']],
  challenge: ['Challenges an answer', ['challenge']],
  discuss: ['Discusses a question with you', ['discuss']],
};
function miRoles() {
  try {
    return JSON.parse(localStorage.getItem('rb.missionai') || '{}') || {};
  } catch (e) {
    return {};
  }
}
/* only a native app can reach a model on the device */
function miCanPick() {
  return !!(window.__tkNative && S.sample);
}
/* who does this kind of draft: {name, model}. model is '' for Claude. */
function miWho(kind) {
  var role = Object.keys(MI_ROLES).find(function (r) {
      return MI_ROLES[r][1].indexOf(kind) >= 0;
    }),
    model = miCanPick() && role ? str(miRoles()[role]) : '';
  return { name: model || MI_WHO, model: model };
}
/* A model that is lost from the choice would send private notes to Claude, so a choice that cannot be kept is an error. */
function miSetRole(role, model) {
  var all = miRoles();
  all[role] = model;
  localStorage.setItem('rb.missionai', JSON.stringify(all));
}
function miModels() {
  return Promise.resolve(window.claude.use('models')).then(function (m) {
    return m ? m.list() : [];
  });
}
function miRoleRow(role, names) {
  var now_ = str(miRoles()[role]),
    id = 'tkMiWho-' + role,
    sel = h(
      'select',
      { id: id },
      [['', MI_WHO]]
        .concat(
          names.map(function (n) {
            return [n, n + ', on this Mac'];
          }),
          now_ && names.indexOf(now_) < 0 ? [[now_, now_ + ', not running now']] : [],
        )
        .map(function (o) {
          return h('option', { value: o[0], text: o[1] });
        }),
    );
  sel.value = now_;
  sel.addEventListener(
    'change',
    guard(function () {
      miSetRole(role, sel.value);
      render();
      toast('Saved on this Mac.');
    }),
  );
  return h('div', { class: 'tk-mayrow' }, h('label', { for: id, text: MI_ROLES[role][0] }), sel);
}
function miWhoList() {
  var box = h('div', { class: 'tk-miwho' }, h('p', { role: 'status', text: 'Looking for models on this Mac…' }));
  modal(
    'Which AI helps',
    h(
      'div',
      null,
      h('p', {
        text: 'A model on this Mac works without the internet, and nothing you ask it leaves this Mac. It is slower than Claude and makes more mistakes.',
      }),
      box,
    ),
  );
  return miModels()
    .catch(function () {
      return [];
    })
    .then(function (names) {
      box.replaceChildren.apply(
        box,
        Object.keys(MI_ROLES)
          .map(function (r) {
            return miRoleRow(r, names);
          })
          .concat(
            miTryPart(names) || [],
            h('p', { class: 'small mute', text: 'Claude always does the web search.' }),
            names.length
              ? []
              : h('p', null, 'No model was found on this Mac. ', ext('https://ollama.com', 'Ollama'), ' is an app that runs one. Open this list again once it runs.'),
          ),
      );
    });
}
(function () {
  var view = VIEWS.settings;
  VIEWS.settings = function () {
    var root = view.apply(this, arguments);
    if (miCanPick())
      root.append(
        sec(
          'Which AI helps in missions',
          h('p', { class: 'sowhat', text: 'Claude, or a model that runs on this Mac.' }),
          h('button', { type: 'button', class: 'btn', id: 'tkMiWhoOpen', text: 'See and change', onclick: miWhoList }),
        ),
      );
    return root;
  };
})();
