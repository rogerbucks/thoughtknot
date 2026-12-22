/* ---------- capture from a Claude chat (spec/11) ----------
 A Claude chat that can use the person's artifacts leaves a thought as one new record: {text, for, state: 'arrived'}.
 The app takes it into the Inbox the next time it is open. Only the words, the workspace name and the time are
 read. Everything else on the record is dropped, so a chat can never say what a breakdown made or what is checked. */
var CHATIN = { busy: false, failed: false };

function chatArrivals() {
  return (S.caps || []).filter(function (c) {
    return c._home === 'p' && c.state === 'arrived';
  });
}
/* the workspace a thought is for: the one named, or the only one there is. Otherwise '', and the Inbox asks. */
function chatFor(name) {
  var ws = S.topics.filter(function (t) {
      return canChange(t) && !isScratch(t.id);
    }),
    want = str(name).trim().toLowerCase(),
    hit = ws.filter(function (t) {
      return str(t.name).trim().toLowerCase() === want;
    });
  if (want) return hit.length === 1 ? hit[0].id : '';
  return ws.length === 1 ? ws[0].id : '';
}
/* one arrival as a clean capture with its to-do. An id the app would not make itself is replaced. */
function chatTakeOps(c, inbox) {
  var ok = /^[A-Za-z0-9]{6,40}$/.test(c.id),
    id = ok ? c.id : uid(),
    pid = id + 'plan',
    ws = chatFor(c.for),
    text = typeof c.text === 'string' ? c.text.trim() : '',
    made = +c.createdAt > 0 && +c.createdAt <= now() ? +c.createdAt : now(),
    long = text.length > CAP_MAX,
    old = capPath('captures', c.id, inbox.id),
    ops = [],
    rec = {
      topic: inbox.id,
      fromTopic: ws,
      text: text,
      via: 'chat',
      by: 'claude',
      uid: S.me || '',
      state: text && !long ? 'new' : 'failed',
      plan: pid,
      made: [],
      createdAt: made,
    };
  if (!text) rec.title = 'A thought with no words';
  if (!text) rec.err = 'It arrived with no words. Delete it, and ask Claude to capture the thought again.';
  if (long) rec.err = 'It is longer than ' + CAP_MAX + ' characters. Break down again reads the first part only.';
  capNew(ops, 'captures', id, rec);
  rec.rev = (c.rev || 0) + 1;
  if (ok) ops[0].undo = { set: old, data: bare(c) };
  else ops.push({ del: old, undo: { set: old, data: bare(c) } });
  if (text)
    capNew(ops, 'plans', pid, {
      topic: ws || inbox.id,
      pri: 'Medium',
      action: 'Break down: "' + trunc(text.replace(/\s+/g, ' '), 60) + '"',
      why: 'Captured from a Claude chat, not taken apart yet',
      where: 'Inbox',
      when: '',
      status: 'Open',
      note: '',
      capture: id,
      at: { k: 'el', id: id },
      createdAt: now(),
    });
  return ops;
}
/* Two open copies of the app may both see an arrival. The stored copy is read again first, and the to-do has a fixed
   id, so a thought is never taken in twice. */
function chatTake(c, inbox) {
  return S.db
    .doc('captures/' + c.id)
    .get()
    .then(function (sn) {
      var d = sn && sn.exists ? sn.data() : null;
      if (!d || d.state !== 'arrived') return;
      return capRunOps(
        chatTakeOps(Object.assign({}, d, { id: c.id, _home: 'p' }), inbox),
        'Take in a thought from a chat',
        'ai',
      );
    });
}
function chatTakeAll() {
  if (CHATIN.busy || CHATIN.failed || !inboxAllLoaded() || INBOX.busy) return Promise.resolve();
  var list = chatArrivals();
  if (!list.length) return Promise.resolve();
  CHATIN.busy = true;
  return ensureScratch()
    .then(function (inbox) {
      return list.reduce(function (p, c) {
        return p.then(function () {
          return chatTake(c, inbox);
        });
      }, Promise.resolve());
    })
    .catch(function (e) {
      /* the thought stays as it arrived, and the next time the app opens it is tried again */
      CHATIN.failed = true;
      writeFailed('Taking in a thought from a Claude chat', e);
    })
    .then(function () {
      CHATIN.busy = false;
      render();
    });
}
/* ---------- teaching a chat ---------- */
function chatWords() {
  return [
    'When I say "capture this", save my thought in my ThoughtKnot app.',
    '',
    '1. Find my artifact named "' + document.title + '" with your artifact tools. Use only one that I own.',
    '2. Write one new document to its database. The path is `' + pPath('captures') + '/<id>`.',
    '   Make up a new id: "chat" and 12 random small letters and digits.',
    '3. Set exactly this:',
    '   `{"text": "<my words>", "for": "<workspace>", "state": "arrived", "createdAt": <now, in milliseconds>}`',
    '   - text: my words, as I said them. If I ask you to capture the conversation, write a short, true summary instead.',
    '   - for: the workspace I name. Leave it empty if I name none.',
    '4. If the id is taken, make up another. Never change or delete a document that is already there, and read no others.',
    '5. Tell me in one line that it is saved. If you cannot write to the app, say so and give me the text to paste.',
    '',
    'A thought is never official. The app breaks it down, and I check what comes out.',
  ].join('\n');
}
function chatDialog() {
  var words = chatWords(),
    ta = h('textarea', { id: 'chatWords', rows: 14, readonly: true, 'aria-label': 'Words for Claude' }),
    msg = h('p', { class: 'small', role: 'status' });
  ta.value = words;
  var copy = h('button', {
    class: 'btn primary',
    type: 'button',
    id: 'chatCopy',
    text: 'Copy',
    onclick: function () {
      var p =
        navigator.clipboard && navigator.clipboard.writeText
          ? navigator.clipboard.writeText(words)
          : Promise.reject(new Error('no clipboard'));
      p.then(
        function () {
          msg.textContent =
            'Copied. Paste it into a Claude chat, or into a Claude project\u2019s instructions to keep it.';
        },
        function () {
          ta.focus();
          ta.select();
          msg.textContent = 'Copying is blocked here. The words are selected: copy them with your keyboard.';
        },
      );
    },
  });
  modal(
    'Capture from a Claude chat',
    h(
      'div',
      { class: 'stack' },
      h('p', {
        text: 'Give these words to Claude once. Then say "capture this" in that chat, and the thought comes here.',
      }),
      h('p', {
        class: 'small mute',
        text: 'The chat needs access to your artifacts. Thoughts arrive the next time ThoughtKnot is open. The words hold your private store\u2019s address, which only your own Claude can use.',
      }),
      ta,
      msg,
      h('div', { class: 'frow' }, copy),
    ),
  );
}
wrapView('inbox', function (root) {
  var at = root && root.querySelector && root.querySelector('#capNew');
  if (at)
    at.after(
      h('button', {
        class: 'btn',
        type: 'button',
        id: 'chatSetup',
        text: 'Capture from a Claude chat\u2026',
        onclick: chatDialog,
      }),
    );
  return root;
});
var drawBeforeChat = draw;
draw = function () {
  drawBeforeChat.apply(this, arguments);
  if (!CHATIN.busy && !CHATIN.failed && S.loaded && S.loaded.caps && chatArrivals().length) setTimeout(chatTakeAll, 0);
};
