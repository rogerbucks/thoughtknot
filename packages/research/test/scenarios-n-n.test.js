// The browser scenarios whose first letter is in this file's name. test_research_app_scenarios proves
// research_app_scenarios, with the other parts. How they run is in tests/run-scenarios.mjs.
// The nativestore scenario is in this part: test_research_app_native_bridge proves research_app_native_bridge.
// So is nativeprivate: test_research_app_local_private proves research_app_local_private.
// And nativetrial: test_research_app_local_trial proves research_app_local_trial.
import { runScenarios } from '../tests/run-scenarios.mjs';

runScenarios(import.meta.url);
