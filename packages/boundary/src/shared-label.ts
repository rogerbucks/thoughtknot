// The words the shared page says of each graph: which graph, and which layer it reads (editor spec §77, view_says_layer).
// The web layer takes them from here, so it needs only the boundary. The label function is the core's (view-label.ts).
import { viewLabel } from '@thoughtknot/core';

/** What the shared page says of the graph `graph`: its name and the layer it reads. */
export const sharedPageLabel = (graph: string): string => viewLabel('shared-page', graph);
