/* ---------- dialog helpers ---------- */
var dlg = $('#dlg');
function modal(title, body) {
  dlg.classList.remove('wide');
  dlg.replaceChildren(
    h(
      'div',
      { class: 'dbox' },
      h(
        'div',
        { class: 'dhead' },
        h('h2', { text: title }),
        h('button', {
          class: 'btn ghost small',
          type: 'button',
          onclick: function () {
            dlg.close();
          },
          text: 'Close',
        }),
      ),
      body,
    ),
  );
  if (!dlg.open) dlg.showModal();
}
function formEl(fields, submit, onSubmit) {
  var f = h('form', { class: 'frm' }),
    inputs = {};
  fields.forEach(function (fd) {
    var id = 'f_' + fd.id,
      inp;
    if (fd.type === 'textarea') inp = h('textarea', { id: id, rows: fd.rows || 3 });
    else if (fd.type === 'select')
      inp = h(
        'select',
        { id: id },
        fd.options.map(function (o) {
          var a = Array.isArray(o) ? o : [o, o];
          return h('option', { value: a[0], text: a[1] });
        }),
      );
    else if (fd.type === 'check') inp = h('input', { id: id, type: 'checkbox' });
    else inp = h('input', { id: id, type: fd.type || 'text' });
    if (fd.type === 'check') inp.checked = !!fd.value;
    else if (fd.value != null) inp.value = fd.value;
    if (fd.placeholder) inp.placeholder = fd.placeholder;
    inputs[fd.id] = inp;
    f.append(
      fd.type === 'check'
        ? h('label', { class: 'chk', for: id }, inp, fd.label)
        : h(
            'div',
            { class: 'fld' },
            h('label', { for: id, text: fd.label }),
            inp,
            fd.hint ? h('small', { text: fd.hint }) : null,
          ),
    );
  });
  var msg = h('p', { class: 'ferr', role: 'alert' });
  f.append(
    msg,
    h(
      'div',
      { class: 'frow' },
      h('button', {
        class: 'btn',
        type: 'button',
        onclick: function () {
          dlg.close();
        },
        text: 'Cancel',
      }),
      h('button', { class: 'btn primary', type: 'submit', text: submit }),
    ),
  );
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = {};
    for (var k in inputs) v[k] = inputs[k].type === 'checkbox' ? inputs[k].checked : inputs[k].value.trim();
    Promise.resolve()
      .then(function () {
        return onSubmit(v);
      })
      .then(function (r) {
        if (r !== false) dlg.close();
      })
      .catch(function (er) {
        msg.textContent = (er && er.message) || String(er);
      });
  });
  return f;
}
function openForm(title, fields, submit, onSubmit) {
  modal(title, formEl(fields, submit, onSubmit));
  var i = dlg.querySelector('input,textarea,select');
  if (i) i.focus();
}
function askConfirm(title, text, yes, onYes) {
  modal(
    title,
    h(
      'div',
      null,
      h('p', { text: text }),
      h(
        'div',
        { class: 'frow' },
        h('button', {
          class: 'btn',
          type: 'button',
          onclick: function () {
            dlg.close();
          },
          text: 'Cancel',
        }),
        h('button', {
          class: 'btn primary',
          type: 'button',
          onclick: function () {
            dlg.close();
            guard(onYes)();
          },
          text: yes,
        }),
      ),
    ),
  );
}
