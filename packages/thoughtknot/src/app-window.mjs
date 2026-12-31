// Tells the user's own app window from an assistant. Both call the same tools, and some hosts show an assistant the
// tools that are meant for the window. The window sends a pass that it was given with its page. This stops an assistant
// from using the window's tools by accident. One that can read the page can read the pass too, so it proves nothing.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const FILE = 'app-window-pass';
const isPass = (text) => /^[0-9a-f]{64}$/.test(text);
/** For a folder that can't be written. Windows opened before a restart then act as an assistant until opened again. */
const spare = crypto.randomBytes(32).toString('hex');

function readPass(file) {
  try {
    const text = fs.readFileSync(file, 'utf8').trim();
    return isPass(text) ? text : null;
  } catch {
    return null;
  }
}

/** The pass is kept in a file, so a window that is open while the plugin restarts still works. */
export function windowPass(configDir) {
  const file = path.join(configDir, FILE);
  const kept = readPass(file);
  if (kept) return kept;
  try {
    fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
    // Written whole under another name first, so a second plugin that starts now never reads half of it.
    const draft = `${file}.${crypto.randomUUID()}`;
    try {
      fs.writeFileSync(draft, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
      try {
        fs.linkSync(draft, file);
      } catch {
        // There is a file already, or this disk has no links.
        if (!readPass(file)) fs.renameSync(draft, file);
      }
    } finally {
      fs.rmSync(draft, { force: true });
    }
    return readPass(file) ?? spare;
  } catch {
    return spare;
  }
}

export function isWindowPass(configDir, given) {
  if (typeof given !== 'string' || !isPass(given)) return false;
  const known = readPass(path.join(configDir, FILE)) ?? spare;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(known));
}

/** The page of the app, with the pass in it. It must stay out of the page's cache and of every answer to a tool. */
export const withWindowPass = (html, configDir) =>
  html.replace('<head>', () => `<head><script>window.__TK_WINDOW_PASS__="${windowPass(configDir)}";</script>`);
