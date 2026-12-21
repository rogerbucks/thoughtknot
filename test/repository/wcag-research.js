// The research app's views for test/wcag.test.js. Chrome opens the built page over the mock artifact runtime, so each
// view is drawn as a person sees it. The drawn page then goes to the same audit as every other host's, through jsdom.
import { chromium } from 'playwright-core';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { darkScheme, pageStyleFor } from './wcag.js';
import { build } from '../../packages/research/build.mjs';

const APP = fileURLToPath(new URL('../../packages/research/', import.meta.url));

/** The research app's views this file checks, by the address that opens each one. */
export const RESEARCH_VIEWS = ['overview', 'board', 'research', 'settings'];

/** Each view drawn in Chrome for `theme`: {view: html}, scripts taken out so jsdom only reads the page. */
export async function researchViews(chrome, theme) {
  const dir = mkdtempSync(join(tmpdir(), 'research-wcag-'));
  copyFileSync(join(APP, 'tests/mock.js'), join(dir, 'mock.js'));
  const page = build();
  writeFileSync(join(dir, 'index.html'), page.replace('<script>', '<script src="mock.js"></script><script>'));
  const browser = await chromium.launch({ executablePath: chrome });
  try {
    const drawn = {};
    for (const view of RESEARCH_VIEWS) {
      const tab = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: theme });
      await tab.goto(`file://${dir}/index.html#${view}`);
      await tab.waitForSelector('#view *');
      await tab.waitForTimeout(500);
      drawn[view] = await tab.evaluate(() => {
        for (const s of document.querySelectorAll('script')) s.remove();
        return `<!doctype html>${document.documentElement.outerHTML}`;
      });
      await tab.close();
    }
    return drawn;
  } finally {
    await browser.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * A drawn view with its style sheets set for `theme`: {page, background}. The app writes its dark scheme as
 * `:root:not([data-theme="light"])` with a forced `:root[data-theme="dark"]` copy; the audit reads the plain form.
 * Modules add their own style tags after the first, such as the default interface's colours. So the audit joins
 * every sheet in page order, and the page keeps only the joined one.
 */
export function researchPage(html, theme) {
  const sheets = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)];
  const { css, ground } = interfaceColours(
    sheets
      .map((s) => s[1])
      .join('\n')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replaceAll('(prefers-color-scheme:dark)', '(prefers-color-scheme: dark)')
      .replaceAll(':root:not([data-theme="light"])', ':root')
      .replace(/:root\[data-theme="dark"\][^{]*\{[^}]*\}/g, ''),
    /<body[^>]*\bclass="[^"]*\bui2\b/.test(html),
  );
  const { style, variables } = pageStyleFor(css, theme);
  let page = html.replace(sheets[0][0], `<style>${style}</style>`);
  for (const s of sheets.slice(1)) page = page.replace(s[0], '');
  return { page, background: variables[ground] ?? variables['--bg'] };
}

/**
 * The default interface keeps its colours on `body.ui2`, light and dark. When the drawn body wears that class, the
 * audit reads those colours as the page's own. Every dark block is joined into one, since the audit reads one.
 */
function interfaceColours(text, ui2) {
  let css = ui2 ? text.replaceAll(':root body.ui2{', ':root{').replace(/(^|[}\s])body\.ui2\{--/g, '$1:root{--') : text;
  const dark = [];
  for (let block = darkScheme(css); block; block = darkScheme(css)) {
    dark.push(block[1].slice(block[1].indexOf('{') + 1, -1));
    css = css.replace(block[0], '');
  }
  if (dark.length) css += `@media (prefers-color-scheme: dark){:root{${dark.join(';')}}}`;
  return { css, ground: ui2 ? '--tk-ground' : '--bg' };
}
