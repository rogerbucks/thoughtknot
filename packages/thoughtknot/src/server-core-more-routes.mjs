// The parts of the core routes that have a file of their own, in the order they are tried.
import { handleCoreFieldRoutes } from './server-core-field-routes.mjs';
import { handleCoreGroupRoutes } from './server-core-group-routes.mjs';
import { handleCoreMarkRoutes } from './server-core-mark-routes.mjs';
import { handleCoreRevisionRoutes } from './server-core-revision-routes.mjs';
import { handleCoreSlice5Routes } from './server-core-slice5-routes.mjs';
import { handleCoreStepRoutes } from './server-core-step-routes.mjs';
import { handleCoreTypingRoutes } from './server-core-typing-routes.mjs';

export const MORE_ROUTES = Object.freeze([
  handleCoreRevisionRoutes,
  handleCoreStepRoutes,
  handleCoreGroupRoutes,
  handleCoreMarkRoutes,
  handleCoreFieldRoutes,
  handleCoreSlice5Routes,
  handleCoreTypingRoutes,
]);
