// MCP tool schemas and enum constants for Tier 2 container and placement proposals (#3263).
import { REASONS_SCHEMA } from './reasons.mjs';

export const CONTAINER_KINDS = Object.freeze(['container', 'topic', 'page', 'note', 'section', 'mission', 'grouping']);
export const CONTAINER_LAYOUTS = Object.freeze([
  'flow',
  'spatial',
  'columns',
  'grid',
  'tabs',
  'table',
  'chart',
  'board',
  'calendar',
  'schedule',
  'hierarchy',
  'pivot',
  'document',
  'main',
  'gallery',
  'fold',
  'checklist',
  'flashcards',
  'steps',
  'boxes',
  'matrix',
  'pyramid',
  'cycle',
  'fishbone',
  'overlap',
  'mind',
  'network',
  'compare',
  'scatter',
  'blocks',
  'dashboard',
  'bydate',
  'hill',
]);
export const CONTAINER_CHROME = Object.freeze(['unbounded', 'whisper', 'boxed']);
export const NESTING_STYLES = Object.freeze(['flush', 'indented']);
export const PLACEMENT_MODES = Object.freeze(['upsert', 'replace_ai_only']);

const PLACEMENT_ENTRY_SCHEMA = {
  type: 'object',
  required: ['child_id'],
  properties: {
    child_id: { type: 'string', description: 'Existing Tier 2 research node id (or collection/id ref).' },
    order_idx: { type: 'number', description: 'Reading/stack order (defaults to array index).' },
    x: { type: 'number', description: 'Optional spatial X coordinate.' },
    y: { type: 'number', description: 'Optional spatial Y coordinate.' },
    w: { type: 'number', exclusiveMinimum: 0, description: 'Optional positive width.' },
    h: { type: 'number', exclusiveMinimum: 0, description: 'Optional positive height.' },
    col: { type: 'integer', description: 'Optional column index.' },
    col_span: { type: 'integer', minimum: 1, description: 'Column span (default 1).' },
    row_span: { type: 'integer', minimum: 1, description: 'Row span (default 1).' },
    tab_order: { type: 'integer', description: 'Optional tab position.' },
    section: { type: 'string', description: 'Optional section heading stored on placement metadata.' },
    properties: { type: 'object', description: 'Optional non-privileged placement metadata.' },
  },
};

export const CONTAINER_MCP_TOOLS = Object.freeze([
  {
    name: 'thoughtknot_propose_container',
    title: 'Propose Research Container',
    description:
      'Create or update a Tier 2 research container node (container, topic, page, note, section, mission, grouping) with layout, chrome, nesting, and optional atomic child placements. Validates children exist without mutating canonical child records and always stamps trust_status="not checked" and created_by_kind="ai".',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: {
        id: { type: 'string', description: 'Optional safe container id (auto-generated when omitted).' },
        kind: {
          type: 'string',
          enum: CONTAINER_KINDS,
          description: 'Container kind (defaults to "container").',
        },
        title: { type: 'string', description: 'Display title for the container.' },
        summary: { type: 'string', description: 'Optional summary text.' },
        note: { type: 'string', description: 'Optional note body text.' },
        reasons: REASONS_SCHEMA,
        topic: {
          type: 'string',
          description:
            'Workspace topic id. Without one, a container that exists stays where it is, and a new one goes in "workspace-main".',
        },
        default_layout: {
          type: 'string',
          enum: CONTAINER_LAYOUTS,
          description: 'Default layout mode (defaults to "spatial" for topic, "flow" otherwise).',
        },
        default_chrome: { type: 'string', enum: CONTAINER_CHROME, description: 'Optional container chrome style.' },
        nesting_style: { type: 'string', enum: NESTING_STYLES, description: 'Optional nesting indentation style.' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Optional tags array.' },
        properties: { type: 'object', description: 'Optional non-privileged container properties.' },
        children: {
          type: 'array',
          description: 'Optional existing Tier 2 research elements or containers to place atomically.',
          items: PLACEMENT_ENTRY_SCHEMA,
        },
      },
    },
  },
  {
    name: 'thoughtknot_propose_placements',
    title: 'Propose Container Placements',
    description:
      'Create, reorder, or position placements inside a Tier 2 research container. Supports promoteParent for note/items elements and mode="replace_ai_only" (never deletes or overwrites human-created placements). Rejects missing children, self-loops, and cycles.',
    inputSchema: {
      type: 'object',
      required: ['parent_id', 'placements'],
      properties: {
        parent_id: { type: 'string', description: 'Target container node id (or collection/id ref).' },
        placements: {
          type: 'array',
          description: 'Ordered placement entries referencing existing Tier 2 research nodes.',
          items: PLACEMENT_ENTRY_SCHEMA,
        },
        promoteParent: {
          type: 'boolean',
          description: 'When true, safely promotes a note/items element parent to role="container" first.',
        },
        default_layout: {
          type: 'string',
          enum: CONTAINER_LAYOUTS,
          description: 'Optional layout mode when promoteParent promotes a note element (default "flow").',
        },
        mode: {
          type: 'string',
          enum: PLACEMENT_MODES,
          description: '"upsert" (default) or "replace_ai_only" (only replaces/removes AI-created placements).',
        },
      },
    },
  },
]);
