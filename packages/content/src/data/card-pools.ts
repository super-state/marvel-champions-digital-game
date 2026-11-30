/**
 * The card pools of waves 2 to 11, and `PLAYABLE_CARDS`, in a file of their own so a page that plays only Core and
 * wave 1 (the 3D table) loads none of these boxes' cards up front: the bundler keeps a module's imports with it, so these
 * lists in `index.ts` (which the table needs for its encounter sets and scenarios) put every box's cards in its first
 * download. `index.ts` re-exports them; nothing else changed.
 */
import type { AnyCard } from "../schema/index.js";
import { CORE_CARDS } from "./core/cards.js";
import { ANT_CARDS } from "./ant/cards.js";
import { WSP_CARDS } from "./wsp/cards.js";
import { QSV_CARDS } from "./qsv/cards.js";
import { SCW_CARDS } from "./scw/cards.js";
import { TRORS_CARDS } from "./trors/cards.js";
import { TOAFK_CARDS } from "./toafk/cards.js";
import { GMW_CARDS } from "./gmw/cards.js";
import { STLD_CARDS } from "./stld/cards.js";
import { GAM_CARDS } from "./gam/cards.js";
import { DRAX_CARDS } from "./drax/cards.js";
import { VNM_CARDS } from "./vnm/cards.js";
import { RON_CARDS } from "./ron/cards.js";
import { MTS_CARDS } from "./mts/cards.js";
import { NEBU_CARDS } from "./nebu/cards.js";
import { WARM_CARDS } from "./warm/cards.js";
import { VISION_CARDS } from "./vision/cards.js";
import { HOOD_CARDS } from "./hood/cards.js";
import { VALK_CARDS } from "./valk/cards.js";
import { SM_CARDS } from "./sm/cards.js";
import { NOVA_CARDS } from "./nova/cards.js";
import { IRONHEART_CARDS } from "./ironheart/cards.js";
import { SPIDERHAM_CARDS } from "./spiderham/cards.js";
import { SPDR_CARDS } from "./spdr/cards.js";
import { MUT_GEN_CARDS } from "./mut_gen/cards.js";
import { CYCLOPS_CARDS } from "./cyclops/cards.js";
import { PHOENIX_CARDS } from "./phoenix/cards.js";
import { WOLV_CARDS } from "./wolv/cards.js";
import { STORM_CARDS } from "./storm/cards.js";
import { MOJO_CARDS } from "./mojo/cards.js";
import { GAMBIT_CARDS } from "./gambit/cards.js";
import { ROGUE_CARDS } from "./rogue/cards.js";
import { NEXT_EVOL_CARDS } from "./next_evol/cards.js";
import { PSYLOCKE_CARDS } from "./psylocke/cards.js";
import { ANGEL_CARDS } from "./angel/cards.js";
import { X23_CARDS } from "./x23/cards.js";
import { DEADPOOL_CARDS } from "./deadpool/cards.js";
import { AOA_CARDS } from "./aoa/cards.js";
import { ICEMAN_CARDS } from "./iceman/cards.js";
import { JUBILEE_CARDS } from "./jubilee/cards.js";
import { NCRAWLER_CARDS } from "./ncrawler/cards.js";
import { MAGNETO_CARDS } from "./magneto/cards.js";
import { AOS_CARDS } from "./aos/cards.js";
import { BP_CARDS } from "./bp/cards.js";
import { SILK_CARDS } from "./silk/cards.js";
import { FALCON_CARDS } from "./falcon/cards.js";
import { WINTER_CARDS } from "./winter/cards.js";
import { TT_CARDS } from "./tt/cards.js";
import { CW_CARDS } from "./cw/cards.js";
import { SYNTHEZOID_CARDS } from "./synthezoid/cards.js";
import { HERCULES_CARDS } from "./hercules/cards.js";
import { WONDER_MAN_CARDS } from "./wonder_man/cards.js";
import { FNE_CARDS } from "./fne/cards.js";
import { JJ_CARDS } from "./jj/cards.js";
import { LUKE_CAGE_CARDS } from "./luke_cage/cards.js";
import { ELEKTRA_CARDS } from "./elektra/cards.js";
import { IRON_FIST_CARDS } from "./iron_fist/cards.js";
import { SHADOWLAND_CARDS } from "./shadowland/cards.js";
import { WAVE1_CARDS } from "./wave1-cards.js";

/** Every card in the wave 2 (cycle 1) pool: Core plus the six cycle 1 packs, in release order. */

export const WAVE2_CARDS: readonly AnyCard[] = [
  ...CORE_CARDS,
  ...TRORS_CARDS,
  ...TOAFK_CARDS,
  ...ANT_CARDS,
  ...WSP_CARDS,
  ...QSV_CARDS,
  ...SCW_CARDS,
];
/**
 * Every card in the wave 3 (cycle 2) pool: Core plus the six cycle 2 packs, in release order. Like `WAVE1_CARDS`/
 * `WAVE2_CARDS`, this is a sibling pool that starts from Core independently — see `PLAYABLE_CARDS`'s own comment.
 */

export const WAVE3_CARDS: readonly AnyCard[] = [
  ...CORE_CARDS,
  ...GMW_CARDS,
  ...STLD_CARDS,
  ...GAM_CARDS,
  ...DRAX_CARDS,
  ...VNM_CARDS,
  ...RON_CARDS,
];
/**
 * Every card in the wave 4 (cycle 3) pool: Core plus the six cycle 3 packs, in release order. Like `WAVE1_CARDS`/
 * `WAVE2_CARDS`/`WAVE3_CARDS`, this is a sibling pool that starts from Core independently — see `PLAYABLE_CARDS`'s
 * own comment.
 */

export const WAVE4_CARDS: readonly AnyCard[] = [
  ...CORE_CARDS,
  ...MTS_CARDS,
  ...NEBU_CARDS,
  ...WARM_CARDS,
  ...VISION_CARDS,
  ...HOOD_CARDS,
  ...VALK_CARDS,
];
/**
 * Every card in the wave 5 (cycle 4, shipped-so-far) pool: Core plus `sm`, `nova`, `ironheart`, `spiderham` and
 * `spdr`, in release order. Like `WAVE1_CARDS`/`WAVE2_CARDS`/`WAVE3_CARDS`/`WAVE4_CARDS`, this is a sibling pool
 * that starts from Core independently — see `PLAYABLE_CARDS`'s own comment. `silk` is not included (see this
 * section's own header comment).
 */

export const WAVE5_CARDS: readonly AnyCard[] = [
  ...CORE_CARDS,
  ...SM_CARDS,
  ...NOVA_CARDS,
  ...IRONHEART_CARDS,
  ...SPIDERHAM_CARDS,
  ...SPDR_CARDS,
];
/** Every card in the wave 6 (cycle 6) pool: Core plus the eight packs, in release order. A sibling pool that starts from Core, like `WAVE5_CARDS`. */

export const WAVE6_CARDS: readonly AnyCard[] = [
  ...CORE_CARDS,
  ...MUT_GEN_CARDS,
  ...CYCLOPS_CARDS,
  ...PHOENIX_CARDS,
  ...WOLV_CARDS,
  ...STORM_CARDS,
  ...MOJO_CARDS,
  ...GAMBIT_CARDS,
  ...ROGUE_CARDS,
];
/** Every card in the wave 7 (cycle 7) pool: Core plus the five packs, in release order. A sibling pool that starts from Core, like `WAVE6_CARDS`. */

export const WAVE7_CARDS: readonly AnyCard[] = [
  ...CORE_CARDS,
  ...NEXT_EVOL_CARDS,
  ...PSYLOCKE_CARDS,
  ...ANGEL_CARDS,
  ...X23_CARDS,
  ...DEADPOOL_CARDS,
];
/** Every card in the wave 8 (cycle 8) pool: Core plus the five packs, in release order. A sibling pool that starts from Core, like `WAVE7_CARDS`. */

export const WAVE8_CARDS: readonly AnyCard[] = [
  ...CORE_CARDS,
  ...AOA_CARDS,
  ...ICEMAN_CARDS,
  ...JUBILEE_CARDS,
  ...NCRAWLER_CARDS,
  ...MAGNETO_CARDS,
];
/** Every card in the wave 9 (cycle 9) pool: Core plus the six packs, in release order. A sibling pool that starts from Core, like `WAVE8_CARDS`. */

export const WAVE9_CARDS: readonly AnyCard[] = [
  ...CORE_CARDS,
  ...AOS_CARDS,
  ...BP_CARDS,
  ...SILK_CARDS,
  ...FALCON_CARDS,
  ...WINTER_CARDS,
  ...TT_CARDS,
];
/** Every card in the wave 10 (cycle 10) pool: Core plus the packs shipped so far, in release order (`cw`, `synthezoid`, `wonder_man`, `hercules`). A sibling pool that starts from Core, like `WAVE9_CARDS`. */

export const WAVE10_CARDS: readonly AnyCard[] = [
  ...CORE_CARDS,
  ...CW_CARDS,
  ...SYNTHEZOID_CARDS,
  ...WONDER_MAN_CARDS,
  ...HERCULES_CARDS,
];
/**
 * Every card in the wave 11 (cycle 11) pool: Core plus the packs shipped so far (`fne`, `jj`, `luke_cage`,
 * `shadowland`, `elektra`, `iron_fist`). A sibling pool that starts from Core, like `WAVE10_CARDS`.
 */

export const WAVE11_CARDS: readonly AnyCard[] = [
  ...CORE_CARDS,
  ...FNE_CARDS,
  ...JJ_CARDS,
  ...LUKE_CAGE_CARDS,
  ...SHADOWLAND_CARDS,
  ...ELEKTRA_CARDS,
  ...IRON_FIST_CARDS,
];
/**
 * Every playable card: Core, the eight wave 1 packs, the six cycle 1 packs, the six cycle 2 packs, the six cycle
 * 3 packs, then the five cycle 4 packs shipped so far (`sm`, `nova`, `ironheart`, `spiderham`, `spdr` — `silk`, also
 * cycle 4, ships in a later wave), each exactly once. `WAVE1_CARDS` through `WAVE5_CARDS` are sibling pools that
 * each start from Core independently, so concatenating them would list Core (and each wave's own
 * `CORE_CARDS.length` prefix) more than once; this is the one pool a client that runs every scripted wave at
 * once sends to the engine. `sm`'s sixteen campaign-specific cards travel inside `WAVE5_CARDS` like every other
 * `sm` card — they stay out of standard play through `specificTo: { kind: "campaign" }` at deck-validation time
 * (`@mc/engine`'s `validateDeck`, proven with real MTS content in
 * `packages/cards/src/campaigns/mts-campaign-cards-availability.test.ts`), not through pool membership.
 */

export const PLAYABLE_CARDS: readonly AnyCard[] = [
  ...WAVE1_CARDS,
  ...WAVE2_CARDS.slice(CORE_CARDS.length),
  ...WAVE3_CARDS.slice(CORE_CARDS.length),
  ...WAVE4_CARDS.slice(CORE_CARDS.length),
  ...WAVE5_CARDS.slice(CORE_CARDS.length),
  ...WAVE6_CARDS.slice(CORE_CARDS.length),
  ...WAVE7_CARDS.slice(CORE_CARDS.length),
  ...WAVE8_CARDS.slice(CORE_CARDS.length),
  ...WAVE9_CARDS.slice(CORE_CARDS.length),
  ...WAVE10_CARDS.slice(CORE_CARDS.length),
  ...WAVE11_CARDS.slice(CORE_CARDS.length),
];
