VIEWS.rules = function () {
  var root = h('div', { class: 'stack' });
  var cnt = {};
  RULES.forEach(function (r) {
    cnt[r[4]] = (cnt[r[4]] || 0) + 1;
  });
  root.append(
    sec(
      '.Rules',
      h(
        'div',
        { class: 'row' },
        Object.keys(ENF).map(function (k) {
          return cnt[k] ? h('span', { class: 'pill ' + ENF[k][0], text: ENF[k][1] + ' ' + cnt[k] }) : null;
        }),
      ),
      h('p', {
        class: 'sowhat',
        text: 'The 24 standing rules from the standard, with what the app does about each. "Enforced" means the app blocks or flags it.',
      }),
    ),
  );
  var rtool = rulesTools();
  if (rtool) root.append(rtool);
  root.append(
    sec(
      'Standard rules',
      tbl(
        ['#', 'Priority', 'Rule', 'Standard', 'In this app'],
        RULES.map(function (r) {
          return h(
            'tr',
            null,
            td(h('span', { class: 'mono', text: r[0] })),
            td(
              h('span', {
                class: 'pill ' + (r[1] === 'High' ? 'bad' : r[1] === 'Medium' ? 'todo' : 'link'),
                text: r[1],
              }),
            ),
            td(r[2]),
            td(h('span', { class: 'mono', text: r[3] })),
            td(
              h('span', { class: 'pill ' + ENF[r[4]][0], text: ENF[r[4]][1] }),
              h('div', { class: 'small mute', text: r[5] }),
            ),
          );
        }),
      ),
    ),
  );
  if (T) {
    var own = T.rules || [],
      rev = T.reviewers || [];
    root.append(
      sec(
        'Rules for this topic',
        own.length
          ? tbl(
              ['Priority', 'Rule', ''],
              own.map(function (x, i) {
                return h(
                  'tr',
                  null,
                  td(x.pri),
                  td(x.text),
                  td(
                    btn(
                      'Delete',
                      guard(function () {
                        return patch('topics', T.id, {
                          rules: own.filter(function (_, j) {
                            return j !== i;
                          }),
                        });
                      }),
                      'danger',
                    ),
                  ),
                );
              }),
            )
          : h('p', { class: 'empty', text: 'None yet.' }),
        h(
          'div',
          { style: 'margin-top:8px' },
          btn('Add rule', function () {
            openForm(
              'Add topic rule',
              [
                { id: 'pri', label: 'Priority', type: 'select', options: ['High', 'Medium', 'Low'] },
                { id: 'text', label: 'Rule' },
              ],
              'Add',
              function (v) {
                if (!v.text) throw new Error('Write the rule.');
                return patch('topics', T.id, { rules: own.concat([{ pri: v.pri, text: v.text }]) });
              },
            );
          }),
        ),
      ),
    );
    root.append(
      sec(
        'Named reviewers',
        h('p', {
          class: 'small mute',
          text: 'Add a reader only if the reviewer cannot know them unprompted: a named regulator, the executive who will push back on this spend, a vendor the board names, a specific threat actor.',
        }),
        rev.length
          ? rev.map(function (x, i) {
              return h(
                'div',
                { class: 'check' },
                h('div', { class: 't', text: 'Review as if ' + x + ' will read it.' }),
                btn(
                  'Remove',
                  guard(function () {
                    return patch('topics', T.id, {
                      reviewers: rev.filter(function (_, j) {
                        return j !== i;
                      }),
                    });
                  }),
                  'danger',
                ),
              );
            })
          : h('p', { class: 'empty', text: 'None yet.' }),
        h(
          'div',
          { style: 'margin-top:8px' },
          btn('Add reviewer', function () {
            openForm(
              'Add reviewer',
              [
                {
                  id: 'who',
                  label: 'Review as if \u2026 will read it',
                  placeholder: 'a regulator who audits supplier controls',
                },
              ],
              'Add',
              function (v) {
                if (!v.who) throw new Error('Say who.');
                return patch('topics', T.id, { reviewers: rev.concat([v.who]) });
              },
            );
          }),
        ),
      ),
    );
  }
  return root;
};
