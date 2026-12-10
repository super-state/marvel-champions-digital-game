/** The wave builders can deal from every box. Load them only for a scenario or module outside Core. */
import { wave1Scenario, wave2Scenario, type Wave2ScenarioOptions } from "@mc/cards";
import { TRORS_SCENARIOS } from "@mc/content";

export function packGame(villain: string, options: Wave2ScenarioOptions) {
  return TRORS_SCENARIOS.some((scenario) => scenario.id === villain)
    ? wave2Scenario(villain, options)
    : wave1Scenario(villain, options);
}
