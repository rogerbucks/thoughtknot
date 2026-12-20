/* ---------- Ask Claude: autopilot and chat ---------- */
S.chat = [];
S.draft = '';
S.log = [];
S.auto = false;
S.stop = false;
S.busy = false;
function logLine(t) {
  S.log.push(t);
  if (S.logEl) {
    S.logEl.append(h('li', { text: t }));
  }
}
function freshQs() {
  return S.db
    .collection('questions')
    .where('topic', '==', T.id)
    .get()
    .then(function (sn) {
      return sn.docs.map(function (d) {
        return Object.assign({}, d.data(), { id: d.id });
      });
    });
}
function completePass() {
  if (S.auto || !S.sample) return;
  S.auto = true;
  S.stop = false;
  S.log = [];
  if (S.logEl) S.logEl.replaceChildren();
  render();
  var tot = { ans: 0, items: 0, raised: 0 };
  function round(n) {
    if (S.stop || n > 2) return Promise.resolve();
    return freshQs().then(function (qs) {
      var open = qs.filter(function (q) {
        return q.state !== 'answered';
      });
      if (!open.length) {
        logLine('Queue is empty.');
        return;
      }
      var todo = open.filter(function (q) {
        return !q.result;
      });
      logLine(
        'Round ' + n + ': searching ' + todo.length + ' question' + (todo.length === 1 ? '' : 's') + ' (4 at a time).',
      );
      return pool(todo, 4, function (q) {
        if (S.stop) return Promise.resolve();
        return runQuestion(q).then(function () {
          logLine('Searched: ' + trunc(q.text, 70));
        });
      })
        .then(freshQs)
        .then(function (qs2) {
          var jobs = [],
            openN = qs2.filter(function (q) {
              return q.state !== 'answered';
            }).length;
          qs2
            .filter(function (q) {
              return q.state !== 'answered' && q.result;
            })
            .forEach(function (q) {
              var r = q.result;
              if (r.items && r.items.length && !r.itemsSaved) {
                jobs.push(function () {
                  return saveItems(q).then(function () {
                    tot.items += r.items.length;
                  });
                });
              }
              jobs.push(function () {
                var nr = Object.assign({}, r),
                  adds = [];
                arr(r.raised).forEach(function (x, i) {
                  if (!x.added && openN < CAP) {
                    openN++;
                    adds.push(i);
                  }
                });
                var chain = Promise.resolve();
                adds.forEach(function (i) {
                  chain = chain.then(function () {
                    return put('questions', uid(), {
                      topic: T.id,
                      text: r.raised[i].text,
                      why: r.raised[i].why,
                      state: 'open',
                      createdAt: now() + i,
                    }).then(function () {
                      tot.raised++;
                    });
                  });
                });
                return chain
                  .then(function () {
                    nr.raised = arr(r.raised).map(function (x, i) {
                      return adds.indexOf(i) >= 0 ? Object.assign({}, x, { added: true }) : x;
                    });
                    if (r.itemsSaved) nr.itemsSaved = true;
                    return patch('questions', q.id, { result: nr, state: 'answered', fstatus: 'not checked' });
                  })
                  .then(function () {
                    tot.ans++;
                    logLine('Answered: ' + trunc(q.text, 70));
                  });
              });
            });
          return jobs.reduce(function (a, f) {
            return a.then(f);
          }, Promise.resolve());
        })
        .then(function () {
          return round(n + 1);
        });
    });
  }
  return round(1)
    .then(function () {
      logLine(
        'Done. ' +
          tot.ans +
          ' answered, ' +
          tot.items +
          ' items saved, ' +
          tot.raised +
          ' new questions added. Everything is "not checked": confirm at the owner\'s source in Master data and Findings.',
      );
    })
    .catch(function (e) {
      logLine('Stopped: ' + ((e && e.message) || 'error'));
      handleErr(e);
    })
    .then(function () {
      S.auto = false;
      render();
    });
}
var CHAT_PRE =
  'You are the research assistant inside a research board app that follows a strict trust standard. You work on one topic. Use the tools to read the board and to change it: add_question, add_item, add_relationship, add_plan, add_note (a note on the board), and research (a live web search that records sources). get_board includes the person\'s own board notes and links: treat them as their working thoughts. Rules: never claim anything is official; everything you add is "not checked" or "my link" and the person confirms it at the owner\'s source. Keep the queue at or under ' +
  CAP +
  ' open questions. Name relationships with neutral verbs, never order words. Be brief, plain English, executive level. Use get_model to read the kinds, verbs and mapping strengths before adding items or links. Use get_standard to check what the research board standard says before advising on structure, labels, review or publishing. When you finish, say in two sentences what you changed and what is still unverified.';
function chatTools() {
  var find = findItem;
  return [
    {
      name: 'get_board',
      description: 'Read the whole board: items, relationships, open questions, findings.',
      inputSchema: { type: 'object', properties: {} },
      execute: function () {
        return boardJson();
      },
    },
    {
      name: 'add_question',
      description: 'Add a research question to the queue.',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string' }, why: { type: 'string' } },
        required: ['text'],
      },
      execute: function (a) {
        if (openQs().length >= CAP) throw new Error('Queue is full (' + CAP + ').');
        return put('questions', uid(), {
          topic: T.id,
          text: str(a.text),
          why: str(a.why),
          state: 'open',
          createdAt: now(),
        }).then(function () {
          return 'added';
        });
      },
    },
    {
      name: 'add_item',
      description:
        'Add a master data item as not checked. kind is one of the kinds in get_model (document, framework, term, plus any this workspace added). Give a plain definition and any other names (aka) when you know them.',
      inputSchema: {
        type: 'object',
        properties: {
          definition: { type: 'string' },
          aka: { type: 'array', items: { type: 'string' } },
          kind: { type: 'string' },
          name: { type: 'string' },
          code: { type: 'string' },
          owner: { type: 'string' },
          version: { type: 'string' },
          asOf: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['kind', 'name'],
      },
      execute: function (a) {
        var k = okKind(a.kind);
        if (find(a.name)) throw new Error('Already on the board.');
        var pre = KINDS.filter(function (y) {
            return y[0] === k;
          })[0][2],
          n =
            I.filter(function (i) {
              return i.kind === k;
            }).reduce(function (m, i) {
              return Math.max(m, parseInt(String(i.ref).slice(1), 10) || 0);
            }, 0) + 1;
        return put('items', uid(), {
          topic: T.id,
          kind: k,
          ref: pre + n,
          name: str(a.name),
          code: str(a.code),
          owner: str(a.owner),
          version: str(a.version),
          asOf: str(a.asOf),
          url: '',
          impact: 'Medium',
          status: 'not checked',
          key: false,
          own: false,
          note: str(a.note),
          definition: str(a.definition),
          aka: akaList(a.aka),
          createdAt: now(),
        }).then(function () {
          return 'added as not checked';
        });
      },
    },
    {
      name: 'add_relationship',
      description:
        'Connect two existing items by name with a neutral verb (maps to, implements, supersedes, depends on, contains). Saved as my link. why is required (one sentence). For maps to, give strength: exact, close, broader, narrower or related. Give sourceUrl when a source backs the link.',
      inputSchema: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          label: { type: 'string' },
          to: { type: 'string' },
          strength: { type: 'string' },
          why: { type: 'string' },
          sourceUrl: { type: 'string' },
        },
        required: ['from', 'label', 'to', 'why'],
      },
      execute: function (a) {
        if (!str(a.why)) throw new Error('Give why: one sentence on the reason for this link.');
        var f = find(a.from),
          t = find(a.to);
        if (!f || !t) throw new Error('Both items must already exist. Add them first.');
        if (ORDER_WORDS.test(a.label || '')) throw new Error('That label implies an order.');
        return put('relations', uid(), {
          topic: T.id,
          from: f.id,
          to: t.id,
          label: str(a.label),
          status: 'my link',
          note: 'added by assistant',
          strength: strengthOf(a.strength) ? a.strength : '',
          why: str(a.why),
          sourceUrl: /^https:\/\//.test(str(a.sourceUrl)) ? str(a.sourceUrl) : '',
          by: 'claude',
          createdAt: now(),
        }).then(function () {
          var w = relCheck(f, t, a.label, a.strength);
          return 'added as my link' + (w ? '. Model warning: ' + w : '');
        });
      },
    },
    {
      name: 'add_plan',
      description: 'Add a follow-up to the Plan.',
      inputSchema: {
        type: 'object',
        properties: { priority: { type: 'string' }, action: { type: 'string' }, why: { type: 'string' } },
        required: ['action'],
      },
      execute: function (a) {
        return put('plans', uid(), {
          topic: T.id,
          pri: ['High', 'Medium', 'Low'].indexOf(a.priority) >= 0 ? a.priority : 'Medium',
          action: str(a.action),
          why: str(a.why),
          where: '',
          when: '',
          status: 'Open',
          note: '',
          createdAt: now(),
        }).then(function () {
          return 'added';
        });
      },
    },
    {
      name: 'research',
      description:
        'Run a live web search on one question. Returns a short finding, sources and suggested items. Sources are recorded automatically. Result is not checked.',
      inputSchema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] },
      execute: function (a) {
        var p =
          'Topic: ' +
          T.name +
          '. Question: ' +
          str(a.question) +
          "\nPrefer the owner's own source. State only what search supports; say what you could not confirm. Return ONLY JSON: " +
          SCHEMA;
        return S.sample(p, { webSearch: true, modelTier: 'default', cache: false }).then(function (res) {
          var r = normResult(parseJson(res.text), res);
          return Promise.all(
            r.sources.map(function (x) {
              return addSource(x.url, x.title, x.owner, 'search');
            }),
          ).then(function () {
            return JSON.stringify({
              finding: r.finding,
              owner: r.owner,
              version: r.version,
              date: r.date,
              confidence: r.confidence,
              couldNotConfirm: r.couldNot,
              sources: r.sources.map(function (x) {
                return x.url;
              }),
              items: r.items,
            });
          });
        });
      },
    },
    noteTool(),
    stdTool(),
    modelTool(),
  ];
}
function sendChat(text, listEl) {
  if (!text || S.busy || !S.sample) return;
  S.busy = true;
  S.chat.push({ role: 'user', content: text });
  var bub = h('div', { class: 'bub a', text: 'Thinking\u2026' });
  listEl.append(h('div', { class: 'bub u', text: text }), bub);
  var msgs = [
    {
      role: 'user',
      content:
        CHAT_PRE +
        '\nTopic: ' +
        T.name +
        '. Scope: ' +
        JSON.stringify(T.w5 || {}) +
        '. Use get_board to see the current state.',
    },
    { role: 'assistant', content: 'Understood.' },
  ].concat(S.chat.slice(-12));
  S.sample(msgs, {
    tools: chatTools(),
    modelTier: 'complex',
    cache: false,
    onText: function (o) {
      bub.textContent = o.text || 'Thinking\u2026';
    },
  })
    .then(function (res) {
      var t = (res && res.text) || '';
      bub.textContent = t || '(no reply)';
      S.chat.push({ role: 'assistant', content: t || '(no reply)' });
    })
    .catch(function (e) {
      bub.textContent = (e && e.message) || 'That failed.';
      S.chat.pop();
      handleErr(e);
    })
    .then(function () {
      S.busy = false;
      var b = $('#chatSend');
      if (b) b.disabled = false;
    });
}
VIEWS.claude = function () {
  if (!T) return noTopic();
  var root = h('div', { class: 'stack' }),
    open = openQs().length;
  S.logEl = h('ul', { class: 'small' });
  S.log.forEach(function (t) {
    S.logEl.append(h('li', { text: t }));
  });
  root.append(
    sec(
      'Complete research with Claude',
      h(
        'div',
        { class: 'slots', role: 'img', 'aria-label': open + ' of ' + CAP + ' open' },
        (function () {
          var a = [];
          for (var n = 0; n < CAP; n++) a.push(h('span', { class: 'slot' + (n < open ? ' f' : '') }));
          return a;
        })(),
      ),
      h('p', {
        class: 'sowhat',
        text:
          'One click runs the loop: search every open question, save the items it finds, accept the answers, add the questions they raise. Two rounds at most, within the ' +
          CAP +
          '-question cap.',
      }),
      !S.sample ? h('p', { class: 'banner', text: 'Claude is not available in this view.' }) : null,
      h(
        'div',
        { class: 'row' },
        h('button', {
          class: 'btn primary',
          type: 'button',
          disabled: !S.sample || S.auto || !open,
          onclick: completePass,
          text: S.auto ? 'Working\u2026' : 'Complete a research pass',
        }),
        S.auto
          ? h('button', {
              class: 'btn',
              type: 'button',
              onclick: function () {
                S.stop = true;
                logLine('Stopping after the current search.');
              },
              text: 'Stop',
            })
          : null,
      ),
      S.logEl,
      h('p', {
        class: 'small mute',
        text: 'Nothing becomes official. Every result lands as not checked, with its sources recorded, until you confirm it.',
      }),
    ),
  );
  var list = h('div', { class: 'chatlist' });
  S.chat.forEach(function (m) {
    list.append(h('div', { class: 'bub ' + (m.role === 'user' ? 'u' : 'a'), text: m.content }));
  });
  var ta = h('textarea', {
    id: 'chatIn',
    rows: 2,
    placeholder:
      'Ask Claude to research, add items, connect them, or plan. For example: "Find the current version and add it to the board."',
  });
  ta.value = S.draft;
  ta.addEventListener('input', function () {
    S.draft = ta.value;
  });
  var send = h('button', {
    class: 'btn primary',
    id: 'chatSend',
    type: 'button',
    disabled: !S.sample || S.busy,
    text: 'Send',
    onclick: function () {
      var t = ta.value.trim();
      if (!t) return;
      ta.value = '';
      S.draft = '';
      send.disabled = true;
      sendChat(t, list);
    },
  });
  ta.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      send.click();
    }
  });
  root.append(
    sec(
      'Ask Claude',
      h('p', {
        class: 'sowhat',
        text: 'Claude can read the board, search the web, and add questions, items, relationships and plan rows. It cannot mark anything official.',
      }),
      list,
      h(
        'div',
        { class: 'row', style: 'margin-top:10px;align-items:flex-end' },
        h('div', { style: 'flex:1;min-width:220px' }, ta),
        send,
      ),
      h('p', {
        class: 'small mute',
        text: 'Send with the button, or Ctrl or Cmd plus Enter. The conversation is kept only while this page is open; the board changes are saved.',
      }),
    ),
  );
  return root;
};
