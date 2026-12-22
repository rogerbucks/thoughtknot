// Keeping the sound of a recording, its timeline, and giving a piece another time. The browser's own recorder
// is used, so the sound is real. Its size and length differ each run and are never printed.
/** A microphone that hears one steady tone, so the recorder has real sound to keep on any machine. alone: no dictation. */
const mic = (alone) => {
  window.__noDict = alone;
  navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new AudioContext();
    const tone = ctx.createOscillator();
    const to = ctx.createMediaStreamDestination();
    tone.connect(to);
    tone.start();
    return to.stream;
  };
};
(async () => {
  const kit = await require('./fixtures/note-kit.cjs')();
  const { b, errs, start, open, says, body, shows, say, press, undo, close, fits, settle } = kit;
  const voice = async (p, n = 0) => (await body(p)).filter((x) => x.t === 'voice')[n];
  const parts = (p) => p.evaluate(() => Object.keys(__store.sounds || {}).length);
  const marks = (p) =>
    p.evaluate(() =>
      ['.tk-tlnow', '.tk-tllater'].map((c) =>
        [...document.querySelectorAll(c)].map(
          (e) => (e.closest('.tk-volist') ? e.querySelector('.tk-vowords') : e.querySelector('.tk-pzname')).textContent,
        ),
      ),
    );
  const slide = async (p, sel, v) => {
    await p.$eval(
      sel,
      (e, x) => {
        e.value = x;
        e.dispatchEvent(new Event('input', { bubbles: true }));
        e.dispatchEvent(new Event('change', { bubbles: true }));
      },
      v,
    );
    await settle(p);
  };
  // the recorder needs a moment of real time to hear anything
  const heard = (p) =>
    p.evaluate(async () => {
      const from = performance.now();
      while (performance.now() - from < 400) await new Promise(requestAnimationFrame);
    });

  const { ctx, p } = await start({ init: [mic] });
  await open(p);
  await p.evaluate(() => __at(0));
  console.log('off at first', await p.isChecked('#tkPzSound'));
  await press(p, '#tkPzSound');
  await p.waitForFunction(() => /kept too/.test((document.querySelector('#tkNoteSay span') || {}).textContent));
  console.log('switched on', await p.isChecked('#tkPzSound'), '|', await says(p));

  // ---------- talking with sound ----------
  const talk = async (from, lines, end) => {
    await p.evaluate((t) => __at(t), from);
    await press(p, '#tkPzTalk');
    await p.waitForFunction(() => __snd.set.on && __snd.set.on.rec);
    for (const [t, w] of lines) await say(p, t, w);
    await heard(p);
    await p.evaluate((t) => __at(t), end);
    await press(p, '#tkPzTalk');
    await p.waitForFunction(() => /Recording kept/.test((document.querySelector('#tkNoteSay span') || {}).textContent));
    await settle(p);
  };
  const type = async (t, w) => {
    await p.evaluate((x) => __at(x), t);
    await press(p, '#tkPzType');
    await p.keyboard.type(w);
    await press(p, '#tkNoteTitle');
  };
  await p.evaluate(() => __at(0));
  await press(p, '#tkPzTalk');
  await p.waitForFunction(() => __snd.set.on && __snd.set.on.rec);
  await say(p, 4, 'Nobody owns the exceptions.');
  await type(6, 'Ask Finance');
  await say(p, 12, 'So the review is late.');
  await type(14, 'Tell the auditor');
  await heard(p);
  await p.evaluate(() => __at(20));
  await press(p, '#tkPzTalk');
  await p.waitForFunction(() => /Recording kept/.test((document.querySelector('#tkNoteSay span') || {}).textContent));
  const v = await voice(p);
  console.log(
    'kept',
    v.p.length,
    'phrases,',
    v.secs,
    's | sound',
    v.a.parts,
    'part,',
    v.a.secs,
    's |',
    /^audio\//.test(v.a.type),
  );
  console.log(
    'stored',
    await parts(p),
    'part, in the private store only',
    await p.evaluate(() => !Object.keys(__store).some((k) => /^shared_sound/.test(k))),
  );

  // ---------- the timeline ----------
  const line = '[data-t="voice"] [data-k="line"]';
  await slide(p, line, 7);
  console.log('at 0:07', JSON.stringify(await marks(p)), '|', await p.getAttribute(line, 'aria-valuetext'));
  await press(p, '.tk-pz:has-text("Tell the auditor") button.tk-pzwhen');
  console.log('a piece’s own moment', JSON.stringify(await marks(p)));
  await press(p, '[data-t="voice"] [data-k="all"]');
  console.log('the whole note', JSON.stringify(await marks(p)));
  // the test sound is shorter than the clock says, so playing from the start soon ends by itself
  await p.click('[data-t="voice"] [data-k="play"]');
  await p.waitForSelector('[data-k="play"][title="Pause"]');
  console.log('plays');
  await p.waitForSelector('[data-k="play"][title="Play"]');
  await settle(p);
  console.log('ended', JSON.stringify(await marks(p)), '|', await p.isVisible('[data-k="all"]'));

  // ---------- another time, another recording ----------
  await talk(30, [[33, 'A second thought.']], 40);
  console.log('two recordings', JSON.stringify(await shows(p)));
  const cue = async (w) => {
    const all = await body(p);
    const q = all.find((x) => x.text === w).cue;
    return q
      ? 'recording ' + (all.filter((x) => x.t === 'voice').findIndex((x) => x.id === q.tl) + 1) + ' at ' + q.t
      : 'none';
  };
  const row = '.tk-pz:has-text("Ask Finance")';
  await press(p, row + ' [data-k="time"]');
  await slide(p, '#tkPzTiming input', 10);
  console.log('moved to', await cue('Ask Finance'), '|', await says(p));
  await p.selectOption('#tkPzTiming select', { index: 2 });
  await settle(p);
  console.log('other recording', await cue('Ask Finance'));
  await press(p, '[data-t="voice"] li:has-text("review is late") button.tk-votime');
  console.log('pressed a time', await cue('Ask Finance'), '|', await says(p));
  await undo(p);
  console.log('undone', await cue('Ask Finance'));
  await p.selectOption('#tkPzTiming select', { index: 0 });
  await settle(p);
  console.log('no recording', await cue('Ask Finance'), '|', await says(p));
  await press(p, row + ' [data-k="time"]');
  console.log('closed', (await p.$('#tkPzTiming')) === null);

  // ---------- deleting the sound keeps the words ----------
  await press(p, '[data-t="voice"] [data-k="drop"]');
  const cut = await voice(p);
  console.log('sound deleted', !cut.a, cut.p.length, 'phrases |', await says(p), '| parts left', await parts(p));
  await undo(p);
  console.log('undone', !!(await voice(p)).a);

  // ---------- tidying up ----------
  const tidy = async (day) => {
    await p.evaluate((s) => __at(s), day * 86400);
    await p.evaluate(() => __snd.tidy());
    await settle(p);
    return parts(p);
  };
  console.log('in use, a year on', await tidy(365));
  await press(p, '[data-t="voice"] [data-k="drop"]');
  console.log('unused: day 1', await tidy(366), '| day 20', await tidy(385), '| day 32', await tidy(398));
  // a page closed while recording: the next start ties the sound to its note
  await p.evaluate(() => {
    const id = Object.keys(__store.soundlist)[0];
    const n = __store.boardels.a;
    __store.boardels.a = { ...n, body: n.body.filter((x) => !x.a) };
    __store.soundlist[id].open = true;
    __emit('boardels');
  });
  await settle(p);
  await p.evaluate(() => __snd.tidy());
  await settle(p);
  console.log('cut off, then found again', (await body(p)).filter((x) => x.a).length, 'recording with sound');
  await close(p);

  // ---------- no microphone ----------
  await p.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await open(p);
  await press(p, '#tkPzTalk');
  await say(p, 400 * 86400, 'Only words now.');
  await press(p, '#tkPzTalk');
  await p.waitForFunction(() => /Recording kept/.test((document.querySelector('#tkNoteSay span') || {}).textContent));
  console.log('refused', await says(p), '| on', await p.isChecked('#tkPzSound'), '|', (await body(p)).pop().p[0].x);
  await ctx.close();

  // ---------- no dictation, and a phone ----------
  const m = await start({
    touch: true,
    init: [mic, true],
  });
  await m.p.evaluate(() => localStorage.setItem('rb.sound', 'yes'));
  await open(m.p);
  await m.p.evaluate(() => __at(0));
  await press(m.p, '#tkPzTalk');
  await m.p.waitForFunction(() => __snd.set.on && __snd.set.on.rec);
  await heard(m.p);
  await m.p.evaluate(() => __at(9));
  await press(m.p, '#tkPzTalk');
  await m.p.waitForFunction(() => /Recording kept/.test((document.querySelector('#tkNoteSay span') || {}).textContent));
  await settle(m.p);
  const only = await voice(m.p);
  console.log('sound without words', !!only.a, only.p.length, 'phrases | phone fits', await fits(m.p));
  if (process.env.SHOT) await m.p.screenshot({ path: process.env.SHOT });
  console.log('page errors', errs.length, errs.join(' | '));
  await b.close();
})();
