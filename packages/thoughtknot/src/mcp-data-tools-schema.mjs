// Zero-dependency MCP tool schemas for generic Tier 2 data tools.
const prop = (type, description, extra) => ({ type, description, ...extra });

export const DATA_TOOL_MAX_BATCH = 50;

export const DATA_MCP_TOOLS = Object.freeze([
  {
    name: 'thoughtknot_propose_record',
    title: 'Propose Typed Research Record',
    description:
      'Create/update one record or a batch (max 50) in a writable Tier 2 research/ collection. Forces trust_status="not checked" and source="ai", validates media blocks, and routes live Mission stores through SQLCipher fail-closed.',
    inputSchema: {
      type: 'object',
      required: ['collection'],
      properties: {
        collection: prop('string', 'Writable collection id from thoughtknot_list_types.'),
        id: prop('string', 'Optional safe record id for single-record create/update.'),
        record: prop('object', 'Single record payload (mutually exclusive with records).'),
        records: prop('array', 'Batch up to 50 payloads (mutually exclusive with record).', {
          maxItems: DATA_TOOL_MAX_BATCH,
          items: { type: 'object' },
        }),
        topic: prop('string', 'Optional default workspace topic id.'),
        reason: prop('string', 'Optional short journal/audit reason.'),
      },
    },
  },
  {
    name: 'thoughtknot_get_derived',
    title: 'Get Derived Mission Rollups',
    description:
      'Read-only Tier 2 rollup query over live Mission stores. Defaults to compact KPI summary and section counts; pass section/sections or detail="full" for detailed slices.',
    inputSchema: {
      type: 'object',
      properties: {
        section: prop('string', 'Single section key to return (implies detail="full" unless detail is set).'),
        sections: prop('array', 'Section keys to return (omit for all).', { items: { type: 'string' } }),
        detail: prop('string', 'Output detail level: "summary" (default) or "full".', { enum: ['summary', 'full'] }),
        today: prop('string', 'Optional YYYY-MM-DD reference date.'),
        cashFloor: prop('number', 'Optional cash floor threshold for crunch-month detection.'),
      },
    },
  },
  {
    name: 'thoughtknot_list_types',
    title: 'List ThoughtKnot Data Types & Views',
    description:
      'Read-only catalog of registered ThoughtKnot data types and views. Defaults to compact summary; pass detail="full" for fields[].',
    inputSchema: {
      type: 'object',
      properties: {
        group: prop('string', 'Optional group filter (workspace, later, mission, system).'),
        writableOnly: prop('boolean', 'When true, return only writable data types.'),
        includeViews: prop('boolean', 'Include registered top-level views (default true).'),
        detail: prop('string', 'Output detail level: "summary" (default) or "full".', { enum: ['summary', 'full'] }),
      },
    },
  },
]);
