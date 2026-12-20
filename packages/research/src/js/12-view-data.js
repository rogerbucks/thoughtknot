VIEWS.data = function () {
  if (!T) return noTopic();
  var st = stats(),
    root = h('div', { class: 'stack' });
  root.append(
    sec(
      'Master data',
      statusBar(st),
      h('p', { class: 'sowhat', text: countLine() + '. One fact lives here once. Other views point back to it.' }),
      h(
        'div',
        { class: 'row', style: 'margin-top:10px' },
        KINDS.map(function (k) {
          return h('button', {
            class: 'btn',
            type: 'button',
            onclick: function () {
              itemForm(k[0]);
            },
            text: 'Add ' + k[1].split(' ')[0].toLowerCase().replace(/s$/, ''),
          });
        }),
        h('span', { class: 'sp' }),
        btn('Data model', modelPanel),
        legend(),
      ),
    ),
  );
  KINDS.forEach(function (k) {
    var list = I.filter(function (i) {
      return i.kind === k[0];
    }).sort(function (a, b) {
      return String(a.ref).localeCompare(String(b.ref), undefined, { numeric: true });
    });
    root.append(
      sec(
        k[1],
        list.length
          ? tbl(
              ['Ref', 'Name (code)', 'Owner', 'Version', 'As of', 'Impact', 'Status', 'Source', ''],
              list.map(function (i) {
                return h(
                  'tr',
                  null,
                  td(h('span', { class: 'mono', text: i.ref })),
                  td(
                    h('b', { text: (i.key ? '\u2605 ' : '') + i.name }),
                    i.code ? h('span', { class: 'mono', text: ' (' + i.code + ')' }) : null,
                    i.own
                      ? h('div', null, h('span', { class: 'pill gov', text: 'my suggestion, not a standard' }))
                      : null,
                    akaList(i.aka).length
                      ? h('div', { class: 'small mute', text: 'Also: ' + akaList(i.aka).join(', ') })
                      : null,
                    i.definition ? h('div', { class: 'small', text: i.definition }) : null,
                    i.note ? h('div', { class: 'small mute', text: i.note }) : null,
                  ),
                  td(i.owner || '\u2013'),
                  td(i.version || '\u2013'),
                  td(i.asOf || '\u2013'),
                  td(i.impact || 'Medium'),
                  td(
                    pill(i.status),
                    i.verifiedAt ? h('div', { class: 'small mute', text: 'checked ' + i.verifiedAt }) : null,
                  ),
                  td(i.url ? ext(i.url, 'link') : '\u2013'),
                  td(
                    h(
                      'div',
                      { class: 'acts' },
                      S.sample
                        ? btn('Verify', function () {
                            verifyItem(i);
                          })
                        : null,
                      i.status === 'official'
                        ? null
                        : btn('Confirm', function () {
                            confirmItem(i, i);
                          }),
                      btn('Edit', function () {
                        itemForm(i.kind, i);
                      }),
                      btn(
                        'Delete',
                        function () {
                          askConfirm(
                            'Delete item',
                            'Delete "' + i.name + '" and its relationships?',
                            'Delete',
                            function () {
                              return Promise.all(
                                R.filter(function (r) {
                                  return r.from === i.id || r.to === i.id;
                                }).map(function (r) {
                                  return del('relations', r.id);
                                }),
                              ).then(function () {
                                return del('items', i.id);
                              });
                            },
                          );
                        },
                        'danger',
                      ),
                    ),
                  ),
                );
              }),
            )
          : h('p', { class: 'empty', text: 'None yet.' }),
      ),
    );
  });
  return root;
};
function itemForm(kind, it) {
  var kd = KINDS.filter(function (k) {
    return k[0] === kind;
  })[0];
  openForm(
    it ? 'Edit item' : 'Add ' + kd[1].toLowerCase(),
    [
      { id: 'name', label: 'Name', value: it ? it.name : '', hint: 'Name first. The code goes in its own field.' },
      { id: 'code', label: 'Code', value: it ? it.code : '' },
      {
        id: 'definition',
        label: 'Definition',
        type: 'textarea',
        value: it ? it.definition || (kind === 'term' ? it.note : '') || '' : '',
        hint: 'What it means, in plain English. Say whose definition it is in the note or source link.',
      },
      {
        id: 'aka',
        label: 'Also known as',
        value: it ? akaList(it.aka).join(', ') : '',
        hint: 'Other names and acronyms, separated by commas. Search and duplicate checks use them.',
      },
      { id: 'owner', label: 'Owner', value: it ? it.owner : '' },
      { id: 'version', label: 'Version', value: it ? it.version : '' },
      {
        id: 'asOf',
        label: 'Version date',
        type: 'date',
        value: it && /^\d{4}-\d{2}-\d{2}$/.test(it.asOf || '') ? it.asOf : '',
      },
      { id: 'url', label: 'Source link', type: 'url', value: it ? it.url : '', placeholder: 'https://' },
      {
        id: 'impact',
        label: 'Impact',
        type: 'select',
        options: ['High', 'Medium', 'Low'],
        value: it ? it.impact : 'Medium',
        hint: 'High means it affects accuracy or legal use.',
      },
      {
        id: 'status',
        label: 'Label',
        type: 'select',
        options: [
          ['not checked', 'Not checked'],
          ['my link', 'My link (unofficial)'],
        ],
        value: it && it.status === 'my link' ? 'my link' : 'not checked',
        hint: 'To mark official, use Confirm on the table. Changing details of an official item drops it back to not checked.',
      },
      { id: 'key', type: 'check', label: 'Key item for the main use case (shows a star)', value: it && it.key },
      { id: 'own', type: 'check', label: 'My suggestion, not a standard', value: it && it.own },
      {
        id: 'note',
        label: 'Note',
        type: 'textarea',
        value: it ? (kind === 'term' && !it.definition ? '' : it.note) : '',
      },
    ],
    'Save',
    function (v) {
      if (!v.name) throw new Error('Name is required.');
      var dup = findItem(v.name) || akaList(v.aka).map(findItem).filter(Boolean)[0];
      if (dup && (!it || dup.id !== it.id))
        throw new Error('"' + dup.name + '" already uses that name. Edit it instead, or pick another name.');
      if (v.url && !/^https:\/\//.test(v.url)) throw new Error('The source link must start with https://');
      var o = {
        topic: T.id,
        kind: kind,
        name: v.name,
        code: v.code,
        owner: v.owner,
        version: v.version,
        asOf: v.asOf,
        url: v.url,
        impact: v.impact,
        key: v.key,
        own: v.own,
        note: v.note,
        definition: v.definition,
        aka: akaList(v.aka),
      };
      if (it) {
        var changed = ['name', 'owner', 'version', 'asOf', 'url'].some(function (f) {
          return String(it[f] || '') !== String(o[f] || '');
        });
        o.ref = it.ref;
        o.createdAt = it.createdAt;
        o.status = it.status === 'official' && !changed ? 'official' : v.status;
        o.verifiedAt = o.status === 'official' ? it.verifiedAt : '';
        return put('items', it.id, o);
      }
      var n =
        I.filter(function (i) {
          return i.kind === kind;
        }).reduce(function (m, i) {
          return Math.max(m, parseInt(String(i.ref).slice(1), 10) || 0);
        }, 0) + 1;
      o.ref = kd[2] + n;
      o.status = v.status;
      o.createdAt = now();
      return put('items', uid(), o);
    },
  );
}
