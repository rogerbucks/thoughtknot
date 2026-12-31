// Writes and reads the files of an export line by line (#3542), because the history of a vault can be larger than memory.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Refusal } from './schema.mjs';

const CHUNK = 1024 * 1024;

/** Writes each text as a line. Returns the sum of the file and how many lines it has. */
export function writeLines(file, lines, mode) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'w', mode);
  let [count, size, waiting] = [0, 0, []];
  const flush = () => {
    const buf = Buffer.from(waiting.join(''), 'utf8');
    hash.update(buf);
    for (let at = 0; at < buf.length;) at += fs.writeSync(fd, buf, at);
    [size, waiting] = [0, []];
  };
  try {
    for (const line of lines) {
      waiting.push(line, '\n');
      size += line.length;
      count += 1;
      if (size >= CHUNK) flush();
    }
    flush();
  } finally {
    fs.closeSync(fd);
  }
  return { sha256: hash.digest('hex'), count };
}

function* chunksOf(file) {
  const fd = fs.openSync(file, 'r');
  try {
    for (;;) {
      const buf = Buffer.allocUnsafe(CHUNK);
      const n = fs.readSync(fd, buf, 0, CHUNK, null);
      if (n === 0) return;
      yield buf.subarray(0, n);
    }
  } finally {
    fs.closeSync(fd);
  }
}

export function sumOfFile(file) {
  const hash = crypto.createHash('sha256');
  for (const chunk of chunksOf(file)) hash.update(chunk);
  return hash.digest('hex');
}

/** The lines of a file that are not empty. Refuses at the end when the file is not the one with this sum. */
export function* readLines(file, { sha256, name }) {
  const hash = crypto.createHash('sha256');
  let rest = [];
  for (const chunk of chunksOf(file)) {
    hash.update(chunk);
    let from = 0;
    for (let at = chunk.indexOf(10); at >= 0; at = chunk.indexOf(10, from)) {
      const line = Buffer.concat([...rest, chunk.subarray(from, at)]).toString('utf8');
      rest = [];
      from = at + 1;
      if (line) yield line;
    }
    if (from < chunk.length) rest.push(chunk.subarray(from));
  }
  const last = Buffer.concat(rest).toString('utf8');
  if (last) yield last;
  if (hash.digest('hex') !== sha256) throw new Refusal('corrupt', `Hash mismatch on ${name}.`);
}

/** The cells of a file with commas between them, for exports of older versions. */
export function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
