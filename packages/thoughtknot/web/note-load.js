// Reads everything the notes screen holds. The server gives a part of a long list at a time (#3473).

import { readOptions } from './note-options.js';
import { readMarks } from './note-screen-highlights.js';
import { readInk } from './note-screen-ink.js';
import { readTimelines } from './note-timeline.js';
import { readByParts } from './read-by-parts.js';

const compare = (a, b) => (a < b ? -1 : Number(a > b));
/** The order that the server gives each list in. */
const ORDERS = {
  nodes: (a, b) => compare(b.updated_at, a.updated_at) || compare(a.id, b.id),
  placements: (a, b) => a.order_idx - b.order_idx || compare(a.id, b.id),
  edges: (a, b) => compare(a.created_at, b.created_at) || compare(a.id, b.id),
};

/** A list that fits in one answer takes one request. A long one is asked for in parts from then on. */
async function readList({ api, coreBase, local }, name, size, more = '') {
  const read = async (page) => (await api(`${coreBase()}/${name}?${page}${more}`))[name];
  if (!local.isLong[name]) {
    const rows = (await read(`limit=${size}`)) || [];
    if (rows.length < size) return { rows, isCut: false };
  }
  const { rows, isCut } = await readByParts(read, size);
  local.isLong[name] = rows.length >= size;
  return { rows: rows.sort(ORDERS[name]), isCut };
}

export async function readEverything(ctx) {
  const { api, coreBase, local } = ctx;
  local.isLong ??= {};
  const [nodes, placements, edges, views, inkStrokes, tags, fields, noteOptions, marks, timelines] = await Promise.all([
    readList(ctx, 'nodes', 1000, '&fingerprints=true'),
    readList(ctx, 'placements', 2000),
    readList(ctx, 'edges', 1000),
    api(`${coreBase()}/view-overrides?limit=200`),
    readInk(ctx),
    api(`${coreBase()}/tags?limit=200`),
    api(`${coreBase()}/fields`),
    readOptions(ctx),
    readMarks(ctx),
    readTimelines(ctx),
    ctx.readSteps(ctx),
  ]);
  return {
    nodes: nodes.rows,
    placements: placements.rows,
    edges: edges.rows,
    isCut: { nodes: nodes.isCut, placements: placements.isCut, edges: edges.isCut },
    viewOverrides: views.view_overrides || [],
    inkStrokes,
    tags: tags.tags || [],
    fields: fields?.fields || [],
    noteOptions,
    marks,
    ...timelines,
  };
}
