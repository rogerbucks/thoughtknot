// Server-side StoragePort adapter talking to the local Tier 2 SQLCipher daemon (:8788).
// Security invariants:
// - Strictly Tier 2 ("research") only: refuses zone === "private" before any network call.
// - Loopback / Tailscale endpoint only (rejects public remote hosts).
// - Runs server-side in Node; the daemon Bearer token never reaches the browser.

import fs from 'node:fs';
import { atVersion } from './core-repo-several.mjs';
import { revInEtag } from './rev-etag.mjs';
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function assertLocalDaemonUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Refusal('network', `Invalid SQLCipher daemon URL: ${String(rawUrl)}`);
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = LOOPBACK_HOSTS.has(host);
  const isTailscale =
    host.endsWith('.ts.net') || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/.test(host);
  if (!isLoopback && !isTailscale) {
    throw new Refusal('network', `Refused non-local SQLCipher daemon host: ${host}`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Refusal('network', `Unsupported SQLCipher daemon protocol: ${parsed.protocol}`);
  }
  return parsed.origin;
}

function assertTier2Zone(zone) {
  if (zone !== 'research') {
    throw new Refusal('privacy', `SqlCipherHttpAdapter is strictly Tier 2 (research); refused zone "${String(zone)}".`);
  }
}

export class SqlCipherHttpAdapter {
  constructor({ baseUrl = 'http://127.0.0.1:8788', token = '', fetchImpl = globalThis.fetch } = {}) {
    this.baseUrl = assertLocalDaemonUrl(baseUrl);
    this.token = String(token || '').trim();
    this.fetchImpl = fetchImpl;
  }

  async _request(method, route, { body, query, signal = null, timeoutMs = null } = {}) {
    if (!this.token) {
      throw new Refusal('auth', 'SQLCipher daemon Bearer token is not configured.');
    }
    const url = new URL(route, this.baseUrl);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
      }
    }
    const headers = {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/json',
    };
    const init = { method, headers, redirect: 'error' };
    if (signal && timeoutMs) init.signal = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
    else if (signal) init.signal = signal;
    else if (timeoutMs) init.signal = AbortSignal.timeout(timeoutMs);
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await this.fetchImpl(url.toString(), init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code =
        res.status === 409
          ? 'conflict'
          : res.status === 428
            ? 'precondition'
            : res.status === 403
              ? 'forbidden'
              : 'daemon_error';
      const err = new Refusal(code, data.message || `SQLCipher daemon returned HTTP ${res.status}`);
      err.status = res.status;
      err.currentItem = data.currentItem;
      throw err;
    }
    return data;
  }

  async capabilities({ signal = null, timeoutMs = null } = {}) {
    return this._request('GET', '/v1/capabilities', { signal, timeoutMs });
  }

  async list({ zone = 'research', store }) {
    assertTier2Zone(zone);
    if (!isSafeId(store)) throw new Refusal('schema', `Invalid store: ${String(store)}`);
    const out = await this._request('GET', `/v1/stores/${encodeURIComponent(store)}/items`);
    return out.items || [];
  }

  async get({ zone = 'research', store, id }) {
    assertTier2Zone(zone);
    if (!isSafeId(store) || !isSafeId(id)) throw new Refusal('schema', `Invalid store/id: ${store}/${id}`);
    const out = await this._request('GET', `/v1/stores/${encodeURIComponent(store)}/items/${encodeURIComponent(id)}`);
    return out.item || null;
  }

  async create({ zone = 'research', store, payload, reason = '', actorKind }) {
    assertTier2Zone(zone);
    if (!isSafeId(store)) throw new Refusal('schema', `Invalid store: ${String(store)}`);
    return this._request('POST', `/v1/stores/${encodeURIComponent(store)}/items`, {
      body: { payload, reason, ...(actorKind ? { actorKind } : {}) },
    });
  }

  async patch({ zone = 'research', store, id, patch, expectedEtag, reason = '', actorKind }) {
    assertTier2Zone(zone);
    if (!isSafeId(store) || !isSafeId(id)) throw new Refusal('schema', `Invalid store/id: ${store}/${id}`);
    if (!expectedEtag || typeof expectedEtag !== 'string') {
      throw new Refusal('precondition', 'expectedEtag is required for patch.');
    }
    return this._request('PATCH', `/v1/stores/${encodeURIComponent(store)}/items/${encodeURIComponent(id)}`, {
      body: { patch, expectedEtag, reason, ...(actorKind ? { actorKind } : {}) },
    });
  }

  async remove({ zone = 'research', store, id, expectedEtag, reason = '', actorKind }) {
    assertTier2Zone(zone);
    if (!isSafeId(store) || !isSafeId(id)) throw new Refusal('schema', `Invalid store/id: ${store}/${id}`);
    if (!expectedEtag || typeof expectedEtag !== 'string') {
      throw new Refusal('precondition', 'expectedEtag is required for delete.');
    }
    return this._request('DELETE', `/v1/stores/${encodeURIComponent(store)}/items/${encodeURIComponent(id)}`, {
      body: { expectedEtag, reason, ...(actorKind ? { actorKind } : {}) },
    });
  }

  async search({ zone = 'research', query, store, limit = 50 }) {
    assertTier2Zone(zone);
    return this._request('GET', '/v1/search', { query: { q: query, store, limit } });
  }

  async backupStatus() {
    return this._request('GET', '/v1/admin/backup-status');
  }

  async backupNow() {
    return this._request('POST', '/v1/admin/backup', { body: {} });
  }

  async derived() {
    return this._request('GET', '/v1/derived');
  }
}

export function resolveConfiguredSqlCipherAdapter({
  userCfg = {},
  appSettings = null,
  readKeychainSecret = null,
  fetchImpl = globalThis.fetch,
  env = process.env,
} = {}) {
  let savedCfg = {};
  if (appSettings) {
    try {
      savedCfg = appSettings.getSettings() || {};
    } catch {
      savedCfg = {};
    }
  }
  const scUrl = env.THOUGHTKNOT_SQLCIPHER_URL || userCfg.sqlcipherUrl || savedCfg.sqlcipherUrl || '';
  if (!scUrl) return null;
  let sealedScTok = '';
  if (appSettings) {
    try {
      sealedScTok = appSettings.getSecret('sqlcipherToken') || '';
    } catch {
      sealedScTok = '';
    }
  }
  const kcService = userCfg.sqlcipherKeychainService || savedCfg.sqlcipherKeychainService || '';
  const kcAccount = userCfg.sqlcipherKeychainAccount || savedCfg.sqlcipherKeychainAccount || '';
  const scTok =
    sealedScTok ||
    env.THOUGHTKNOT_SQLCIPHER_TOKEN ||
    (typeof readKeychainSecret === 'function' ? readKeychainSecret(kcService, kcAccount) : '');
  return scTok ? new SqlCipherHttpAdapter({ baseUrl: scUrl, token: scTok, fetchImpl }) : null;
}

export function normalizeMissionRecord(r, storeName) {
  const base = isPlainObject(r?.payload) ? r.payload : r;
  const record = { ...base, id: r?.itemId || r?.item_id || r?.id || base?.id, etag: r?.etag, store: storeName };
  const rev = revInEtag(r?.etag);
  return rev ? atVersion(record, rev) : record;
}

export function redactSqlCipherError(err, adapter = null) {
  let msg = err instanceof Error ? err.message : String(err);
  const tok = adapter?.token;
  if (typeof tok === 'string' && tok.length >= 4) msg = msg.split(tok).join('[REDACTED]');
  return msg.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]');
}

export function hasExplicitSqlCipherConfig({ userCfg = {}, appSettings = null, env = process.env } = {}) {
  if (env.THOUGHTKNOT_SQLCIPHER_URL || userCfg.sqlcipherUrl || userCfg.sqlcipherKeychainService) return true;
  if (!appSettings) return false;
  try {
    if (appSettings.settingsPath && fs.existsSync(appSettings.settingsPath)) {
      const raw = JSON.parse(fs.readFileSync(appSettings.settingsPath, 'utf8'));
      if (isPlainObject(raw) && (raw.sqlcipherUrl || raw.sqlcipherKeychainService)) return true;
    }
  } catch {
    /* ignore */
  }
  try {
    if (appSettings.listSecretStatus?.().secrets?.sqlcipherToken?.configured) return true;
  } catch {
    /* ignore */
  }
  return false;
}

export async function readLiveOrLocalList(ctx, zone, col, topic) {
  if (ctx.sqlcipherAdapter) {
    const rows = await ctx.sqlcipherAdapter.list({ zone, store: col });
    const records = rows.map((r) => normalizeMissionRecord(r, col));
    return topic ? records.filter((r) => r.topic === topic || r.area === topic) : records;
  }
  if (ctx.sqlcipherConfigured) {
    throw new Refusal(
      'unavailable',
      `SQLCipher is configured but unavailable; refusing local JSON fallback read for ${col}.`,
    );
  }
  return ctx.store.list(zone, col, topic ? { field: 'topic', value: topic } : null);
}

export async function readLiveOrLocalGet(ctx, zone, col, id) {
  if (ctx.sqlcipherAdapter) {
    const raw = await ctx.sqlcipherAdapter.get({ zone, store: col, id });
    return raw ? normalizeMissionRecord(raw, col) : null;
  }
  if (ctx.sqlcipherConfigured) {
    throw new Refusal(
      'unavailable',
      `SQLCipher is configured but unavailable; refusing local JSON fallback read for ${col}.`,
    );
  }
  return ctx.store.get(zone, col, id);
}

export function assertLiveMissionWrite(col, sqlcipherAdapter, sqlcipherConfigured) {
  if (sqlcipherConfigured && !sqlcipherAdapter) {
    throw new Refusal(
      'unavailable',
      `SQLCipher is configured but unavailable; refusing local JSON fallback write for ${col}.`,
    );
  }
}
