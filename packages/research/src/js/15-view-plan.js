VIEWS.plan = function () {
  if (!T) return noTopic();
  var cs = checks(),
    pass = cs.filter(function (c) {
      return c.ok;
    }).length,
    root = h('div', { class: 'stack' });
  var rows = P.slice().sort(function (a, b) {
    return PRI[a.pri] - PRI[b.pri] || (a.createdAt || 0) - (b.createdAt || 0);
  });
  var cnt = { High: 0, Medium: 0, Low: 0 };
  rows.forEach(function (r) {
    cnt[r.pri] = (cnt[r.pri] || 0) + 1;
  });
  root.append(
    sec(
      '.Plan',
      h(
        'div',
        { class: 'row' },
        ['High', 'Medium', 'Low'].map(function (k) {
          return h('span', {
            class: 'pill ' + (k === 'High' ? 'bad' : k === 'Medium' ? 'todo' : 'link'),
            text: k + ' ' + (cnt[k] || 0),
          });
        }),
        h('span', { class: 'sp' }),
        h('button', {
          class: 'btn primary',
          type: 'button',
          onclick: function () {
            planForm();
          },
          text: 'Add action',
        }),
      ),
      h('p', {
        class: 'sowhat',
        text:
          'Conformance: ' +
          pass +
          ' of ' +
          cs.length +
          ' observable checks pass. Rules 9 and 13 have no observable test, so they are guidance.',
      }),
    ),
  );
  root.append(
    sec(
      'Work queue',
      rows.length
        ? tbl(
            ['Priority', 'Action', 'Why it matters', 'Where', 'When', 'Status', ''],
            rows.map(function (r) {
              return h(
                'tr',
                null,
                td(
                  h('span', {
                    class: 'pill ' + (r.pri === 'High' ? 'bad' : r.pri === 'Medium' ? 'todo' : 'link'),
                    text: r.pri,
                  }),
                ),
                td(r.action, r.note ? h('div', { class: 'small mute', text: 'Automation: ' + r.note }) : null),
                td(r.why || ''),
                td(r.where || ''),
                td(r.when || ''),
                td(r.status || 'Open'),
                td(
                  h(
                    'div',
                    { class: 'acts' },
                    btn('Edit', function () {
                      planForm(r);
                    }),
                    btn(
                      'Done',
                      guard(function () {
                        return del('plans', r.id);
                      }),
                    ),
                  ),
                ),
              );
            }),
          )
        : h('p', { class: 'empty', text: 'Nothing queued. Add the first action: confirm scope and sources.' }),
      h('p', {
        class: 'small mute',
        text: 'High means it affects accuracy or legal use. Done rows are removed, not kept.',
      }),
    ),
  );
  return root;
};
function planForm(r) {
  openForm(
    r ? 'Edit action' : 'Add action',
    [
      { id: 'pri', label: 'Priority', type: 'select', options: ['High', 'Medium', 'Low'], value: r ? r.pri : 'Medium' },
      { id: 'action', label: 'Action', value: r ? r.action : '' },
      { id: 'why', label: 'Why it matters', value: r ? r.why : '' },
      { id: 'where', label: 'Where', value: r ? r.where : '' },
      { id: 'when', label: 'When', value: r ? r.when : '' },
      {
        id: 'status',
        label: 'Status',
        type: 'select',
        options: ['Open', 'Proposed'],
        value: r ? r.status : 'Open',
        hint: 'Proposed means it needs a decision.',
      },
      {
        id: 'note',
        label: 'Automation note',
        value: r ? r.note : '',
        hint: 'If a scheduled task may stop at approval prompts, say so and name the change that would stop it.',
      },
    ],
    'Save',
    function (v) {
      if (!v.action) throw new Error('Describe the action.');
      return put('plans', r ? r.id : uid(), {
        topic: T.id,
        pri: v.pri,
        action: v.action,
        why: v.why,
        where: v.where,
        when: v.when,
        status: v.status,
        note: v.note,
        createdAt: r ? r.createdAt : now(),
      });
    },
  );
}
