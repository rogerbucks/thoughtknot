// The layout engine kept apart from the interface (spec §9, layout_contained). The drawing instructions are written and
// Graphviz run in a worker, behind the limits of layout-limits.ts. So a huge or hostile graph never freezes the page.
// The core holds both sides of the talk: the worker's (serveLayouts) and the page's (LayoutRunner). It is handed the
// port between them, so it stays host-free: the plugin gives it a Web Worker, a test a fake or a thread. The worker
// draws with render.ts's own steps. So a drawing is byte for byte the same wherever it is laid out (spec §12,
// layout_byte_identical).
import type { GraphDrawing } from './note-reading.ts';
import { PALETTES } from './palette.ts';
import { chosen, directions, QUICK_LAYOUT, drawnSvg, svgOf } from './render.ts';
import { TYPE_STRATEGY } from './layouts/layout-options.ts';
import { CurvesSaved } from './curves-saved.ts';
import type { Drawn, Engine } from './render.ts';
import { counted, LAYOUT_LIMITS, measured, PAGE_LIMITS } from './layout-limits.ts';
import type { LayoutLimits, Refusal } from './layout-limits.ts';
import type { ExportTheme } from './settings.ts';
import { nextStep } from './layouts/cheaper.ts';
import { LayoutFailure } from './layout-port.ts';
export { LayoutFailure, inThreadPort } from './layout-port.ts';
import { needsPlacing, placedFor } from './layouts/offered.ts';
import { fontIn, keptAs } from './layouts/drawing-font.ts';
import { KeptSpots } from './layouts/kept-spots.ts';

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

/** The host's timers: the core has none of its own. */
export interface Clock {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
}

/** What the runner says once, to be told to a person: that layouts moved to the page, or stopped. */
export type Told = 'on-the-page' | 'stopped';

/** How the runner is set up by its host. */
export interface RunnerOptions {
  /** Starts a worker. Absent, or throwing, where none can run. */
  worker?: () => LayoutPort;
  /** A port to the engine on the page's own thread, for where no worker can run. */
  page: () => LayoutPort;
  clock: Clock;
  /** The limits in a worker, read for each drawing, so a setting can change them. */
  limits?: () => LayoutLimits;
  /** The limits on the page's own thread. */
  pageLimits?: () => LayoutLimits;
  /** Told once when the layout moves to the page, and once when layouts stop. */
  told?: (what: Told, why?: unknown) => void;
}

/** The fewest things a live drawing has for a quick first picture to be drawn before its settled layout. */
export const LIVE_LEAST = 100;

/** How many layouts in a row may time out before no more workers are started. */
export const TIMEOUTS_BEFORE_STOPPING = 3;

/**
 * The worker's side. It starts its engine at once and says when it is ready, or why it failed. Then it writes each
 * drawing's instructions, refuses one over the source limit, and lays the rest out.
 */
export function serveLayouts(scope: LayoutScope, load: () => Promise<Engine>): void {
  const engine = Promise.resolve().then(load);
  const saved = new CurvesSaved();
  scope.onmessage = ({ data: { id, drawing, sourceBytes, theme } }) => {
    const answer = async (): Promise<LayoutReply> => {
      const asked = directions(drawing);
      const refusal = measured(asked, sourceBytes);
      if (refusal) return { id, refusal };
      const e = await engine;
      const font = fontIn(e, theme ? undefined : drawing.font); // an export stays in Helvetica
      const key = (d: { dot: string }) => keptAs(d.dot, font);
      // a large graph's drawing is kept, so one opened again is drawn at once (curves_saved)
      const large = drawing.boxes.length > QUICK_LAYOUT;
      // a big live drawing not kept is shown first in rows, one pass over it, then as it settles (layout_live_loop).
      // One placed by its type, such as a radial one's rings, is not: all would jump (Roger, 3 Nov 2026: nodes stay put)
      const kept = large && asked.every((d) => saved.get(key(d)) !== undefined);
      const rings = asked.some((d) => d.dot.includes(TYPE_STRATEGY));
      // nor is one drawn again with its things kept where they were: it has nothing to settle (things_stay_put)
      const again = !!drawing.kept && Object.keys(drawing.kept).length > 0;
      const quick =
        drawing.live && !theme && !drawing.step && drawing.boxes.length >= LIVE_LEAST && !kept && !rings && !again;
      const rows = quick ? directions({ ...drawing, step: 'rows' })[0] : undefined;
      if (rows?.own) scope.postMessage({ id, early: chosen([rows], [svgOf(e, rows.dot, drawing.routing, true)]) });
      // direct and curved links are drawn again from Graphviz's marks (untangle_direct); any other routing is its own
      const drawnOf = (d: (typeof asked)[number]): string => drawnSvg(e, d, drawing.routing);
      const svgs = asked.map((d) => (!large ? drawnOf(d) : (saved.get(key(d)) ?? saved.keep(key(d), drawnOf(d)))));
      return { id, drawn: chosen(asked, svgs, theme && PALETTES[theme]) };
    };
    void answer().then(
      (reply) => scope.postMessage(reply),
      (e: unknown) => scope.postMessage({ id, error: said(e) }),
    );
  };
  engine.then(
    () => scope.postMessage({ ready: true }),
    (e: unknown) => scope.postMessage({ ready: false, error: said(e) }),
  );
}

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Why an engine is given up on that did not say it was ready in time: its message is for a developer. */
const SLOW_START = new Error('the layout engine took too long to start');

interface Job {
  drawing: GraphDrawing;
  owner: object | undefined;
  theme: ExportTheme | undefined;
  done: (result: Drawn | Refusal | Error | null) => void;
  id?: number;
  timer?: unknown;
}

/**
 * The page's side: lays drawings out in one worker, reused, one layout at a time. A worker says when its engine is
 * ready. Only then is a layout handed to it, given the time limit from that moment. So neither a cold start nor a wait
 * behind a stuck layout is charged to it. A worker past the limit is terminated. Its layout goes first again, by the
 * next cheaper step, in a fresh worker. Only one past the last step times out. After TIMEOUTS_BEFORE_STOPPING in a
 * row, none is started again. Layouts move to the page's own thread only when
 * the first worker cannot start, or its engine fails. One already handed to a worker never moves. Those queued by then
 * are held again to the page's lower limits, as the ones asked for afterwards are.
 */
export class LayoutRunner {
  private readonly o: RunnerOptions;
  private port: LayoutPort | null = null;
  private ready = false;
  private startTimer: unknown = null;
  private everReady = false;
  private onPage = false;
  /** Layouts in a row that timed out, or whose worker could not start: at TIMEOUTS_BEFORE_STOPPING, none is started. */
  private failures = 0;
  private busy: Job | null = null;
  private readonly queue: Job[] = [];
  private next = 1;
  /** The drawing each owner asked for last, while a plug-in's layout places it, so an older one placed late is dropped. */
  private readonly placing = new WeakMap<object, GraphDrawing>();
  private readonly kept = new KeptSpots(); // each card's last spots (things_stay_put)

  constructor(options: RunnerOptions) {
    this.o = options;
    if (!options.worker) this.toPage(null);
  }

  private limits(): LayoutLimits {
    return this.onPage ? (this.o.pageLimits?.() ?? PAGE_LIMITS) : (this.o.limits?.() ?? LAYOUT_LIMITS);
  }

  private closed = false;

  /**
   * The drawing, laid out and themed; or why it is not drawn; or null when it is no longer wanted. It is no longer
   * wanted when the runner closed, or a newer drawing for the same `owner` superseded it before its layout started.
   * Rejects when the engine fails. With a `theme` it is themed in that fixed palette, as an export is. That runs under
   * the same limits and in the same worker. A drawing that chooses a plug-in's layout is placed by it here, where the
   * plug-in runs. Its spots go to the worker with it (layouts/offered.ts, layout_plugins).
   */
  draw(drawing: GraphDrawing, owner?: object, theme?: ExportTheme): Promise<Drawn | Refusal | null> {
    if (this.closed) return Promise.resolve(null);
    if (owner) this.placing.set(owner, drawing);
    if (needsPlacing(drawing))
      return placedFor(drawing).then((placed) =>
        this.closed || (owner && this.placing.get(owner) !== drawing) ? null : this.draw(placed, owner, theme),
      );
    if (owner)
      for (const old of this.queue.filter((j) => j.owner === owner)) {
        this.queue.splice(this.queue.indexOf(old), 1);
        old.done(null);
      }
    const over = counted(drawing, this.limits());
    if (over) return Promise.resolve(this.paged(over));
    if (this.isStopped()) return Promise.resolve(this.stopped());
    const asked = drawing;
    if (owner && !theme) drawing = this.kept.onto(owner, drawing);
    return new Promise((resolve, reject) => {
      const heard = (r: Drawn | Refusal | null) => (owner && !theme && this.kept.heard(owner, asked, r), r);
      this.queue.push({ drawing, owner, theme, done: (r) => (r instanceof Error ? reject(r) : resolve(heard(r))) });
      this.pump();
    });
  }

  /** Stops the worker, and answers every layout waiting on it with null: no longer wanted. */
  close(): void {
    this.closed = true;
    for (const job of this.queue.splice(0)) job.done(null);
    const busy = this.busy;
    this.busy = null;
    this.drop();
    if (busy) {
      this.o.clock.clearTimeout(busy.timer);
      busy.done(null);
    }
  }

  /** Lets layouts run again after they were stopped for too many in a row (risk UX-4). */
  resume(): void {
    this.failures = 0;
  }

  private isStopped(): boolean {
    return !this.onPage && this.failures >= TIMEOUTS_BEFORE_STOPPING;
  }

  private stopped(): Refusal {
    return { reason: 'stopped', failures: this.failures };
  }

  /** A size refusal, marked as the page's when the page's tighter limits applied. */
  private paged(r: Refusal): Refusal {
    return this.onPage && r.reason === 'too-large' ? { ...r, page: true } : r;
  }

  private pump(): void {
    if (this.busy || !this.queue.length || this.isStopped()) return;
    if (!this.port) this.start();
    if (!this.port || !this.ready) return; // a job waits for the engine to be ready: a cold start is not its time
    const job = this.queue.shift() as Job;
    this.busy = job;
    const { ms, sourceBytes } = this.limits();
    job.id = this.next++;
    job.timer = this.o.clock.setTimeout(() => {
      this.drop(); // the worker may be stuck for ever: stop it, and start afresh for the next layout
      // never shown as text for being slow: it is laid out again first, by the next cheaper step (layout_never_text)
      const step = nextStep(job.drawing);
      if (!step) return this.failed(job, { reason: 'timed-out', ms });
      this.busy = null;
      this.queue.unshift({ drawing: { ...job.drawing, step }, owner: job.owner, theme: job.theme, done: job.done });
      this.pump();
    }, ms);
    const request: LayoutRequest = { id: job.id, drawing: job.drawing, sourceBytes };
    if (job.theme) request.theme = job.theme;
    this.port.postMessage(request);
  }

  /** Starts a worker, or the page's port; the first that cannot start sends layouts to the page from then on. */
  private start(): void {
    let port: LayoutPort;
    try {
      port = this.onPage || !this.o.worker ? this.o.page() : this.o.worker();
    } catch (e) {
      this.failedToStart(e);
      return;
    }
    this.port = port;
    this.ready = false;
    this.startTimer = this.o.clock.setTimeout(() => {
      if (port === this.port && !this.ready) this.failedToStart(SLOW_START);
    }, this.limits().startMs);
    port.onmessage = ({ data }) => {
      if (port !== this.port) return;
      if ('ready' in data) {
        this.o.clock.clearTimeout(this.startTimer);
        if (data.ready) {
          this.ready = this.everReady = true;
          this.pump();
        } else this.failedToStart(new Error(data.error));
        return;
      }
      const job = this.busy;
      if (!job || data.id !== job.id) return;
      if ('early' in data) return this.early(job, data.early);
      this.failures = 0;
      this.settle(
        job,
        'drawn' in data ? data.drawn : 'refusal' in data ? this.paged(data.refusal) : new Error(data.error),
      );
    };
    port.onerror = (why) => {
      if (port !== this.port) return;
      if (!this.ready) {
        this.failedToStart(why);
        return;
      }
      // a worker that fails while laying out: its layout fails, never retried anywhere, and the next starts a fresh one
      const job = this.busy;
      this.drop();
      if (job) this.settle(job, new LayoutFailure('worker', said(why)));
      else this.pump();
    };
  }

  /**
   * A worker that could not start. The first ever sends layouts to the page from then on: none had been handed to it. A
   * later one, replacing a worker that timed out, fails the layout waiting for it. It counts as a failure in a row. On
   * the page, the engine's own failure fails the layout waiting, as a loud fallback.
   */
  private failedToStart(why: unknown): void {
    this.o.clock.clearTimeout(this.startTimer);
    this.drop();
    if (!this.everReady && !this.onPage) {
      this.toPage(why);
      this.pump();
      return;
    }
    const job = this.queue.shift();
    const error = new LayoutFailure('start', said(why), why === SLOW_START);
    if (this.onPage) {
      if (job) this.settle(job, error);
    } else if (job) this.failed(job, error);
    else if (++this.failures === TIMEOUTS_BEFORE_STOPPING) this.o.told?.('stopped', this.failures);
  }

  /**
   * From now on layouts run on the page's own thread, where nothing can stop one. Those already queued were checked
   * against the worker's limits when they were asked for. So they are checked again against the page's, and the ones
   * over are refused: a layout gets the limits of the thread it runs on.
   */
  private toPage(why: unknown): void {
    this.onPage = true;
    this.o.told?.('on-the-page', why);
    const limits = this.limits();
    for (const job of [...this.queue]) {
      const over = counted(job.drawing, limits);
      if (!over) continue;
      this.queue.splice(this.queue.indexOf(job), 1);
      job.done(this.paged(over));
    }
  }

  /**
   * A layout that timed out, or whose replacement worker could not start: one more failure in a row. At the last one
   * allowed, no worker is started again, and every layout waiting is told so.
   */
  private failed(job: Job, result: Refusal | Error): void {
    this.failures++;
    if (!this.isStopped()) {
      this.settle(job, result);
      return;
    }
    this.o.clock.clearTimeout(job.timer);
    if (this.busy === job) this.busy = null;
    job.done(result);
    this.o.told?.('stopped', this.failures);
    for (const waiting of this.queue.splice(0)) waiting.done(this.stopped());
  }

  /**
   * A quick first picture of `job`, given at once with its settled layout still coming as `better`. The settled one
   * answers `better`; a refusal, a failure or no longer being wanted answers it with null (layout_live_loop).
   */
  private early(job: Job, drawn: Drawn): void {
    const first = job.done;
    const better = new Promise<Drawn | null>((r) => (job.done = (x) => r(x && 'svg' in x ? x : null)));
    first({ ...drawn, better });
  }

  private settle(job: Job, result: Drawn | Refusal | Error | null): void {
    this.o.clock.clearTimeout(job.timer);
    if (this.busy === job) this.busy = null;
    job.done(result);
    this.pump();
  }

  private drop(): void {
    this.o.clock.clearTimeout(this.startTimer); // a worker put away before it was ready is not waited for
    this.port?.terminate();
    this.port = null;
    this.ready = false;
  }
}
