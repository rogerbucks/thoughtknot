// Opens a page in Chrome, and counts what the page does. Chrome's own protocol is enough for that.
/* global document, WebSocket -- `document` is in the page, and Node has WebSocket by itself */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { stepsIn } from './steps.mjs';

const PLACES = [
  process.env.CHROME_BIN,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function startChrome(dir) {
  const file = PLACES.find((one) => one && fs.existsSync(one));
  if (!file) throw new Error('Chrome was not found. Set CHROME_BIN to its program file.');
  const profile = path.join(dir, 'chrome');
  const flags = ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--window-size=1440,900'];
  const chrome = spawn(
    file,
    [...flags, '--no-sandbox', '--disable-background-networking', `--user-data-dir=${profile}`, 'about:blank'],
    { stdio: 'ignore' },
  );
  const said = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200 && !fs.existsSync(said); i += 1) await pause(50);
  await pause(50);
  const [port, at] = fs.readFileSync(said, 'utf8').split('\n');
  return { chrome, address: `ws://127.0.0.1:${port}${at}` };
}

/** A page that is signed in. `counted` runs a job in it and gives what that took. */
export async function openBrowser(dir, { base, cookie }) {
  const { chrome, address } = await startChrome(dir);
  const socket = new WebSocket(address);
  await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: reject }));
  const waiting = new Map();
  const heard = new Map();
  let nth = 0;
  socket.onmessage = ({ data }) => {
    const { id, method, params, result, error } = JSON.parse(data);
    if (!id) {
      const listener = heard.get(method);
      if (typeof listener === 'function') listener(params);
      return;
    }
    const { resolve, reject } = waiting.get(id);
    waiting.delete(id);
    if (error) reject(new Error(error.message));
    else resolve(result);
  };
  const send = (method, params = {}, sessionId = undefined) =>
    new Promise((resolve, reject) => {
      waiting.set((nth += 1), { resolve, reject });
      socket.send(JSON.stringify({ id: nth, method, params, sessionId }));
    });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const ask = (method, params) => send(method, params, sessionId);
  await Promise.all(['Page', 'Network', 'Profiler', 'Runtime'].map((name) => ask(`${name}.enable`)));
  const [name, value] = cookie.split('=');
  await ask('Network.setCookie', { name, value, url: base });
  await ask('Profiler.startPreciseCoverage', { callCount: true, detailed: true });

  const open = new Set();
  let lastAsked = 0;
  heard.set('Network.requestWillBeSent', ({ requestId, type }) => {
    // This one never ends.
    if (type !== 'EventSource') open.add(requestId);
    lastAsked = Date.now();
  });
  for (const end of ['Network.loadingFinished', 'Network.loadingFailed'])
    heard.set(end, ({ requestId }) => {
      open.delete(requestId);
      lastAsked = Date.now();
    });

  const run = async (fn, ...given) => {
    const expression = `(${fn})(...${JSON.stringify(given)})`;
    const { result, exceptionDetails: bad } = await ask('Runtime.evaluate', {
      ...{ expression, awaitPromise: true, returnByValue: true, userGesture: true },
    });
    if (bad) throw new Error(bad.exception?.description ?? bad.text);
    return result.value;
  };
  const look = () =>
    run(() => `${document.readyState} ${document.querySelectorAll('*').length} ${document.body?.textContent.length}`);
  /** Until nothing was asked of the server and nothing on the page changed for a while. */
  const settle = async () => {
    let was = '';
    let calm = 0;
    for (let i = 0; i < 600 && calm < 4; i += 1) {
      await pause(100);
      const now = await look().catch(() => 'changing');
      calm = now === was && open.size === 0 && Date.now() - lastAsked > 300 ? calm + 1 : 0;
      was = now;
    }
    if (calm < 4) throw new Error('The page did not come to rest within a minute.');
  };

  const counted = async (job) => {
    await ask('Profiler.takePreciseCoverage');
    const drawn = { styled: 0, laidOut: 0 };
    heard.set('Tracing.dataCollected', ({ value: events }) => {
      for (const { name: what, args } of events) {
        if (what === 'UpdateLayoutTree') drawn.styled += args.elementCount ?? 0;
        if (what === 'Layout') drawn.laidOut += args.beginData?.dirtyObjects ?? 0;
      }
    });
    await send('Tracing.start', {
      ...{ transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline'] } },
    });
    await job();
    await settle();
    const over = new Promise((resolve) => heard.set('Tracing.tracingComplete', resolve));
    await send('Tracing.end');
    await over;
    const { result } = await ask('Profiler.takePreciseCoverage');
    return { steps: stepsIn(result, base), ...drawn };
  };

  const mouse = (type, x, y, more = {}) =>
    ask('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...more });
  return {
    run,
    settle,
    counted,
    mouse,
    go: (at) => ask('Page.navigate', { url: base + at }),
    press: async (x, y) => {
      await mouse('mousePressed', x, y);
      await mouse('mouseReleased', x, y);
    },
    type: (text) => ask('Input.insertText', { text }),
    picture: async (file) => {
      const { data } = await ask('Page.captureScreenshot');
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    },
    close: async () => {
      const gone = new Promise((resolve) => chrome.once('exit', resolve));
      await send('Browser.close').catch(() => {});
      await gone;
    },
  };
}
