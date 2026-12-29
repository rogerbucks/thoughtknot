#!/usr/bin/env node
// Local HTTPS (TLS) certificate loader and generator for ThoughtKnot.
// Supports Tailscale certs, mkcert, or zero-dependency OpenSSL self-signed certs for loopback.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppSettingsStore } from './app-settings.mjs';
import { ensureDir } from './intake-validate.mjs';
import { expandHome } from './mcp-html.mjs';
import { Refusal } from './schema.mjs';

const DEFAULT_TLS_DAYS = 365;
const SAFE_HOSTNAME_RE = /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/;

function hasBinary(cmd) {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function loadTlsOptions({
  tls = null,
  tlsCertPath = '',
  tlsKeyPath = '',
  settingsStore = null,
  homeDir = os.homedir(),
} = {}) {
  if (tls && typeof tls === 'object' && tls.cert && tls.key) {
    return { cert: tls.cert, key: tls.key, source: 'inline' };
  }
  const saved = settingsStore ? settingsStore.getSettings() : {};
  const rawCert = String(tlsCertPath || saved.tlsCertPath || '').trim();
  const rawKey = String(tlsKeyPath || saved.tlsKeyPath || '').trim();
  if (!rawCert && !rawKey) return null;
  if (!rawCert || !rawKey) {
    throw new Refusal(
      'tls',
      'HTTPS requires both a certificate file (tlsCertPath) and a private key file (tlsKeyPath).',
    );
  }
  const certPath = path.resolve(expandHome(rawCert, homeDir));
  const keyPath = path.resolve(expandHome(rawKey, homeDir));
  if (!fs.existsSync(certPath)) throw new Refusal('tls', `TLS certificate file not found: ${certPath}`);
  if (!fs.existsSync(keyPath)) throw new Refusal('tls', `TLS private key file not found: ${keyPath}`);
  return {
    cert: fs.readFileSync(certPath),
    key: fs.readFileSync(keyPath),
    certPath,
    keyPath,
    source: 'file',
  };
}

function buildSanList(extraHosts = []) {
  const entries = ['DNS:localhost', 'IP:127.0.0.1', 'IP:::1'];
  for (const raw of Array.isArray(extraHosts) ? extraHosts : []) {
    const h = String(raw || '').trim();
    if (!h || h === 'localhost' || h === '127.0.0.1' || h === '::1') continue;
    if (!SAFE_HOSTNAME_RE.test(h)) throw new Refusal('schema', `Invalid TLS hostname: ${h}`);
    entries.push(/^\d+\.\d+\.\d+\.\d+$/.test(h) ? `IP:${h}` : `DNS:${h}`);
  }
  return [...new Set(entries)];
}

export function generateLocalTlsCert({
  tlsDir = path.join(os.homedir(), '.config', 'thoughtknot', 'tls'),
  mode = 'auto',
  tailscaleHost = '',
  extraHosts = [],
  days = DEFAULT_TLS_DAYS,
  settingsStore = null,
} = {}) {
  const resolvedDir = path.resolve(expandHome(tlsDir));
  ensureDir(resolvedDir, 0o700);
  const certPath = path.join(resolvedDir, 'thoughtknot-cert.pem');
  const keyPath = path.join(resolvedDir, 'thoughtknot-key.pem');

  let chosen = mode;
  if (chosen === 'auto') {
    if (tailscaleHost) chosen = 'tailscale';
    else if (hasBinary('mkcert')) chosen = 'mkcert';
    else chosen = 'openssl';
  }

  if (chosen === 'tailscale') {
    const host = String(tailscaleHost || '').trim();
    if (!host || !SAFE_HOSTNAME_RE.test(host)) {
      throw new Refusal('schema', 'Tailscale TLS mode requires a valid --tailscale <machine.ts.net> hostname.');
    }
    execFileSync('tailscale', ['cert', '--cert-file', certPath, '--key-file', keyPath, host], { stdio: 'pipe' });
  } else if (chosen === 'mkcert') {
    const hosts = [
      'localhost',
      '127.0.0.1',
      '::1',
      ...extraHosts.filter((h) => SAFE_HOSTNAME_RE.test(String(h || ''))),
    ];
    execFileSync('mkcert', ['-cert-file', certPath, '-key-file', keyPath, ...hosts], { stdio: 'pipe' });
  } else if (chosen === 'openssl') {
    const san = buildSanList(extraHosts).join(',');
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-days',
        String(Math.max(1, Math.min(Number(days) || DEFAULT_TLS_DAYS, 825))),
        '-nodes',
        '-subj',
        '/CN=ThoughtKnot Local',
        '-addext',
        `subjectAltName=${san}`,
      ],
      { stdio: 'pipe' },
    );
  } else {
    throw new Refusal('schema', `Unknown TLS mode "${String(chosen)}". Use auto, mkcert, openssl, or tailscale.`);
  }

  fs.chmodSync(keyPath, 0o600);
  fs.chmodSync(certPath, 0o644);
  if (settingsStore) {
    settingsStore.updateSettings({ tlsCertPath: certPath, tlsKeyPath: keyPath });
  }
  return { mode: chosen, certPath, keyPath, savedToSettings: Boolean(settingsStore) };
}

export async function runTlsSetupCli(argv) {
  const opts = {
    configDir: path.join(os.homedir(), '.config', 'thoughtknot'),
    mode: 'auto',
    tailscaleHost: '',
    extraHosts: [],
    days: DEFAULT_TLS_DAYS,
    save: true,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--config-dir') opts.configDir = argv[++i];
    else if (arg === '--mode') opts.mode = argv[++i];
    else if (arg === '--tailscale') opts.tailscaleHost = argv[++i];
    else if (arg === '--host') opts.extraHosts.push(argv[++i]);
    else if (arg === '--days') opts.days = Number(argv[++i]);
    else if (arg === '--no-save') opts.save = false;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--help' || arg === '-h') {
      console.error(
        'Usage: node src/tls-setup.mjs [--mode auto|mkcert|openssl|tailscale] [--tailscale <host.ts.net>] [--config-dir <dir>] [--json]',
      );
      return 0;
    } else throw new Refusal('schema', `Unknown option: ${arg}`);
  }
  const settingsStore = opts.save ? new AppSettingsStore({ configDir: opts.configDir }) : null;
  const tlsDir = path.join(expandHome(opts.configDir), 'tls');
  const out = generateLocalTlsCert({ ...opts, tlsDir, settingsStore });
  console.log(
    opts.json
      ? JSON.stringify(out, null, 2)
      : `Generated local HTTPS certificate (${out.mode}):\n  cert: ${out.certPath}\n  key:  ${out.keyPath}${out.savedToSettings ? '\nSaved paths to App Settings (thoughtknot.json). Start ThoughtKnot to serve over https://.' : ''}`,
  );
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runTlsSetupCli(process.argv.slice(2))
    .then((code) => {
      if (code) process.exit(code);
    })
    .catch((err) => {
      console.error(
        err instanceof Refusal ? `${err.code}: ${err.message}` : err instanceof Error ? err.message : String(err),
      );
      process.exit(1);
    });
}
