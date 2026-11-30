/**
 * Types the copied 2D-game helpers in this folder borrowed from parts of the 2D game the 3D table does not use (its
 * session host, campaign storage, settings, deck search, shelves and campaign screens). Restated here with only the
 * fields the helpers read, so nothing in the table reaches back into the 2D game. Keep in step with the originals while
 * the 2D game still exists (`packages/old-2d-game`, once it has moved).
 */
import type { PlayModes } from "@mc/content";
import type { CampaignGameInput } from "@mc/engine";
import type { PackRuntime } from "./packs/pack-runtime.js";
import type { PromoEarn } from "./art/promo-art.js";

/** The part of the 2D game's `SessionConfig` (`engine/host.ts`) the copied helpers read. */
export interface SessionConfig {
  readonly modes?: PlayModes;
  readonly modularSetIds?: readonly string[];
  readonly mainSchemeStageIds?: readonly string[];
  readonly blind?: boolean;
  readonly campaign?: CampaignGameInput;
}

/** Which pack a campaign run came from (`engine/campaign-storage.ts`). */
export interface PackCampaignRef {
  readonly id: string;
  readonly version: string;
  readonly name: string;
  readonly packs: readonly PackRuntime[];
}

/** A box's own authored "Handled for you" row (`view/campaign-briefing-model.ts`). */
export interface BriefingNoteCopy {
  readonly status: "done" | "later";
  readonly title: string;
  readonly detail: string;
  readonly repeatDetail?: string;
  readonly citation?: string;
}

/** A box's own authored voice for one campaign pool field (`view/campaign-pool-model.ts`). */
export interface PoolFieldCopy {
  readonly destination: string;
  readonly source: string;
  readonly stillInPlayFor?: string;
}
export type PoolCopy = Readonly<Record<string, PoolFieldCopy>>;

/** One pack on a release shelf (`view/roster-shelves.ts`). */
export interface ShelfPack {
  readonly code: string;
  readonly cycleId: string;
  readonly cycleName: string;
  readonly cycleOrder: number;
  readonly releaseDate?: string;
}

/** What opens an extra (`progression/extras.ts`). */
export type ExtrasUnlock =
  | { readonly kind: "always" }
  | { readonly kind: "heroPlayed"; readonly identityCardId: string }
  | { readonly kind: "scenarioPlayed"; readonly scenarioId: string }
  | { readonly kind: "scenarioWon"; readonly scenarioId: string }
  | { readonly kind: "scenarioLost"; readonly scenarioId: string }
  | { readonly kind: "packWon"; readonly packCode: string }
  | { readonly kind: "packLost"; readonly packCode: string }
  | { readonly kind: "anyWin" }
  | { readonly kind: "anyLoss" }
  | { readonly kind: "issueReached"; readonly campaignId: string; readonly nodeId: string; readonly issue: number }
  | { readonly kind: "campaignStarted"; readonly campaignId: string }
  | { readonly kind: "campaignWon"; readonly campaignId: string }
  | { readonly kind: "achievement"; readonly achievementId: string }
  | { readonly kind: "any"; readonly of: readonly ExtrasUnlock[] }
  | PromoEarn;

/** How the play area is ordered (the 2D game's `settings.ts`). */
export type PlayAreaOrder = "played" | "type" | "cost" | "name";

/** One searchable card (`view/deck-search.ts`). */
export interface SearchDocument {
  readonly id: string;
  readonly primary: readonly string[];
  readonly secondary?: readonly string[];
  readonly notes?: readonly string[];
}
