// The research app's views for test/wcag.test.js. Chrome opens the built page over the mock artifact runtime, so each
// view is drawn as a person sees it. The drawn page then goes to the same audit as every other host's, through jsdom.
import { chromium } from 'playwright-core';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageStyleFor } from './wcag.js';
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
 * A drawn view with its style sheet set for `theme`: {page, background}. The app writes its dark scheme as
 * `:root:not([data-theme="light"])` with a forced `:root[data-theme="dark"]` copy; the audit reads the plain form.
 */
export function researchPage(html, theme) {
  const sheet = /<style>([\s\S]*?)<\/style>/.exec(html);
  const plain = sheet[1]
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replaceAll('(prefers-color-scheme:dark)', '(prefers-color-scheme: dark)')
    .replace(':root:not([data-theme="light"])', ':root')
    .replace(/:root\[data-theme="dark"\]\{[^}]*\}/, '');
  const { style, variables } = pageStyleFor(plain, theme);
  return { page: html.replace(sheet[0], `<style>${style}</style>`), background: variables['--bg'] };
}
