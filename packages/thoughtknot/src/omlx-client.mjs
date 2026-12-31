// Native oMLX HTTP client (OpenAI-compatible /v1/*) with strict local/Tailscale egress guard.
// Always enforces redirect: 'error' and local/Tailscale endpoints so caller flags cannot
// downgrade traffic to remote cloud hosts or exfiltrate payloads through 302 redirects.

import { Refusal } from './schema.mjs';

function isIpv4Tailscale(host) {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n < 0 || n > 255)) return false;
  return a === 100 && b >= 64 && b <= 127;
}

function isIpv4Loopback(host) {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (!m) return false;
  return Number(m[1]) === 127;
}

export function isLocalOrTailscaleUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || isIpv4Loopback(host)) return true;
  if (isIpv4Tailscale(host) || host.endsWith('.ts.net')) return true;
  return false;
}

export function assertEgressAllowed(baseUrl, privacyTier = 'tier1_private') {
  if (!isLocalOrTailscaleUrl(baseUrl)) {
    throw new Refusal(
      'egress_blocked',
      `Blocked ${privacyTier} request to non-local endpoint (${baseUrl}). Only loopback or Tailscale is allowed.`,
    );
  }
}

/**
 * Private notes go to no model yet. An address, even one on this Mac, can pass the text on to another computer, so it
 * proves nothing. The way that does is in docs/design/ai-levels.md.
 */
export function assertNotPrivate(privacyTier) {
  if (privacyTier === 'tier2_research') return;
  throw new Refusal('ai_private', 'Private notes are not sent to an AI model. Nothing was sent.');
}

export class OmlxClient {
  constructor({
    baseUrl = process.env.OMLX_BASE_URL || 'http://127.0.0.1:8080/v1',
    apiKey = process.env.OMLX_API_KEY || '',
    defaultModel = process.env.OMLX_MODEL || '',
    visionModel = process.env.OMLX_VISION_MODEL || '',
    fetchImpl = globalThis.fetch,
    timeoutMs = 120_000,
  } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.defaultModel = defaultModel;
    this.visionModel = visionModel;
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  _headers() {
    const headers = { 'content-type': 'application/json' };
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    return headers;
  }

  _composeSignal(signal, timeoutMs = this.timeoutMs) {
    const timeoutSig = AbortSignal.timeout(timeoutMs);
    return signal ? AbortSignal.any([signal, timeoutSig]) : timeoutSig;
  }

  _checkHttpStatus(res, op) {
    if (res.status === 401 || res.status === 403) {
      const err = new Refusal('ai_auth', `oMLX rejected ${op} (HTTP ${res.status}): check OMLX_API_KEY.`);
      err.status = res.status;
      throw err;
    }
    if (!res.ok) {
      const err = new Refusal('ai_unavailable', `oMLX ${op} failed with HTTP ${res.status}.`);
      err.status = res.status;
      throw err;
    }
  }

  async listModels({ privacyTier = 'tier2_research', signal = null, timeoutMs = this.timeoutMs } = {}) {
    assertEgressAllowed(this.baseUrl, privacyTier);
    const res = await this.fetchImpl(`${this.baseUrl}/models`, {
      method: 'GET',
      headers: this._headers(),
      redirect: 'error',
      signal: this._composeSignal(signal, timeoutMs),
    });
    this._checkHttpStatus(res, '/models');
    const body = await res.json();
    const list = Array.isArray(body?.data) ? body.data : Array.isArray(body?.models) ? body.models : [];
    return list.map((m) => ({ id: m.id || m.name || String(m), owned_by: m.owned_by || 'local' }));
  }

  async chat({ messages, model = this.defaultModel, privacyTier, temperature = 0.2, maxTokens = 1024 }) {
    assertNotPrivate(privacyTier);
    assertEgressAllowed(this.baseUrl, privacyTier);
    if (!model) throw new Refusal('ai_config', 'No oMLX model configured (set OMLX_MODEL or pass model).');
    const res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this._headers(),
      body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens }),
      redirect: 'error',
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    this._checkHttpStatus(res, 'chat');
    const body = await res.json();
    const text = body?.choices?.[0]?.message?.content ?? '';
    return {
      text: typeof text === 'string' ? text : JSON.stringify(text),
      model: body?.model || model,
      trustStatus: 'not checked',
      privacyTier,
    };
  }

  async ocrDrawing({ imageDataUrl, hint = '', privacyTier, model = this.visionModel }) {
    assertEgressAllowed(this.baseUrl, privacyTier);
    const chosen = model || this.defaultModel;
    if (!chosen) throw new Refusal('ai_config', 'No Vision OCR model configured (set OMLX_VISION_MODEL).');
    if (typeof imageDataUrl !== 'string' || !imageDataUrl.startsWith('data:image/')) {
      throw new Refusal('schema', 'imageDataUrl must be a data:image/* base64 URL.');
    }

    const prompt = [
      'Transcribe all handwritten or typed text from this whiteboard sketch accurately.',
      'Return JSON only: {"text": "...", "regions": [{"label": "...", "text": "...", "box": {"x": 0.1, "y": 0.1, "w": 0.4, "h": 0.2, "unit": "norm"}}]}.',
      hint ? `Context hint: ${hint}` : '',
    ]
      .filter(Boolean)
      .join(' ');

    const result = await this.chat({
      model: chosen,
      privacyTier,
      temperature: 0,
      maxTokens: 1500,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        },
      ],
    });

    let parsed;
    try {
      const cleaned = result.text
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/```$/, '')
        .trim();
      parsed = JSON.parse(cleaned);
    } catch {
      parsed = { text: result.text.trim(), regions: [] };
    }

    return {
      ocrText: typeof parsed.text === 'string' ? parsed.text : result.text.trim(),
      regions: Array.isArray(parsed.regions) ? parsed.regions : [],
      model: result.model,
      trustStatus: 'not checked',
      privacyTier,
    };
  }
}
