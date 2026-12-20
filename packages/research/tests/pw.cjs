// Shared setup for the browser scenarios: Playwright's driver (playwright-core, a root dev dependency) on the Chrome
// that THOUGHTKNOT_CHROME or CHROME names, and a scratch folder holding the mock runtime.
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const { chromium } = require('playwright-core');
const chrome = process.env.THOUGHTKNOT_CHROME || process.env.CHROME;
if (!chrome) throw new Error('no Chrome: set THOUGHTKNOT_CHROME');
process.env.CHROME = chrome;
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-test-'));
fs.copyFileSync(path.join(__dirname, 'mock.js'), path.join(out, 'mock.js'));
module.exports = { chromium, out };
