// Makes the settings file with which macOS runs the watcher job every few minutes.
import os from 'node:os';
import path from 'node:path';
import { resolveDefaultVaultRoot } from './mcp-html.mjs';

const JOB = path.join(import.meta.dirname, 'watcher-daemon.mjs');

const escapeXml = (s) => String(s || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

export function buildLaunchdPlist({
  label = 'com.thoughtknot.watchers',
  nodePath = process.execPath,
  scriptPath = JOB,
  vaultRoot = resolveDefaultVaultRoot(),
  configDir = path.join(os.homedir(), '.config', 'thoughtknot'),
  intervalSeconds = 300,
  logPath = path.join(os.homedir(), '.thoughtknot', 'watchers.log'),
} = {}) {
  const secs = Math.max(60, Math.round(Number(intervalSeconds) || 300));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    `  <key>Label</key><string>${escapeXml(label)}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    `    <string>${escapeXml(nodePath)}</string>`,
    `    <string>${escapeXml(scriptPath)}</string>`,
    '    <string>--once</string>',
    '    <string>--vault</string>',
    `    <string>${escapeXml(vaultRoot)}</string>`,
    '    <string>--config-dir</string>',
    `    <string>${escapeXml(configDir)}</string>`,
    '    <string>--json</string>',
    '  </array>',
    `  <key>StartInterval</key><integer>${secs}</integer>`,
    '  <key>RunAtLoad</key><false/>',
    // The log is for this user only.
    '  <key>Umask</key><integer>63</integer>',
    `  <key>StandardOutPath</key><string>${escapeXml(logPath)}</string>`,
    `  <key>StandardErrorPath</key><string>${escapeXml(logPath)}</string>`,
    '</dict>',
    '</plist>',
  ].join('\n');
}
