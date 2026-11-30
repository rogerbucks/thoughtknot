// A rule's look in the style graph, checked (editor spec §56). It is a Look with a `when` or a `lens`. style-checks.ts
// reads it like any look. Its faults are problems on its line, each with its fix.
import gs from '@thoughtknot/graph-spec';
import type { Problem } from './note-reading.ts';
import { BADGES, DEFAULT_BADGE, ICONS, MOST_STEPS, SHAPES, SIZES, WEIGHTS } from './rule-words.ts';
import type { RawThing, StyledNames } from './style-checks.ts';
import { FORMATS, LINES, STYLE_HUES, orList, styleProblem } from './style-graph.ts';
import type { Look } from './style-graph.ts';
import { reader } from './style-reader.ts';
import type { ThingReader } from './style-reader.ts';
import { word as say } from './words.ts';

/** That `key` must be one of `among`. */
const mustBe = (key: string, among: readonly string[]) => say('styling.must-be', { key, among: orList(among) });

/**
 * A rule's look, checked (§56). It has a `when` that reads, or names a lens of the graph, not both. It holds in at most
 * one view or path. It may name a kind, or a relationship type for links. It must say what it means, for the legend.
 * It must give more than a colour: a badge, a line, a shape, an icon or a weight (rule_look_not_colour_alone).
 */
export function ruleLookOf(raw: RawThing, names: StyledNames, out: Problem[]): Look | null {
  const r = reader(raw, names, out),
    has = (k: string) => raw.props[k] !== undefined;
  if (has('bands') || has('steps')) return bandsOf(raw, names, out);
  if (has('when') && has('lens')) {
    r.report(say('styling.rule.when-and-lens'), say('styling.remove-one'));
    return null;
  }
  if (has('view') && has('path')) {
    r.report(say('styling.look.view-and-path'), say('styling.remove-one'));
    return null;
  }
  if (has('thing') || has('from') || has('to') || (has('type') && (has('kind') || has('lens')))) {
    r.report(say('styling.rule.target'), say('styling.rule.target.fix'));
    return null;
  }
  const before = out.length,
    look: Look = { at: raw.at };
  const when = r.text('when'),
    lens = r.name('lens', names.lenses, say('styling.what.lens'));
  if (when !== undefined) {
    const wrong = gs.guardProblem(when);
    if (wrong) r.report(say('styling.rule.when-unread', { why: wrong }), say('styling.rule.when-unread.fix'));
  }
  const view = r.text('view'),
    path = r.name('path', names.paths, say('styling.what.path'), say('styling.what.path-id'));
  const kind = r.name('kind', names.kinds, say('styling.what.kind')),
    type = r.name('type', names.types, say('styling.what.type'));
  const colour = r.word('colour', STYLE_HUES, (written) => say('styling.look.colour-unknown', { written }));
  const line = r.word('line', LINES, mustBe('line', LINES)),
    format = r.word('format', FORMATS, mustBe('format', FORMATS)),
    badge = r.word('badge', BADGES, mustBe('badge', BADGES));
  const shape = r.word('shape', SHAPES, mustBe('shape', SHAPES)),
    icon = r.word('icon', ICONS, mustBe('icon', ICONS)),
    weight = r.word('weight', WEIGHTS, mustBe('weight', WEIGHTS)),
    size = r.word('size', SIZES, mustBe('size', SIZES));
  const means = r.text('means'),
    off = raw.props['off'];
  // turned off is true or false, never a word (rule_look_off)
  if (off !== undefined && typeof off !== 'boolean')
    r.report(mustBe('off', ['true', 'false']), mustBe('off', ['true', 'false']));
  if (out.length > before) return null;
  // a look that changes only a colour is warned of, never dropped (look_rule_checked).
  // It is drawn with a default badge until a second sign is picked, and one press adds the badge
  const colourOnly = !badge && !line && !shape && !icon && !weight;
  if (colourOnly && !raw.misspelt) out.push(colourOnlyWarning(raw, names));
  if (!means) {
    r.missing(say('styling.rule.means'), say('styling.rule.means.fix'));
    return null;
  }
  Object.assign(
    look,
    when !== undefined ? { when } : { lens },
    view !== undefined ? { view } : {},
    path !== undefined ? { path } : {},
    kind !== undefined ? { kind } : {},
    type !== undefined ? { type } : {},
    colour !== undefined ? { colour } : {},
    line ? { line } : {},
    format ? { format } : {},
    badge ? { badge } : colourOnly ? { badge: DEFAULT_BADGE, badgeDefault: true } : {},
    shape ? { shape } : {},
    icon ? { icon } : {},
    weight ? { weight } : {},
    size ? { size } : {},
    { means },
    off === true ? { off: true } : {},
  );
  return look;
}

/**
 * The warning for a look that changes only a colour (look_rule_checked). It is a warning, not an error, so the look is
 * kept. Its fix lists the second signs, and its edit adds a badge before the colour in one press.
 */
export function colourOnlyWarning(raw: RawThing, names: StyledNames, rule = true): Problem {
  const at = raw.keySpan('colour') ?? raw.keySpan('when') ?? raw.keySpan('lens');
  // a look that is not a rule has no badge: its default sign is the numbered tag its colour already takes
  const [said, fix, title, add] = rule
    ? [
        say('styling.rule.second-sign'),
        say('styling.rule.second-sign.fix'),
        say('styling.rule.second-sign.title'),
        `badge: '${DEFAULT_BADGE}', `,
      ]
    : [
        say('styling.look.colour-only'),
        say('styling.look.colour-only.fix'),
        say('styling.look.colour-only.title'),
        "line: 'dashed', ",
      ];
  return {
    ...styleProblem(names.graph, raw.at, 'GN809', said, fix),
    severity: 'warning',
    fixTitle: title,
    ...(at ? { insert: { line: at.line, character: at.character, text: add } } : {}),
  };
}

/**
 * Reports a badge, shape, icon, weight or size written on a look that is not a rule: they are for a rule. True when
 * there was one.
 */
export function ruleOnlySign(raw: RawThing, r: ThingReader): boolean {
  const sign = (['badge', 'shape', 'icon', 'weight', 'size'] as const).find((k) => raw.props[k] !== undefined);
  if (sign)
    r.report(say('styling.rule.badge-needs-rule', { sign }), say('styling.rule.badge-needs-rule.fix', { sign }));
  return sign !== undefined;
}

/**
 * Warns of a colour on one thing or one link type that has no second sign, and keeps the look (look_rule_checked).
 * A kind's own colour is not warned of, for a kind is always also shown by its name (colour_never_alone).
 */
export function warnColourOnly(look: Look, raw: RawThing, names: StyledNames, out: Problem[]): void {
  if (look.colour && !look.line && !look.format && look.kind === undefined && !raw.misspelt)
    out.push(colourOnlyWarning(raw, names, false));
}

/** The steps of a bands rule as written, such as '50, 100': rising numbers, at most one fewer than the colours. */
function stepsOf(written: string): number[] | null {
  const steps = written.split(',').map((w) => (w.trim() === '' ? NaN : Number(w)));
  const rising = steps.every((n, i) => Number.isFinite(n) && (i === 0 || n > (steps[i - 1] ?? n)));
  return rising && steps.length >= 1 && steps.length < MOST_STEPS ? steps : null;
}

/**
 * A bands rule, checked (§56, rule_look_bands). It names a number property and the steps it is shaded in, and what it
 * means. Its colours are the palette's, in order, and each step gets a numbered tag, so it is never colour alone. It
 * may name a kind, a view or a path, and a line; nothing else.
 */
function bandsOf(raw: RawThing, names: StyledNames, out: Problem[]): Look | null {
  const r = reader(raw, names, out),
    has = (k: string) => raw.props[k] !== undefined;
  const odd = ['when', 'lens', 'colour', 'badge', 'type', 'thing', 'from', 'to'].filter(has);
  if (odd.length || (has('view') && has('path'))) {
    r.report(
      say('styling.bands.alone', { keys: orList(odd.length ? odd : ['view', 'path']) }),
      say('styling.remove-one'),
    );
    return null;
  }
  const before = out.length;
  const bands = r.text('bands'),
    written = r.text('steps'),
    means = r.text('means');
  const view = r.text('view'),
    path = r.name('path', names.paths, say('styling.what.path'), say('styling.what.path-id'));
  const kind = r.name('kind', names.kinds, say('styling.what.kind'));
  const line = r.word('line', LINES, mustBe('line', LINES));
  if (out.length > before) return null;
  const steps = written === undefined ? null : stepsOf(written);
  if (!bands || !/^[A-Za-z_]\w*$/.test(bands) || !steps || !means) {
    r.missing(say('styling.bands.needs', { most: MOST_STEPS - 1 }), say('styling.bands.needs.fix'));
    return null;
  }
  return {
    at: raw.at,
    bands,
    steps,
    means,
    ...(view !== undefined ? { view } : {}),
    ...(path !== undefined ? { path } : {}),
    ...(kind !== undefined ? { kind } : {}),
    ...(line ? { line } : {}),
  };
}
