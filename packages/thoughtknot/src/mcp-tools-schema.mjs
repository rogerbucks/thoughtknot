// MCP tool catalog and collection allowlists for ThoughtKnot (Tier 2 research only).
import { APP_URI } from './mcp-html.mjs';
import { CONTAINER_MCP_TOOLS } from './mcp-container-tools-schema.mjs';
import { DATA_MCP_TOOLS } from './mcp-data-tools-schema.mjs';
import { FEED_MCP_TOOLS } from './feed-mcp-schema.mjs';
import { LINK_MCP_TOOLS } from './link-mcp.mjs';
import { PUBLISHER_MCP_TOOLS } from './publisher-mcp.mjs';
import { REASONS_SCHEMA } from './reasons.mjs';
import { deriveCollectionLists } from './type-registry.mjs';
import { WATCHER_MCP_TOOLS } from './watcher-mcp.mjs';
import { WORKBACK_MCP_TOOLS } from './workback-mcp.mjs';
import { TABLE_MCP_TOOLS } from './table-mcp.mjs';

export const ZONE = 'research';

export const { ALLOWED_READ_COLLECTIONS, APP_WRITABLE_COLLECTIONS, LIVE_MISSION_STORES } = deriveCollectionLists();

export const THOUGHTKNOT_TOOLS = [
  {
    name: 'open_thoughtknot',
    title: 'ThoughtKnot',
    description: 'Open the live Tier 2 research ThoughtKnot canvas in Antigravity.',
    inputSchema: {
      type: 'object',
      properties: { topic: { type: 'string', description: 'Optional workspace topic id to focus.' } },
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'ThoughtKnot', hideFloatingComposer: true },
          { type: 'global', title: 'ThoughtKnot' },
        ],
      },
    },
  },
  {
    name: 'thoughtknot_search',
    title: 'Search ThoughtKnot Research',
    description:
      'Full-text search across Tier 2 research notes, links, OCR text, and goals. A photo, drawing, label or group inside one note is found through that note, which names it in found_inside.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string' },
        collection: { type: 'string' },
        goalId: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
        pieces: { type: 'boolean', description: 'Also list the matching pieces inside each note, after it.' },
      },
    },
  },
  {
    name: 'thoughtknot_list',
    title: 'List ThoughtKnot Research Records',
    description: 'List Tier 2 research records in a collection (topics, items, relations, decisions, plans, etc.).',
    inputSchema: {
      type: 'object',
      required: ['collection'],
      properties: {
        collection: { type: 'string' },
        topic: { type: 'string' },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          description: 'Max records per page (default 50, max 200).',
        },
        offset: { type: 'integer', minimum: 0, description: 'Zero-based start offset (default 0).' },
      },
    },
  },
  {
    name: 'thoughtknot_get',
    title: 'Read ThoughtKnot Research Record',
    description: 'Read a single Tier 2 research record by collection and id.',
    inputSchema: {
      type: 'object',
      required: ['collection', 'id'],
      properties: { collection: { type: 'string' }, id: { type: 'string' } },
    },
  },
  {
    name: 'thoughtknot_propose_note',
    title: 'Propose Research Note',
    description:
      'Add or update a Tier 2 research note in ThoughtKnot. Always saved as trust_status="not checked" (never official).',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {
        id: { type: 'string' },
        topic: { type: 'string' },
        name: { type: 'string' },
        note: { type: 'string' },
        goal_ids: { type: 'array', items: { type: 'string' } },
        properties: { type: 'object' },
        spans: { type: 'array', items: { type: 'object' } },
        reasons: REASONS_SCHEMA,
        parent_id: { type: 'string' },
        order_idx: { type: 'number' },
        x: { type: 'number' },
        y: { type: 'number' },
      },
    },
  },
  {
    name: 'thoughtknot_propose_connector',
    title: 'Propose Research Connector',
    description:
      'Add a semantic connector between two Tier 2 research notes. Always saved as trust_status="not checked".',
    inputSchema: {
      type: 'object',
      required: ['from', 'to', 'label'],
      properties: {
        id: { type: 'string' },
        topic: { type: 'string' },
        from: { type: 'string' },
        to: { type: 'string' },
        label: { type: 'string' },
        why: { type: 'string' },
        routing_mode: { type: 'string', enum: ['auto_orthogonal', 'auto_curved', 'manual'] },
      },
    },
  },
  {
    name: 'thoughtknot_intake_run',
    title: 'Run Research Inbox Intake',
    description:
      'Process files dropped in research/inbox/ into ThoughtKnot (Tier 2 only). Set collection="sources" to file them in the shared References library.',
    inputSchema: {
      type: 'object',
      properties: {
        collection: { type: 'string', enum: ['items', 'entities', 'sources'] },
        ocrMode: { type: 'string', enum: ['none', 'mock', 'omlx'] },
        topic: { type: 'string' },
        goalId: { type: 'string' },
      },
    },
  },
  {
    name: 'thoughtknot_capture_reference',
    title: 'Capture Reference Document',
    description:
      'Capture an email, PDF, CSV, or statement into the Tier 2 shared References library (sources/). Deduplicates by SHA-256 or email_message_id and always stamps trust_status="not checked".',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string' },
        title: { type: 'string' },
        filename: { type: 'string' },
        mime: { type: 'string' },
        bodyText: { type: 'string' },
        rawBase64: { type: 'string' },
        refType: { type: 'string' },
        issuer: { type: 'string' },
        docDate: { type: 'string' },
        periodStart: { type: 'string' },
        periodEnd: { type: 'string' },
        emailMessageId: { type: 'string' },
        subject: { type: 'string' },
        from: { type: 'string' },
        to: { type: 'string' },
        accountRef: { type: 'string' },
        parentRefId: { type: 'string' },
        supersedes: { type: 'string' },
        goalIds: { type: 'array', items: { type: 'string' } },
        tags: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'thoughtknot_cite_reference',
    title: 'Cite Reference From Research or Planning',
    description:
      'Link any Research record (items, questions, decisions, plans) or Planning record (goals, contracts, spend, assets, risks) to a canonical sources/ Reference (always trust_status="not checked").',
    inputSchema: {
      type: 'object',
      required: ['referenceId', 'targetCollection', 'targetId'],
      properties: {
        referenceId: { type: 'string' },
        targetCollection: { type: 'string' },
        targetId: { type: 'string' },
        topic: { type: 'string' },
        spanId: { type: 'string' },
        quote: { type: 'string' },
        why: { type: 'string' },
      },
    },
  },
  {
    name: 'thoughtknot_app_snapshot',
    title: 'Refresh ThoughtKnot UI',
    description: 'App-only live refresh of Tier 2 research collections.',
    inputSchema: { type: 'object', properties: { topic: { type: 'string' } } },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'thoughtknot_app_save',
    title: 'Save ThoughtKnot UI Edit',
    description: 'App-only save for direct user edits in the Side Pane canvas (cannot self-confirm official).',
    inputSchema: {
      type: 'object',
      required: ['collection', 'record'],
      properties: { collection: { type: 'string' }, record: { type: 'object' } },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'thoughtknot_compose_page',
    title: 'Compose Publisher Page',
    description:
      'Compose a multi-view Publisher Page using any built-in or custom page preset without mutating content.',
    inputSchema: {
      type: 'object',
      required: ['pageId'],
      properties: {
        pageId: { type: 'string' },
        presetId: {
          type: 'string',
          description:
            'Optional preset override (tufte-doc, magazine-brief, dashboard-grid, freeform-canvas, or custom).',
        },
      },
    },
  },
  {
    name: 'thoughtknot_draft_mission',
    title: 'Draft Mission From Official Research',
    description:
      'Generate draft Mission goals and risks from verified official research items (all outputs forced trust_status="not checked").',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string' },
        save: {
          type: 'boolean',
          description: 'When true, saves draft goals, risks, and derived_from relations as not checked.',
        },
      },
    },
  },
  {
    name: 'thoughtknot_backup_status',
    title: 'SQLCipher Encrypted Backup Status',
    description: 'Check encrypted SQLCipher DB status and latest VACUUM INTO backup snapshot.',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'thoughtknot_backup_now',
    title: 'Run Encrypted SQLCipher Backup Now',
    description: 'Trigger an immediate atomic encrypted VACUUM INTO snapshot via the local SQLCipher daemon.',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'thoughtknot_app_restore',
    title: 'Restore Previous Version',
    description: 'App-only forward-logged restore of a record from its journal snapshot.',
    inputSchema: { type: 'object', required: ['versionId'], properties: { versionId: { type: 'string' } } },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'thoughtknot_app_delete',
    title: 'Delete ThoughtKnot UI Record',
    description: 'App-only delete for direct user actions in the Side Pane canvas.',
    inputSchema: {
      type: 'object',
      required: ['collection', 'id'],
      properties: {
        collection: { type: 'string' },
        id: { type: 'string' },
        expectedEtag: {
          type: 'string',
          description: 'Optimistic concurrency ETag required when deleting live SQLCipher Mission records.',
        },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'thoughtknot_core_query',
    title: 'Query Stage 2 Core Nodes',
    description:
      'Run a safe declarative query (guard_v1 or kv_v1; raw SQL banned) against Tier 2 research.sqlite Stage 2 nodes. Use role/kind (not type); for collections like topics use thoughtknot_list. Allowed core fields: id, role, kind, title, topic, context_id, lifecycle_status, trust_status, persistence, bin_state, created_by_kind, updated_by_kind, created_at, updated_at, plus queryable content.*/properties.* keys.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: {
          description:
            'Declarative guard_v1 object/JSON or kv_v1 string with explicit limit (e.g. "kind:note limit:20"). Allowed core fields: id, role, kind, title, topic, context_id, lifecycle_status, trust_status, persistence, bin_state, created_by_kind, updated_by_kind, created_at, updated_at, plus queryable content.*/properties.* keys (use role/kind instead of type; use thoughtknot_list for collections such as topics).',
        },
        grammar: { type: 'string', enum: ['guard_v1', 'kv_v1'] },
      },
    },
  },
  {
    name: 'thoughtknot_core_request',
    title: 'Call Stage 2–4 Core API (Tier 2)',
    description:
      'App-only Tier 2 research Core API bridge for Containers, Elements, Tags, Focus Filter, Groupings, Multi-media, Ink, and Timelines (private/ forbidden).',
    inputSchema: {
      type: 'object',
      required: ['path'],
      properties: {
        method: { type: 'string', enum: ['GET', 'POST', 'PATCH', 'DELETE'] },
        path: { type: 'string' },
        body: { type: 'object' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'thoughtknot_test_connection',
    title: 'Test Saved Connection',
    description:
      'App-only server-side connection check for saved oMLX, Fastmail, or SQLCipher settings (allows startup delay on oMLX; secrets never cross MCP).',
    inputSchema: {
      type: 'object',
      required: ['connector'],
      properties: {
        connector: { type: 'string', enum: ['omlx', 'fastmail', 'sqlcipher'] },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'thoughtknot_change_fastmail_key',
    title: 'Change Fastmail Key',
    description:
      'App-only: opens a macOS window on this computer where the owner types a new Fastmail key, then seals it locally. Takes no key argument and never returns the key.',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'thoughtknot_problem',
    title: 'Problems and Check My App',
    description:
      "App-only: notes that a screen failed, puts the problem report on this computer's clipboard, or tests the database, backups and background jobs. Never returns what the problem log says.",
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['note', 'copy', 'check'] },
        crash: { type: 'object', description: 'For note: name, meaning, screen and frames.' },
        number: { type: 'integer', description: 'For copy: one problem. Without it, the newest five.' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'thoughtknot_app_language',
    title: 'Language and Region Settings',
    description:
      "App-only: reads or changes the user's own language and format settings, from the app's window. Refused to an assistant.",
    inputSchema: {
      type: 'object',
      properties: {
        region: { type: 'object' },
        ai: { type: 'object' },
        device: { type: 'object' },
        words: { type: 'string' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  ...CONTAINER_MCP_TOOLS,
  ...DATA_MCP_TOOLS,
  ...PUBLISHER_MCP_TOOLS,
  ...WATCHER_MCP_TOOLS,
  ...FEED_MCP_TOOLS,
  ...LINK_MCP_TOOLS,
  ...TABLE_MCP_TOOLS,
  ...WORKBACK_MCP_TOOLS,
];

export const STUDIO_TOOLS = THOUGHTKNOT_TOOLS;
