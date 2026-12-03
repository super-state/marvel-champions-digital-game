/**
 * The campaign shelf, the table's front door: the room, Free Play, and beginning the game.
 */
import { sfx } from "../sound.js";
import type { VillainId } from "../model.js";
import type { PlaceId, RoomSetting } from "../room/index.js";
import { friendLocks, onTestSite, seeAsFriend, seeingAsFriend } from "../access.js";
import { addRecordButton, lockReason, playerReady, recordHome, shelfDrawn, shelfStale } from "../test-site/player.js";
import { offerPatchNotes } from "../patch-notes/patch-notes.js";
import { takeNewVersion } from "../test-site/update-check.js";
import { loadBoardPicture } from "../record/in-progress.js";
import { arena, dockTitle, gameMenu } from "./dom.js";
import { placeLabels } from "./place-labels.js";
import {
  chooseFreePlay,
  heroName,
  keptGame,
  pickUp,
  setVillainChoice,
  start,
  table,
  villainName,
  waitForPack,
} from "./deal.js";
import { paintSound, setSidebarSide } from "./menu.js";

// ── The campaign shelf: the table's front door ────────────────────────────────────────────────────────────────────
// The page opens on the campaign shelf (`room/`), laid over the table. Play there deals the game here, under
// it, then the shelf moves every piece onto the table and fades away. An address that sets a game up (the browser
// tests, scenes, the play hook, the sound studio) goes straight to the table, as does a reload during a game: the dev
// server reloads the page on every change, and that should land back at the table, not the shelf.
const AT_TABLE = "battle-at-table";
/** The campaign shelf is over the table. */
export let shelfUp = false;
function opensOnShelf(): boolean {
  const params = new URLSearchParams(location.search);
  if (params.has("open") || params.has("room")) return true;
  if (["seed", "scene", "villain", "difficulty", "modules", "remote", "studio"].some((key) => params.has(key)))
    return false;
  try {
    return !sessionStorage.getItem(AT_TABLE);
  } catch {
    return true;
  }
}
export function rememberAtTable(villain: VillainId | null) {
  try {
    if (villain) sessionStorage.setItem(AT_TABLE, villain);
    else sessionStorage.removeItem(AT_TABLE);
  } catch {
    // Private windows may refuse storage: a reload just opens the shelf.
  }
}
/** Everything of the table page stays laid out under the shelf (the shelf reads where its cards are), but untouchable. */
function tableInert(inert: boolean) {
  for (const child of document.body.children)
    if (child instanceof HTMLElement && child.id !== "shelf") child.inert = inert;
}
/** The room, once loaded. */
export let room: typeof import("../room/index.js") | null = null;
/** Free Play's tray has been filled (once: the room stays loaded for the next New game). */
let freePlayMounted = false;
/** The table's own menu settings, for the room's radio. */
function roomSettings(): RoomSetting[] {
  return [
    {
      label: "Card panel",
      options: [
        { value: "left", label: "Left" },
        { value: "right", label: "Right" },
      ],
      value: () => arena.getAttribute("data-rail") ?? "right",
      choose: (value) => setSidebarSide(value === "left" ? "left" : "right"),
    },
    {
      label: "Sound",
      options: [
        { value: "on", label: "On" },
        { value: "off", label: "Off" },
      ],
      value: () => (sfx.enabled ? "on" : "off"),
      choose: (value) => {
        sfx.enabled = value === "on";
        paintSound();
        sfx.play("confirm");
      },
    },
    // Adam's own table has everything open; this shows it locked by his record, as a friend sees theirs (`access.ts`).
    ...(onTestSite()
      ? []
      : [
          {
            label: "See it as a friend",
            options: [
              { value: "off", label: "Off" },
              { value: "on", label: "On" },
            ],
            value: () => (seeingAsFriend() ? "on" : "off"),
            choose: (value: string) => {
              seeAsFriend(value === "on");
              // The boxes and the tray are drawn with their locks: the page starts again, back at the radio.
              const params = new URLSearchParams(location.search);
              params.delete("friend");
              params.set("room", "settings");
              location.search = params.toString();
            },
          },
        ]),
  ];
}
/** Puts the room up over the table: at its doorway, or at `at` (New game goes straight to the boxes). */
/** The shelf has opened once on this page: later openings come after a match (`showShelf`). */
let shelfOpened = false;
export async function showShelf(at?: PlaceId) {
  shelfUp = true;
  // No game on the shelf yet: the tab says the game's name, not the last matchup.
  document.title = "Marvel Champions";
  rememberAtTable(null);
  tableInert(true);
  // Dark until the room is drawn, so the bare table never shows while the shelf loads.
  document.documentElement.toggleAttribute("data-shelf-loading", true);
  try {
    // A villain unlocked since the shelf was drawn: the page starts again, and the shelf is drawn with it open.
    if (shelfStale()) {
      location.reload();
      return;
    }
    // Back at the boxes after a match: a new version on the test site is taken now, between games, never during one
    // (test-site/update-check.ts). Not on the first opening, which has just loaded the newest.
    if (shelfOpened && (await takeNewVersion())) return;
    shelfOpened = true;
    room = await import("../room/index.js");
    // A kept pack game (the room's Continue) deals from cards the page loads only for it: have them before it's offered.
    await new Promise<void>((done) => waitForPack(keptGame(), done));
    // Adam looking at his own table as a friend: his villains lock by his own record (`access.ts`).
    const asFriend = friendLocks(seeingAsFriend() ? ((await recordHome()?.games()) ?? null) : null);
    if (!freePlayMounted) {
      freePlayMounted = true;
      room.mountFreePlay();
      // Trophies & Stats reads the record (this browser's, or the test site's) each time the camera gets there.
      room.mountTrophies({ games: async () => (await recordHome()?.games()) ?? null });
      room.mountBench({ games: async () => (await recordHome()?.games()) ?? null });
    }
    shelfDrawn();
    await room.openShelf(
      {
        lock: (villain) => (asFriend ? asFriend(villain) : lockReason(villain)),
        // The road (Campaign's shelf) is read from the player's games each time the camera comes to it.
        games: async () => (await recordHome()?.games()) ?? null,
        settings: roomSettings,
        player: () => playerReady.then((profile) => profile?.name ?? null),
        deal: (game) => {
          if (game.resume) {
            const kept = keptGame();
            return !!kept && pickUp(kept);
          }
          const villain = game.villain;
          setVillainChoice(villain);
          // Free Play's tray names the hero and the encounter; a campaign box deals Standard with its module.
          chooseFreePlay(game.hero ? game : null);
          rememberAtTable(villain);
          start();
        },
        kept: () => {
          const kept = keptGame();
          if (!kept) return null;
          const { hero, villain } = kept.replay.deal;
          return {
            villain,
            line: `${heroName(hero)} vs. ${villainName(villain)} · ${kept.round > 1 ? `round ${kept.round}` : "just dealt"}`,
          };
        },
        keptBoard: () => (keptGame() ? loadBoardPicture() : null),
        table: () => table ?? null,
        shown: () => {
          shelfUp = false;
          tableInert(false);
          // The mulligan's blur and question waited for the shelf to go; the table may be standing still by now.
          placeLabels();
          dockTitle.focus({ preventScroll: true });
        },
      },
      at,
    );
  } catch (error) {
    // No shelf (it failed to load): the table deals as it always has.
    console.error(error);
    shelfUp = false;
    tableInert(false);
    start();
  } finally {
    document.documentElement.toggleAttribute("data-shelf-loading", false);
  }
}
// On the test site the player is known first (their name asked on first open), so the shelf knows what's unlocked.
// Elsewhere (Adam's dev table, the browser tests) it starts at once, as it always has.
export function begin() {
  addRecordButton(document.querySelector("#menu .menu-actions"), () => gameMenu.close());
  // The patch notes the player hasn't read come up over the boxes once they are drawn (patch-notes/).
  // Only there, never over a game (Adam, 2026-11-26): a page dealt straight onto the table (a reload mid-game, Try again
  // on a new version) shows them the next time the boxes come up.
  if (opensOnShelf()) void showShelf().then(offerPatchNotes);
  else {
    // A reload at the table (the page refreshed, a fix pulled, a new version) picks the game up where it was. A game
    // this version doesn't play back the same is dropped, and the room opens instead of a half-right table.
    const kept = keptGame();
    waitForPack(kept, () => {
      if (!kept) start();
      else if (!pickUp(kept))
        void showShelf().then(() => {
          room?.sayInRoom("Your last game couldn't be picked up on this version of the table.");
          offerPatchNotes();
        });
    });
  }
}
