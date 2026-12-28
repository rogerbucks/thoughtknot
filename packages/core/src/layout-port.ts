// Parts of a layout worker's talk that need no worker (spec §9, layout_contained). One is a port served on the page's
// own thread, for where no worker can run. The other is the failure a layout gives when its worker or engine fails.
import type { Refusal } from './layout-limits.ts';
import type { GraphDrawing } from './note-reading.ts';
import type { Drawn } from './render.ts';
import type { ExportTheme } from './settings.ts';

/**
 * What the page asks the worker: one drawing laid out, and the most drawing instructions it may write for it. With a
 * `theme` it is themed in that fixed palette, as an export is; without, in the host's own.
 */
export interface LayoutRequest {
  id: number;
  drawing: GraphDrawing;
  sourceBytes: number;
  theme?: ExportTheme;
}

/**
 * What the worker says. Once, as it starts, it says that its engine is ready or why it failed. Then, to each request,
 * it sends the drawing, the source limit it was over, or what went wrong. For a live drawing it may first send a
 * quick, early picture (layout_live_loop).
 */
export type LayoutReply =
  | { ready: true }
  | { ready: false; error: string }
  | { id: number; drawn: Drawn }
  | { id: number; early: Drawn }
  | { id: number; refusal: Refusal }
  | { id: number; error: string };

/** The page's end of a worker, shaped as a browser's Worker is. */
export interface LayoutPort {
  postMessage(request: LayoutRequest): void;
  terminate(): void;
  onmessage: ((event: { data: LayoutReply }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

/** The worker's own end, shaped as a Web Worker's `self` is. */
export interface LayoutScope {
  postMessage(reply: LayoutReply): void;
  onmessage: ((event: { data: LayoutRequest }) => void) | null;
}

/**
 * A layout that failed: its worker failed while laying out (`worker`), or its engine could not start (`start`). `why`
 * is the cause's own words, and `slow` marks an engine that took too long to start. Its message is for a developer; a
 * host says it from the catalogue by its stage (hosts/refusal-words.ts).
 */
export class LayoutFailure extends Error {
  readonly stage: 'worker' | 'start';
  readonly why: string;
  readonly slow: boolean;
  constructor(stage: 'worker' | 'start', why: string, slow = false) {
    super(stage === 'worker' ? `the layout worker failed: ${why}` : `the layout engine could not start: ${why}`);
    this.stage = stage;
    this.why = why;
    this.slow = slow;
    this.name = 'LayoutFailure';
  }
}

/** A port to a worker served on this thread, for where no worker can run: the same talk, with no time limit possible. */
export function inThreadPort(serve: (scope: LayoutScope) => void): LayoutPort {
  let open = true;
  const later = (run: () => void) => void Promise.resolve().then(() => open && run());
  const scope: LayoutScope = {
    onmessage: null,
    postMessage: (reply) => later(() => port.onmessage?.({ data: reply })),
  };
  const port: LayoutPort = {
    onmessage: null,
    onerror: null,
    postMessage: (request) => later(() => scope.onmessage?.({ data: request })),
    terminate: () => (open = false),
  };
  serve(scope);
  return port;
}
