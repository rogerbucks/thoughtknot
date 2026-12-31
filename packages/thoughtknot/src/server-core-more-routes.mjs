// The parts of the core routes that have a file of their own, in the order they are tried.
import { handleCoreGroupRoutes } from './server-core-group-routes.mjs';
import { handleCoreMarkRoutes } from './server-core-mark-routes.mjs';
import { handleCoreRevisionRoutes } from './server-core-revision-routes.mjs';
import { handleCoreSlice5Routes } from './server-core-slice5-routes.mjs';
import { handleCoreStepRoutes } from './server-core-step-routes.mjs';

export const MORE_ROUTES = Object.freeze([
  handleCoreRevisionRoutes,
  handleCoreStepRoutes,
  handleCoreGroupRoutes,
  handleCoreMarkRoutes,
  handleCoreSlice5Routes,
]);
