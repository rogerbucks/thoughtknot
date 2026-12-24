// The browser scenarios whose first letter is in this file's name. test_research_app_scenarios proves
// research_app_scenarios, with the other parts. How they run is in tests/run-scenarios.mjs.
// The nativestore scenario is in this part: test_research_app_native_bridge proves research_app_native_bridge.
import { runScenarios } from '../tests/run-scenarios.mjs';

runScenarios(import.meta.url);
