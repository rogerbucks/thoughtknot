// The parts of the core routes that have a file of their own, in the order they are tried.
import { handleCoreCommentRoutes } from './server-core-comment-routes.mjs';
import { handleCoreDataRoutes } from './server-core-data-routes.mjs';
import { handleCoreExportRoutes } from './server-core-export-routes.mjs';
import { handleCoreFieldRoutes } from './server-core-field-routes.mjs';
import { handleCoreFileRoutes } from './server-core-file-routes.mjs';
import { handleCoreFinanceRoutes } from './server-core-finance-routes.mjs';
import { handleCoreGroupRoutes } from './server-core-group-routes.mjs';
import { handleCoreLatestRoutes } from './server-core-latest-routes.mjs';
import { handleCoreLoadRoutes } from './server-core-load-routes.mjs';
import { handleCoreMarkRoutes } from './server-core-mark-routes.mjs';
import { handleCoreReasonRoutes } from './server-core-reason-routes.mjs';
import { handleCoreReminderRoutes } from './server-core-reminder-routes.mjs';
import { handleCorePlaceRoutes } from './server-core-place-routes.mjs';
import { handleCoreResearchRoutes } from './server-core-research-routes.mjs';
import { handleCoreReviewRoutes } from './server-core-review-routes.mjs';
import { handleCoreRevisionRoutes } from './server-core-revision-routes.mjs';
import { handleCoreSlice5Routes } from './server-core-slice5-routes.mjs';
import { handleCoreStepRoutes } from './server-core-step-routes.mjs';
import { handleCoreToDoRoutes } from './server-core-to-do-routes.mjs';
import { handleCoreLastViewRoutes } from './last-views.mjs';
import { handleCoreTypingRoutes } from './server-core-typing-routes.mjs';

export const MORE_ROUTES = Object.freeze([
  handleCoreRevisionRoutes,
  handleCoreStepRoutes,
  handleCoreReviewRoutes,
  handleCoreReasonRoutes,
  handleCoreResearchRoutes,
  handleCoreGroupRoutes,
  handleCoreMarkRoutes,
  handleCorePlaceRoutes,
  handleCoreCommentRoutes,
  handleCoreToDoRoutes,
  handleCoreFieldRoutes,
  handleCoreDataRoutes,
  handleCoreFinanceRoutes,
  handleCoreFileRoutes,
  handleCoreLatestRoutes,
  handleCoreLoadRoutes,
  handleCoreExportRoutes,
  handleCoreSlice5Routes,
  handleCoreTypingRoutes,
  handleCoreLastViewRoutes,
  handleCoreReminderRoutes,
]);

export { watchChange } from './tell-windows.mjs';

/** What is sent as a POST and only reads, because what is asked for is too long for an address. */
export const READS = new Set(['/nodes/query', '/data/read', '/data/row', '/data/notes', '/data/links']);
