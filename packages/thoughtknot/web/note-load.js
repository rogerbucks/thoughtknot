// Reads everything the notes screen holds. The server gives a part of a long list at a time (#3473).

import { givePens } from './ink-pens.js';
import { readOptions } from './note-options.js';
import { readViews } from './note-views.js';
import { readComments } from './note-screen-comments.js';
import { readMarks } from './note-screen-highlights.js';
import { readInk } from './note-screen-ink.js';
import { readTimelines } from './note-timeline.js';
import { ORDERS, readByParts } from './read-by-parts.js';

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
  const { api, local } = ctx;
  // The same vault for every part, also when the user goes to the other one meanwhile.
  const base = ctx.coreBase();
  const coreBase = () => base;
  const from = { ...ctx, coreBase };
  local.isLong ??= {};
  const [nodes, placements, edges, views, inkStrokes, tags, fields, noteOptions, marks, comments, timelines, ownViews] =
    await Promise.all([
      readList(from, 'nodes', 1000, '&fingerprints=true'),
      readList(from, 'placements', 2000),
      readList(from, 'edges', 1000),
      api(`${coreBase()}/view-overrides?limit=200`),
      readInk(from),
      api(`${coreBase()}/tags?limit=200`),
      api(`${coreBase()}/fields`),
      readOptions(ctx),
      readMarks(ctx),
      readComments(from),
      readTimelines(from),
      readViews(ctx),
      ctx.readSteps(ctx),
    ]);
  return {
    nodes: nodes.rows,
    placements: placements.rows,
    edges: edges.rows,
    isCut: { nodes: nodes.isCut, placements: placements.isCut, edges: edges.isCut },
    viewOverrides: views.view_overrides || [],
    inkStrokes: givePens(inkStrokes, nodes.rows),
    tags: tags.tags || [],
    fields: fields?.fields || [],
    noteOptions,
    marks,
    comments,
    ...timelines,
    ...ownViews,
  };
}
