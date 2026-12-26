// Env-configured OpenAI-compatible Vision OCR adapter for local oMLX endpoints.
// Enforces a hard local-only egress guard whenever privacyTier is 'tier1_private'.

import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_BASE_URL = 'http://127.0.0.1:8000/v1';

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function isTailscaleIpv4(hostname) {
  const parts = hostname.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return nums[0] === 100 && nums[1] >= 64 && nums[1] <= 127;
}

export function isLocalEndpoint(baseUrl) {
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') {
    return true;
  }
  if (isTailscaleIpv4(host)) return true;
  if (host.endsWith('.ts.net') && host.length > '.ts.net'.length) return true;
  return false;
}

export function resolveOmlxConfig(env = process.env) {
  return {
    baseUrl: (env.OMLX_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    visionModel: env.OMLX_VISION_MODEL || '',
    routerModel: env.OMLX_ROUTER_MODEL || '',
    apiKey: env.OMLX_API_KEY || '',
  };
}

function buildMockResult(imagePath) {
  const baseName = path.basename(imagePath, path.extname(imagePath));
  const readable = baseName.replace(/[_-]+/g, ' ').trim() || 'captured sketch';
  const text = `Mock OCR transcript for ${readable}.`;
  return {
    text,
    regions: [
      {
        label: 'primary-region',
        box: { x: 0.05, y: 0.05, w: 0.9, h: 0.25, unit: 'norm' },
        ocr_text: text,
      },
    ],
    suggested_topics: ['sketch-ocr'],
    suggested_goal_ids: [],
    suggested_connectors: [],
    model: 'mock-vision-ocr',
  };
}

function parseOcrJsonOrFallback(rawContent, model) {
  const trimmed = String(rawContent || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object') {
      const regions = Array.isArray(parsed.regions)
        ? parsed.regions.filter(
            (r) =>
              r &&
              typeof r === 'object' &&
              r.box &&
              typeof r.box.x === 'number' &&
              typeof r.box.y === 'number' &&
              typeof r.box.w === 'number' &&
              r.box.w > 0 &&
              typeof r.box.h === 'number' &&
              r.box.h > 0,
          )
        : [];
      return {
        text: typeof parsed.text === 'string' ? parsed.text : trimmed,
        regions,
        suggested_topics: Array.isArray(parsed.suggested_topics)
          ? parsed.suggested_topics.filter((t) => typeof t === 'string')
          : [],
        suggested_goal_ids: Array.isArray(parsed.suggested_goal_ids)
          ? parsed.suggested_goal_ids.filter((g) => typeof g === 'string')
          : [],
        suggested_connectors: Array.isArray(parsed.suggested_connectors) ? parsed.suggested_connectors : [],
        model,
      };
    }
  } catch {
    // Fall through to plain OCR text.
  }
  return {
    text: trimmed,
    regions: [],
    suggested_topics: [],
    suggested_goal_ids: [],
    suggested_connectors: [],
    model,
  };
}

export async function runVisionOcr(imagePath, options = {}) {
  const { mode = 'none', privacyTier = 'tier2_research', env = process.env, fetchImpl = globalThis.fetch } = options;

  if (mode === 'none') return null;

  const config = resolveOmlxConfig(env);
  if (privacyTier === 'tier1_private' && !isLocalEndpoint(config.baseUrl)) {
    throw new Error(
      `Tier 1 egress guard blocked OCR request to non-local endpoint "${config.baseUrl}". Use loopback or Tailscale only.`,
    );
  }

  if (mode === 'mock') {
    return buildMockResult(imagePath);
  }

  if (mode !== 'omlx') {
    throw new Error(`Unsupported OCR mode "${mode}". Expected none, mock, or omlx.`);
  }

  if (!config.visionModel) {
    throw new Error('OMLX_VISION_MODEL is required when --ocr-mode=omlx.');
  }

  const ext = path.extname(imagePath).toLowerCase();
  const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
  const base64 = fs.readFileSync(imagePath).toString('base64');
  const dataUrl = `data:${mime};base64,${base64}`;

  const headers = { 'content-type': 'application/json' };
  if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;

  const prompt = [
    'Transcribe all legible text from this image/sketch accurately.',
    'Respond strictly with a JSON object having keys:',
    'text (string), regions (array of { label, box: { x, y, w, h, unit: "norm" }, ocr_text }),',
    'suggested_topics (string[]), suggested_goal_ids (string[]).',
  ].join(' ');

  const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: config.visionModel,
      temperature: 0,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`oMLX Vision OCR request failed with HTTP ${response.status}.`);
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content ?? '';
  return parseOcrJsonOrFallback(content, config.visionModel);
}
