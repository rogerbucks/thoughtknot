// Span builders, mock OCR client, quarantine sealing, and asset/proposal storage helpers for intake.
import fs from 'node:fs';
import path from 'node:path';
import { sealBuffer, unsealBuffer } from './crypto-vault.mjs';
import { OmlxClient } from './omlx-client.mjs';
import { Refusal, isPlainObject, isSafeId, tierForZone } from './schema.mjs';
import {
  DEFAULT_TOPIC,
  INTAKE_COLLECTIONS,
  atomicWriteBuffer,
  atomicWriteJson,
  ensureDir,
  sha256Hex,
  slugifyStem,
  uniqueDestPath,
} from './intake-validate.mjs';

const MAX_TEXT_SPANS = 100;
const MAX_REGION_SPANS = 100;

export function buildTextBlockSpans(text, { sourceFile, sha256, maxSpans = MAX_TEXT_SPANS } = {}) {
  const lines = String(text || '').split(/\r?\n/);
  const blocks = [];
  let start = null;
  let buf = [];
  const flush = (endLine) => {
    if (start === null) return;
    const excerpt = buf.join('\n');
    const firstLine = buf.find((l) => l.trim().length > 0)?.trim() || '';
    blocks.push({
      span_id: `sp_${String(sha256 || 'note').slice(0, 8)}_${blocks.length + 1}`,
      type: 'text_block_range',
      source_file: sourceFile,
      start_line: start,
      end_line: endLine,
      excerpt_sha256: sha256Hex(excerpt),
      label: firstLine.slice(0, 80),
    });
    start = null;
    buf = [];
  };
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim().length === 0) {
      flush(i);
      continue;
    }
    if (start === null) start = i + 1;
    buf.push(lines[i]);
  }
  flush(lines.length);
  if (blocks.length === 0 && lines.length > 0) {
    blocks.push({
      span_id: `sp_${String(sha256 || 'note').slice(0, 8)}_1`,
      type: 'text_block_range',
      source_file: sourceFile,
      start_line: 1,
      end_line: lines.length,
      excerpt_sha256: sha256Hex(lines.join('\n')),
      label: '',
    });
  }
  return { spans: blocks.slice(0, maxSpans), lineCount: lines.length, truncated: blocks.length > maxSpans };
}

export function buildRegionBoxSpans(regions, { sourceFile, sha256, ocrText = '', maxSpans = MAX_REGION_SPANS } = {}) {
  const spans = [];
  const rawList = Array.isArray(regions) ? regions : [];
  for (let i = 0; i < rawList.length && spans.length < maxSpans; i += 1) {
    const r = rawList[i];
    if (!isPlainObject(r) || !isPlainObject(r.box)) continue;
    const { x, y, w, h, unit = 'norm' } = r.box;
    if (![x, y, w, h].every((n) => typeof n === 'number' && Number.isFinite(n)) || w <= 0 || h <= 0) continue;
    if (!['px', 'norm', 'pct'].includes(unit)) continue;
    const span = {
      span_id: `sp_${String(sha256 || 'img').slice(0, 8)}_r${spans.length + 1}`,
      type: 'region_box',
      source_file: sourceFile,
      page: Number.isInteger(r.page) && r.page >= 1 ? r.page : 1,
      box: { x, y, w, h, unit },
      trust_status: 'not checked',
    };
    if (typeof r.label === 'string' && r.label.trim()) span.label = r.label.trim().slice(0, 120);
    if (typeof r.text === 'string' && r.text.trim()) span.ocr_text = r.text.trim().slice(0, 2000);
    spans.push(span);
  }
  if (spans.length === 0 && typeof ocrText === 'string' && ocrText.trim()) {
    spans.push({
      span_id: `sp_${String(sha256 || 'img').slice(0, 8)}_r1`,
      type: 'region_box',
      source_file: sourceFile,
      page: 1,
      box: { x: 0, y: 0, w: 1, h: 1, unit: 'norm' },
      label: 'Full sketch OCR (not checked)',
      ocr_text: ocrText.trim().slice(0, 2000),
      trust_status: 'not checked',
    });
  }
  return spans;
}

export function createMockOmlxClient() {
  const mockFetch = async (_url, init) => {
    let hint = '';
    try {
      const content = JSON.parse(init?.body || '{}')?.messages?.[0]?.content;
      const textPart = Array.isArray(content) ? content.find((c) => c?.type === 'text')?.text || '' : '';
      const m = /Context hint:\s*(.+)$/.exec(textPart);
      if (m) hint = m[1].trim();
    } catch {
      /* leave hint empty */
    }
    const stem = hint || 'sketch';
    const payload = {
      text: `Mock OCR draft for ${stem}: verify layout connections and open questions.`,
      regions: [
        { label: 'Heading', text: `Mock title: ${stem}`, box: { x: 0.05, y: 0.05, w: 0.9, h: 0.18, unit: 'norm' } },
        {
          label: 'Diagram',
          text: 'Box A connects to Box B pending human check.',
          box: { x: 0.1, y: 0.3, w: 0.8, h: 0.55, unit: 'norm' },
        },
      ],
    };
    return new Response(
      JSON.stringify({ model: 'mock-vision-v1', choices: [{ message: { content: JSON.stringify(payload) } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  return new OmlxClient({
    baseUrl: 'http://127.0.0.1:8080/v1',
    defaultModel: 'mock-vision-v1',
    visionModel: 'mock-vision-v1',
    fetchImpl: mockFetch,
  });
}

function uniqueSealedId(dir, baseId) {
  let candidate = baseId;
  let n = 1;
  while (fs.existsSync(path.join(dir, `${candidate}.sealed.json`))) {
    candidate = `${baseId}-${n}`;
    n += 1;
  }
  return candidate;
}

function quarantinePrivateFile(store, qDir, sourcePath, report, originalName, nowIso) {
  let isSymlink = false;
  let rawBytes = null;
  try {
    const lstat = fs.lstatSync(sourcePath);
    isSymlink = lstat.isSymbolicLink();
    if (!isSymlink && lstat.isFile()) rawBytes = fs.readFileSync(sourcePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
  const hash16 = (report.sha256 || (rawBytes ? sha256Hex(rawBytes) : sha256Hex(`${originalName}:${nowIso}`))).slice(
    0,
    16,
  );
  if (store.keyRing.isUnlocked()) {
    const sealedId = uniqueSealedId(qDir, hash16);
    const sealedPayload = {
      original_filename: originalName,
      zone: 'private',
      reason: report.reason,
      detail: report.detail,
      size_bytes: report.sizeBytes ?? 0,
      sha256: report.sha256 ?? null,
      quarantined_at: nowIso,
      trust_status: 'not checked',
      is_symlink: isSymlink,
      payload_base64: rawBytes ? rawBytes.toString('base64') : null,
    };
    const env = sealBuffer(
      Buffer.from(JSON.stringify(sealedPayload), 'utf8'),
      store.keyRing.requireKey(),
      '_quarantine',
      sealedId,
    );
    const rel = path.posix.join('inbox', '_quarantine', `${sealedId}.sealed.json`);
    atomicWriteJson(path.join(qDir, `${sealedId}.sealed.json`), env, 0o600);
    try {
      fs.unlinkSync(sourcePath);
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
    return {
      status: 'quarantined',
      sealed: true,
      quarantined_id: sealedId,
      reason: report.reason,
      quarantined_file: rel,
      report_file: rel,
    };
  }
  const destPath = uniqueDestPath(qDir, `${hash16}.quarantined`);
  try {
    fs.renameSync(sourcePath, destPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
  if (!isSymlink) fs.chmodSync(destPath, 0o600);
  const qFileName = path.basename(destPath);
  const minimalReport = {
    quarantined_file: path.posix.join('inbox', '_quarantine', qFileName),
    zone: 'private',
    reason: report.reason,
    size_bytes: report.sizeBytes ?? 0,
    sha256: report.sha256 ?? null,
    quarantined_at: nowIso,
    trust_status: 'not checked',
  };
  atomicWriteJson(path.join(qDir, `${qFileName}.quarantine.json`), minimalReport, 0o600);
  return {
    status: 'quarantined',
    sealed: false,
    reason: report.reason,
    quarantined_file: minimalReport.quarantined_file,
    report_file: path.posix.join('inbox', '_quarantine', `${qFileName}.quarantine.json`),
  };
}

export function quarantineFile(store, zone, sourcePath, report) {
  const qDir = path.join(store.zoneDir(zone), 'inbox', '_quarantine');
  ensureDir(qDir, 0o700);
  const originalName = path.basename(sourcePath);
  const nowIso = new Date().toISOString();
  if (zone === 'private') return quarantinePrivateFile(store, qDir, sourcePath, report, originalName, nowIso);
  const destPath = uniqueDestPath(qDir, originalName);
  try {
    fs.renameSync(sourcePath, destPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
  const qFileName = path.basename(destPath);
  const payload = {
    original_filename: originalName,
    quarantined_file: path.posix.join('inbox', '_quarantine', qFileName),
    zone,
    reason: report.reason,
    detail: report.detail,
    size_bytes: report.sizeBytes ?? 0,
    sha256: report.sha256 ?? null,
    quarantined_at: nowIso,
    trust_status: 'not checked',
  };
  atomicWriteJson(path.join(qDir, `${qFileName}.quarantine.json`), payload, 0o600);
  return {
    status: 'quarantined',
    original_filename: originalName,
    reason: report.reason,
    detail: report.detail,
    quarantined_file: payload.quarantined_file,
    report_file: path.posix.join('inbox', '_quarantine', `${qFileName}.quarantine.json`),
  };
}

export function readPrivateQuarantine(store, quarantinedId) {
  if (!isSafeId(quarantinedId)) throw new Refusal('schema', `Invalid quarantine id: ${String(quarantinedId)}`);
  const key = store.keyRing.requireKey();
  const filePath = path.join(store.zoneDir('private'), 'inbox', '_quarantine', `${quarantinedId}.sealed.json`);
  if (!fs.existsSync(filePath)) return null;
  const env = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return JSON.parse(unsealBuffer(env, key, '_quarantine', quarantinedId).toString('utf8'));
}

export function buildShaIndex(store, zone) {
  const map = new Map();
  for (const col of INTAKE_COLLECTIONS) {
    for (const rec of store.list(zone, col)) {
      const sha = rec?.control?.sha256 || rec?.properties?.intake?.sha256;
      if (typeof sha === 'string' && sha.length === 64 && !map.has(sha)) map.set(sha, { collection: col, id: rec.id });
    }
  }
  return map;
}

export function ensureTopicExists(store, zone, topicId) {
  if (store.get(zone, 'topics', topicId)) return;
  store.save({
    zone,
    collection: 'topics',
    id: topicId,
    record: { name: topicId === DEFAULT_TOPIC ? 'Inbox' : topicId, rev: 1 },
    source: 'intake',
  });
}

export function writeProposalsFile(store, zone, id, proposalPayload) {
  const dir = path.join(store.zoneDir(zone), 'proposals');
  const plainBuf = Buffer.from(JSON.stringify(proposalPayload, null, 2) + '\n', 'utf8');
  if (zone === 'private') {
    const env = sealBuffer(plainBuf, store.keyRing.requireKey(), 'proposals', id);
    const fileName = `${id}.proposals.sealed.json`;
    atomicWriteJson(path.join(dir, fileName), env, 0o600);
    return path.posix.join('proposals', fileName);
  }
  const fileName = `${id}.proposals.json`;
  atomicWriteBuffer(path.join(dir, fileName), plainBuf, 0o644);
  return path.posix.join('proposals', fileName);
}

export function readProposals(store, zone, id) {
  tierForZone(zone);
  if (!isSafeId(id)) throw new Refusal('schema', `Invalid proposal id: ${String(id)}`);
  if (zone === 'private') {
    const key = store.keyRing.requireKey();
    const filePath = path.join(store.zoneDir('private'), 'proposals', `${id}.proposals.sealed.json`);
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(
      unsealBuffer(JSON.parse(fs.readFileSync(filePath, 'utf8')), key, 'proposals', id).toString('utf8'),
    );
  }
  const filePath = path.join(store.zoneDir('research'), 'proposals', `${id}.proposals.json`);
  return fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, 'utf8')) : null;
}

export function storeAssetFile(store, zone, { sha256, filename, ext, kind, buf }) {
  if (zone === 'private') {
    const key = store.keyRing.requireKey();
    const storedName = `${sha256}.sealed.json`;
    const mediaDir = path.join(store.zoneDir('private'), 'media');
    ensureDir(mediaDir, 0o700);
    const destPath = path.join(mediaDir, storedName);
    const existed = fs.existsSync(destPath);
    if (!existed) atomicWriteJson(destPath, sealBuffer(buf, key, '_media', sha256), 0o600);
    return { rel: path.posix.join('media', storedName), existed };
  }
  const subDir = kind === 'note' ? 'notes' : 'media';
  const storedName = `${sha256.slice(0, 12)}-${slugifyStem(filename)}${ext}`;
  const destPath = path.join(store.zoneDir('research'), subDir, storedName);
  const existed = fs.existsSync(destPath);
  if (!existed) atomicWriteBuffer(destPath, buf, 0o644);
  return { rel: path.posix.join(subDir, storedName), existed };
}

export function moveResearchDuplicate(zoneDir, sourcePath) {
  const dupDir = path.join(zoneDir, 'inbox', '_duplicates');
  fs.mkdirSync(dupDir, { recursive: true, mode: 0o755 });
  const destPath = uniqueDestPath(dupDir, path.basename(sourcePath));
  fs.renameSync(sourcePath, destPath);
  return path.posix.join('inbox', '_duplicates', path.basename(destPath));
}

export function handleDuplicateFile({ zone, zoneDir, filePath, name, sha256, existing, summary }) {
  if (zone === 'private') {
    try {
      fs.unlinkSync(filePath);
    } catch (err) {
      if (err && err.code === 'ENOENT') return;
      throw err;
    }
    summary.items.push({
      status: 'duplicate',
      sha256,
      duplicate_of: `${existing.collection}/${existing.id}`,
      action: 'removed_plaintext_duplicate',
    });
  } else {
    let moved;
    try {
      moved = moveResearchDuplicate(zoneDir, filePath);
    } catch (err) {
      if (err && err.code === 'ENOENT') return;
      throw err;
    }
    summary.items.push({
      status: 'duplicate',
      original_filename: name,
      sha256,
      duplicate_of: `${existing.collection}/${existing.id}`,
      moved_to: moved,
    });
  }
  summary.duplicates += 1;
}
