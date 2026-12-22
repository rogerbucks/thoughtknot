// The drawing tools a card offers, in order (spec §70): each with its icon and the kind of drawing it makes.
import type { SketchKind, SketchShape } from '../../sketch.ts';

/** A drawing tool, by its name. */
export type Tool = 'pen' | 'box' | 'ellipse' | 'line' | 'arrow' | 'note';
/** Each tool, its icon, and what it draws. */
export const TOOLS: [Tool, string, { kind: SketchKind; shape?: SketchShape }][] = [
  ['pen', 'pencil', { kind: 'Ink' }],
  ['box', 'square', { kind: 'Shape', shape: 'box' }],
  ['ellipse', 'circle', { kind: 'Shape', shape: 'ellipse' }],
  ['line', 'minus', { kind: 'Shape', shape: 'line' }],
  ['arrow', 'move-up-right', { kind: 'Shape', shape: 'arrow' }],
  ['note', 'sticky-note', { kind: 'Text' }],
];
