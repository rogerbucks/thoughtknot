// A drawn graph (spec §3). The bar holds the problems badge, Fit, zoom out, zoom in, Full screen and Edit. The drawing
// zooms and pans by button, gesture and key, as the core's Zoom decides. It opens full screen, and a box's details when
// tapped or opened by keyboard. This ties together its folder's parts: bar, drawing, taps, details, where it is placed.
import { Lifecycle } from '../lifecycle';
import { inHost, isPhone, readInHostDirection } from '../host';
import {
  AcrossZoom,
  Zoom,
  arbuxOn,
  opticalSize,
  presetClasses,
  scrollsOneWay,
  zoomedType,
  type Drawn,
  type View,
} from '@thoughtknot/core';
import { SourceToggle } from './source-toggle';
import { readOnlyHere, whenPlaced } from './placement';
import { gateWrites } from './read-only';
import { renderProblems } from './problems-list';
import { listParked } from './parked';
import { Walk } from './walk';
import { playablePaths } from './path-play';
import { ViewMaker } from './view-maker';
import { AddThing } from './add-thing';
import { EditCard } from './edit-card';
import { sketchOn, type SketchTool } from './sketch-tool';
import { toggleExportForm } from '../export/export-form';
import { renderViewStrip } from './view-strip';
import { markLooks } from './rule-marks';
import { markProposal } from '../proposals/mark-proposal';
import { renderProposalStrip } from '../proposals/proposal-strip';
import { editButtonAs, overDrawing, renderBar } from './view-bar';
import { SpaceSwitch } from './space-switch';
import { describeDrawing, insertSvg, swapSvg } from './drawing-svg';
import { ViewSwitching } from './view-switches';
import { renderBesideFor } from './layout-step-line';
import { Taps, boxIn, type Target } from './taps';
import { foldInPlace } from './regroup';
import { DetailsPanel } from './details-panel';
import { Selection } from './selection';
import { drawnApart, middleThing, renderTypeStrip, spokenName, TypePlace, typeLeftAt, viewDrawn } from './type-strip';
import { bindViewportEvents } from './viewport-events';
import { FullScreen } from './full-screen';
import { Aids } from './viewer-aids';
import { showProfile } from './profile-shown';
import { Measuring, viewportSize, zoomSize } from './viewport-size';
import { LayoutGlide } from './layout-glide-svg';
import type { ViewOptions } from './view-options';

/** A thing's name's size at natural size in CSS pixels: the style's 12.5 points (§44, arbux_type). */
const NAME_PX = 12.5 / 0.75;

/** The paths that can be played, which the Export form offers as animated SVGs (§7). */
const played = (o: ViewOptions) => playablePaths(o.reading, o.graph);

/** A drawn graph with its bar, zoom, full screen, details and, in edit mode, the inspector. */
export class GraphView extends Lifecycle {
  readonly containerEl: HTMLElement; // the element the card is drawn in
  readonly o: ViewOptions; // what the card was given, behind the read-only gate; the plugin's tests reach it by this
  private zoom!: Zoom;
  private viewport!: HTMLElement;
  private svg: SVGSVGElement | null = null; // the drawing: Graphviz's SVG; a graph drawn as a table has `table` (§15)
  private table: HTMLElement | null = null;
  private across = false; // a wide tree, flow or timeline on a phone, scrolled across only; a table, by itself (§15)
  private detailsEl!: HTMLElement;
  private details!: DetailsPanel;
  private walk: Walk | null = null;
  private maker: ViewMaker | null = null;
  private adder: AddThing | null = null;
  private sketcher: SketchTool | null = null; // the drawings over the graph: drawn, hidden and made (§70)
  private readonly fullscreen: FullScreen;
  private sel!: Selection; // the selection and so the focus, the highlight, and untangling the drawing (§25)
  private aids!: Aids; // the mini-map, the quick-info tooltip and where the kept-open details go (§24)
  private editButton: HTMLButtonElement | null = null;
  private readonly taps: Taps;
  private readonly source: SourceToggle;
  private readonly readOnly: () => boolean;
  private drawn: Drawn; // as laid out now: the one given, or one laid out since (§25)
  private switching: ViewSwitching | null = null; // the View menu and its switches (§25); none for a table
  private unloaded = false;
  private legendSlot!: HTMLElement; // where the legend of moving links is (§7)
  private readonly place = new TypePlace(); // where the last card was left as its type changed (§15)
  private readonly measuring = new Measuring(() => this.viewport); // its size, read once a view (§25)
  private readonly glide = new LayoutGlide(() => this.viewport); // laid out again, it glides there (layout_glide)
  private readonly edits = new EditCard(this, () => ({ viewport: this.viewport, o: this.o, svg: this.svg })); // §72
  private readonly tableHands = () => ({ open: (t: Target) => this.open(t, false, true), edit: this.edits.cells() });
  // shown flat or in space by the side rail's four ways (§53), as its type drew it, unless a network (space_follows_type)
  readonly spaces = new SpaceSwitch(
    () => this.svg,
    () => this.o,
    () => this.sketcher?.shownSketch() ?? null, // the drawings over it, drawn in space too (§70)
    () => this.sel.untangle.explored(), // the globe faces you with an exploration's centre (§71)
    (mode) => this.aids?.tilted(mode) ?? false, // the new rendering shows 2.5D and 3D itself (phase P3)
  );

  constructor(containerEl: HTMLElement, options: ViewOptions) {
    super();
    this.containerEl = inHost(containerEl);
    // whether the card is where the note is only read: in reading view, or opened from a card that is (spec §3)
    this.readOnly = () => !!options.readOnly?.() || (options.mode === 'note' && readOnlyHere(containerEl));
    // every write goes through that one check, as do the card's parts: none is offered where the card is read-only
    this.o = gateWrites(viewDrawn({ ...options, readOnly: this.readOnly }), this.readOnly); // a view drawn live (§68)
    this.taps = new Taps(this.o.drawn.svg);
    this.drawn = this.o.drawn;
    this.source = new SourceToggle(containerEl, {
      viewport: () => this.viewport,
      details: () => this.detailsEl,
      source: () => this.o.source ?? '',
      keptOpen: () => !!this.o.aids?.detailsOpen,
    });
    this.fullscreen = new FullScreen({
      graph: options.graph,
      card: this,
      draw: (el, close) =>
        new GraphView(el, {
          ...this.place.forFull(this.o, this.spaces.mode()), // as a new type, it takes up where it was (§15, §53)
          drawn: this.drawn, // as laid out now, with the View menu's switches as they stand (§25)
          mode: 'full',
          onClose: close,
          readOnly: this.readOnly, // full screen opened in reading view is read-only too
        }),
      closed: (full) => {
        this.viewport.focus();
        if (full instanceof GraphView) void this.spaces.show(full.spaces.mode()); // flat or in space, as left (§53)
        this.switching?.sync(); // a switch turned in full screen holds here too (§25)
      },
    });
  }

  override onload(): void {
    const { problems, mode } = this.o,
      root = this.containerEl;
    readInHostDirection(root).addClass('thoughtknot-view', `is-${mode}`, ...presetClasses(this.o.aids?.preset)); // §69

    let list: HTMLElement | null = null;
    const placed = renderBar(root, this.o, {
      toggleProblems: (badge) => {
        if (!list) return;
        list.hidden = !list.hidden;
        badge.setAttribute('aria-expanded', String(!list.hidden));
      },
      ...this.spaces.zooming(() => this.aids?.stageZoom(this.zoom) ?? this.zoom), // in space or on the stage, its camera
      find: (b) => this.sel.untangle.toggleFind(b),
      legend: (b) => this.sel.untangle.toggleLegend(b),
      view: (b) => this.switching?.menu.toggle(b),
      fullScreen: (zen) => this.fullscreen.show(zen, root),
      space: (m) => void this.spaces.show(m), // 2D, 2.5D, 3D or the globe, from the side rail (type_rail)
      editHere: () => (this.o.editing?.()?.session ? this.o.onDoneEditing?.() : this.o.onEditHere?.()),
      toggleSource: (b) => this.source.toggle(b),
      export: () => this.o.exporting && toggleExportForm(root, { ...this.o.exporting, paths: played(this.o) }),
    });
    const { editing, source } = placed;
    this.spaces.bar(placed.space, this.o.graph, placed.types.rail, (x, y) => this.aids?.stage?.turnBy(x, y));
    this.editButton = placed.editButton;
    if (this.editButton) {
      this.showEditing();
      if (this.o.watchEditing)
        this.register(
          this.o.watchEditing(() => {
            this.showEditing();
            this.details.refresh();
          }),
        );
    }
    // finding a thing, the legend and the banner of an untangled drawing sit under the bar (§25); they change the picture only
    this.sel = new Selection(root, this.o, {
      svg: () => this.svg,
      zoom: () => this.zoom,
      details: () => this.details,
      open: (t, walking) => this.open(t, false, walking),
      taps: this.taps,
      drawing: () => this.drawing(),
      viewport: () => this.viewport,
      size: () => this.size(),
      switching: () => this.switching,
    });
    // the View menu's switches, under the bar with the rest that change the picture only (§25)
    if (this.o.switches)
      this.switching = new ViewSwitching(
        root,
        { ...this.o.switches, reading: this.o.reading },
        { drawing: () => this.drawing(), relaid: (d) => this.relaid(d), shown: () => this.apply(this.zoom.view()) },
        this,
      );
    list = renderProblems(root, problems, true, this.o.completeness);
    if (this.o.parked) listParked(list, this.o.parked, (k) => this.boxes().find((b) => b.key === k)?.text ?? k);
    showProfile(root, this.o); // the viewer's profile: the label, show-as-shared and the things due (§39)
    const tools = root.createDiv({ cls: 'thoughtknot-card-tools' }); // the card's tools, in one row under the bar
    this.walk = new Walk(root, this.o, () => this.svg ?? undefined, tools); // walked paths: Play, and Record while edited (§7)
    if (this.o.writeView) this.maker = new ViewMaker(tools, this.o); // a view made by tapping, while edited (§7)
    if (this.o.editing) this.adder = new AddThing(tools, this.o); // a thing added from its text, while edited (§5)
    const card = { svg: () => this.svg, drawn: () => this.drawn, taps: this.taps, zoom: () => this.zoom };
    this.sketcher = sketchOn(tools, this.o, { ...card, readOnly: this.readOnly, details: () => this.details });
    const view = this.o.view;
    const writes: HTMLElement[] = view
      ? renderViewStrip(root, view, () => this.sel.shownNow(this.zoom.view(), this.details.selectedKey()))
      : [];
    if (this.o.proposal) writes.push(...renderProposalStrip(root, this.o.proposal)); // a proposal's changes (§17), not in reading view
    const at = (v = this.zoom.view(), mid = middleThing(this.taps, v, this.viewport, this.svg)) =>
      typeLeftAt(v, this.details.selectedKey(), mode === 'full', this.spaces.mode(), mid);
    if (this.o.diagram) writes.push(...renderTypeStrip(root, this.o.diagram, this.readOnly, at, placed.types)); // its types (§15)
    // what its drawn moving links mean, by their icons (§7); filled again as the View menu lays it out again (§25)
    this.legendSlot = root.createDiv({ cls: 'thoughtknot-flow-legend-slot' });
    renderBesideFor(this.legendSlot, this.o, this.drawn.svg); // and the device's lines (§69)
    this.viewport = root.createDiv({
      cls: 'thoughtknot-viewport',
      attr: {
        tabindex: '0',
        role: 'group',
        'aria-label': spokenName(root, this.o, this.o.drawn.width ? this.boxes().length : 0),
      },
    });
    this.table = drawnApart(overDrawing(root, this.viewport, this), this.o.diagram, this.tableHands());
    if (!this.table)
      this.svg = insertSvg(this.viewport, this.o.drawn, this.drawing(), this.o.switches?.state.plan, this.o);
    this.glide.follow(this.o.drawn, (d) => this.drawn === this.o.drawn && this.relaid(d)); // its settled layout
    this.aids = new Aids(this, {
      o: this.o, // the aids: the mini-map, the quick-info tooltip and where the kept-open details go (§24)
      root,
      viewport: this.viewport,
      svg: () => this.svg,
      zoom: () => this.zoom,
      size: () => this.size(zoomSize),
      drawn: () => this.drawn,
      taps: this.taps,
      byKeyboard: () => this.sel.byKeyboard(),
      bend: { selected: () => this.details.selectedKey(), menu: () => this.switching }, // §68
      space: this.spaces, // its camera zooms semantic zoom as the flat zoom does
      stage: { open: (key) => this.open({ key }), clear: () => this.sel.clear(), room: (r) => this.details.room(r) },
    });
    if (this.svg) markLooks(this.svg, this.o); // the links its style moves, a view's fade and looks (§7), its rules (§56)
    if (!this.sel.untangle.reopen() && view?.shown?.legend?.length) this.sel.refresh(); // its legend, or exploration (§25, §71)
    if (this.o.proposal && this.svg) markProposal(this.svg, this.o.proposal.shown.marks); // a proposal: what it adds, changes, removes (§17)
    this.sketcher?.layer(); // the drawings over it, on top (§70)
    const d = this.drawing();
    if (d) describeDrawing(root, this.viewport, d); // the drawing as sentences, for screen readers (spec §11)
    this.detailsEl = root.createDiv({ cls: 'thoughtknot-details', attr: { role: 'region', 'aria-live': 'polite' } });
    this.detailsEl.hidden = true;
    const sw = this.switching;
    this.details = new DetailsPanel(this.detailsEl, this.svg ?? this.table ?? this.viewport, this.viewport, this.o, {
      ...this.sel.actions(),
      // a busy hub's details open or fold its links (§25)
      ...(sw ? { hub: (k: string) => sw.hub(k), toggleHub: (k: string) => sw.toggleHub(k) } : {}),
    });
    if (this.svg) this.details.pictures(this.svg); // the pictures its style draws on boxes (§18)
    this.aids.openDetails(this.details); // kept open, if the setting says (§24)
    // closing the details, by button, Escape or a tap on empty space, clears the selection and the focus with them (§25)
    this.details.onClosed = () => (this.sel.closed(), this.edits.hide());
    this.details.view = () => this.zoom.view(); // where a link that takes the card's tab leaves it (§18)
    const slot = mode === 'note' ? root.createDiv({ cls: 'thoughtknot-edit-slot' }) : null;

    // on a phone, a wide tree, flow or timeline is fitted to its height and scrolled across only (wide_types_phone)
    const room = Math.min(this.viewport.clientWidth || Infinity, activeWindow.innerWidth || Infinity);
    const type = this.o.diagram?.choice.drawn ?? 'network';
    this.across = !!this.table || (mode === 'note' && scrollsOneWay(type, isPhone(), this.o.drawn.width, room));
    const size = { width: this.o.drawn.width, height: this.o.drawn.height, fromRight: !!this.o.drawn.mirrored };
    this.zoom = new (this.across ? AcrossZoom : Zoom)(size, this.size(zoomSize), mode);
    this.zoom.onChange = (v) => this.measuring.during(() => this.apply(v));
    this.zoom.onExit = () => this.o.onClose?.();
    // a card drawn again as a new type, as the last was left (§15); a view saved as shown (§7); a link's back step (§18)
    const was = this.place.take(this.o, mode) ?? view?.shown ?? this.o.links?.cameBack();
    if (was?.zoom !== undefined) this.zoom.restore(was.zoom, was.x ?? 0, was.y ?? 0);
    this.apply(this.zoom.view());
    const { viewport, zoom, sel, details, taps, svg, o, fullscreen: full } = this,
      { info } = this.aids;
    const open = (t: Target, x?: boolean) => this.open(t, x),
      focus = (key: string) => boxIn(this.svg, key)?.focus({ preventScroll: true }),
      unfold = (fold: string, byKey?: boolean) =>
        foldInPlace(this.svg, this.zoom, fold, this.switching, byKey && focus);
    const host = { card: this, root, viewport, zoom, sel, details, taps, info, svg, open, unfold, o, full };
    bindViewportEvents({ ...host, space: this.spaces, sketch: this.sketcher, edits: this.edits.gestures });
    const observer = new ResizeObserver(() => (this.zoom.resize(this.size(zoomSize)), this.aids.placeDetails()));
    observer.observe(this.viewport);
    if (this.o.aids?.detailsOpen) observer.observe(root); // the card’s own width decides where the details go (§24)
    this.register(() => observer.disconnect());
    if (mode === 'full') this.viewport.focus();
    // what the card offers depends on where it is: in reading view it is read-only, with Source in place of Edit
    let gone = false;
    this.register(() => (gone = true));
    whenPlaced(
      root,
      () => {
        if (this.readOnly()) {
          [...editing, ...writes].forEach((b) => b.remove());
          this.editButton = null;
          slot?.remove();
          this.showEditing(); // Record, Make a view and Draw, built before the card was placed, offered no more
        } else {
          source?.remove();
          if (slot) this.o.onReady?.(slot);
          this.edits.columns(); // a button to add a card to each column of a board (§72)
        }
        const reopen =
          this.edits.handedOn() ?? this.o.editing?.()?.selected ?? (was?.selected ? { key: was.selected } : null);
        if (reopen) this.open(reopen); // handed on by an edit in place (§72), else the editor's or the saved selection
        this.place.takeUp(this.svg, taps, this.zoom, () => full.show(), this.spaces, this.size(zoomSize));
        void this.spaces.show(this.place.space() ?? this.o.inSpace ?? this.spaces.saved()); // as the last card, or its Render
      },
      () => !gone,
    );
  }

  /** The edit button as the card stands: a pencil to edit here, or, while edited, a view icon to finish (spec §4). */
  private showEditing(): void {
    // Record, Make a view and Add are offered only while the card is edited; Draw where the note can be written (§70)
    for (const tool of [this.walk, this.maker, this.adder, this.sketcher]) tool?.show();
    if (this.editButton) editButtonAs(this.editButton, !!this.o.editing?.()?.session);
  }

  override onunload(): void {
    this.place.leave(this.o, this.svg, this.zoom, this.spaces); // for the card drawn next (NEURO-7)
    this.unloaded = true;
    // a move under way ends with the card, and the sheet's watchers with it; a card unloaded before it was built has none
    (this.sel as Selection | undefined)?.stop();
    (this.aids as Aids | undefined)?.unload(); // its tooltip is on the page itself, so it goes with the card
    (this.details as DetailsPanel | undefined)?.unload();
    this.walk?.stop(); // a path playing on its own stops with its card: no step waits on the clock
    this.fullscreen.unload();
  }

  private drawing() {
    return this.o.reading.graphs.get(this.o.graph);
  }

  private boxes() {
    return this.o.reading.graphs.get(this.o.graph)?.boxes ?? [];
  }

  /** The viewport's size to draw it at, or by `zoomSize` to tell the zoom, kept as tall while regrouped (viewport-size.ts). */
  private size(of: typeof viewportSize = viewportSize) {
    return this.sel.held(of(this.measuring.box, this.drawn, this.o.mode, this.across, this.o.aids?.tallest));
  }

  /**
   * The graph laid out again, as a View menu switch, a stub, a box or a settled layout asks (§25, layout_live_loop). It
   * goes in the same SVG element, marked, sized and tapped afresh, keeping the selection, its details and the keyboard.
   */
  private relaid(drawn: Drawn): void {
    const svg = this.svg;
    if (!svg || this.unloaded) return; // a card gone while its layout ran has nothing to put it in
    const was = activeDocument.activeElement,
      on = was && svg.contains(was) ? was.getAttribute('id') : null;
    const seen = this.spaces.mode() ? null : this.glide.before(svg, this.taps, this.zoom.view()); // in space it glides there
    this.drawn = drawn;
    this.walk?.stop(); // a path playing marks the drawing it began on: it stops, and is played again on this one
    swapSvg(svg, drawn, this.drawing(), this.o.switches?.state.plan, this.o);
    this.details.pictures(svg); // the pictures went with the drawing: each box drawn now gets its own, by its key (§18)
    renderBesideFor(this.legendSlot, this.o, this.drawn.svg); // and the device's lines (§69)
    markLooks(svg, this.o); // the links its style moves, on both lines of a trunk (§7), and its looks
    if (this.o.proposal) markProposal(svg, this.o.proposal.shown.marks);
    this.taps.reset(drawn.svg);
    this.sketcher?.layer(); // the drawings follow what they are pinned to (§70)
    this.aids.redrawn(drawn);
    this.zoom.resize(this.size(zoomSize), { width: drawn.width, height: drawn.height });
    const pinned = this.o.switches?.state.layout.pinned; // as the View menu pins it (layout_strategy_variables)
    if (seen) this.glide.after(svg, this.taps, this.zoom, seen, this.details.selectedKey(), pinned); // r_keep_place
    this.sel.redrawn();
    this.glide.follow(drawn, (d) => this.drawn === drawn && this.relaid(d)); // a quick picture's settled layout
    this.details.reselect();
    if (on) svg.querySelector<SVGElement>(`#${on}`)?.focus({ preventScroll: true });
    this.apply(this.zoom.view());
  }

  private apply(v: View): void {
    this.svg?.setAttribute('width', String(v.width));
    this.svg?.setAttribute('height', String(v.height));
    // labels by zoom: link labels hidden while too small to read, but on a link in focus or highlighted (§25)
    this.svg?.toggleClass('thoughtknot-labels-hidden', !!this.switching?.labelsHidden(v.scale));
    this.svg?.toggleClass('thoughtknot-labels-small', !!this.switching?.labelsSmall(v.scale)); // names_links_legible_2d
    this.table?.setCssProps({ '--thoughtknot-scale': String(v.scale) });
    this.viewport.setCssProps({
      '--thoughtknot-x': `${v.x}px`,
      '--thoughtknot-y': `${v.y}px`,
      '--thoughtknot-height': `${this.size().height}px`,
      '--thoughtknot-touch': this.zoom.touchAction(),
      '--thoughtknot-text-scale': String(v.scale / (this.zoom.fitScale() || 1)), // a table's words, fitted at 1 (§15)
    });
    this.arbuxZoom(v.scale);
    this.viewport.toggleClass('is-zoomed', this.zoom.zoomedIn());
    this.aids.viewChanged(v);
    this.sel.viewChanged(); // the arrow to a selection out of view follows (§25)
    this.edits.place(); // and the editor beside it (§72)
  }

  /** Arbux type (§44, arbux_type): the names' optical size from their size on screen, and frames bolder when tiny. */
  private arbuxZoom(scale: number): void {
    const on = arbuxOn();
    this.viewport.setCssProps({ '--thoughtknot-opsz': on ? String(opticalSize(NAME_PX, scale)) : '' });
    this.viewport.toggleClass('thoughtknot-tiny-words', on && zoomedType(NAME_PX, scale).tiny);
  }

  /** Opens a box or link; with `extend` (Shift), a second thing asks for the shortest path from the one selected (§25).
   * An arrow key's `walking` only moves the selection: it never answers a question for a second thing. */
  private open(t: Target, extend = false, walking = false): void {
    // while recording a walk, or making a view, a tap chooses rather than opening details (§7)
    if ('key' in t && (this.walk?.tap(t.key) || this.maker?.tap(t.key))) return;
    if ('key' in t && !walking && this.sel.second(t.key, extend)) return;
    if ('key' in t) this.details.showDetails(t.key);
    else if ('link' in t) this.details.showLink(t.link);
    else {
      const e = this.drawing()?.estimates[t.estimate];
      if (e) this.details.showEstimate(e, t.estimate);
    }
    this.sel.select(t); // the focus: it, its links and what is at their other ends stay at full strength (§25)
    this.edits.show(t); // and the editor beside it, where the note can be written (edit_card)
    // while the block is edited, where it is written is selected in the text — an estimate's misspelt word too (§4)
    this.o.onSelect?.('key' in t ? { thing: t.key } : t);
  }
}
