/**
 * Wave 1's card pool, in a file of its own: the 3D table needs it at load (`WAVE1_DEPS`), and a list beside the other
 * waves' would bring every box's cards into the table's page with it. `index.ts` re-exports it.
 */
import type { AnyCard } from "../schema/index.js";
import { CORE_CARDS } from "./core/cards.js";
import { GOB_CARDS } from "./gob/cards.js";
import { TWC_CARDS } from "./twc/cards.js";
import { CAP_CARDS } from "./cap/cards.js";
import { MSM_CARDS } from "./msm/cards.js";
import { THOR_CARDS } from "./thor/cards.js";
import { BKW_CARDS } from "./bkw/cards.js";
import { DRS_CARDS } from "./drs/cards.js";
import { HLK_CARDS } from "./hlk/cards.js";

/** Every card in the wave 1 pool: Core plus the eight wave 1 packs, in pack order. */
export const WAVE1_CARDS: readonly AnyCard[] = [
  ...CORE_CARDS,
  ...GOB_CARDS,
  ...TWC_CARDS,
  ...CAP_CARDS,
  ...MSM_CARDS,
  ...THOR_CARDS,
  ...BKW_CARDS,
  ...DRS_CARDS,
  ...HLK_CARDS,
];
