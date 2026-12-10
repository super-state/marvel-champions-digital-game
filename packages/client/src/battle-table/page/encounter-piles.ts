import { element, encounterLabel, make, type Snapshot } from "./dom.js";

const dialog = element<HTMLDialogElement>("encounter-piles");
const open = element<HTMLButtonElement>("encounter-piles-open");
const list = element("encounter-piles-list");
const heading = element("encounter-piles-title");

// Let the modal's native keyboard controls work without advancing the game underneath.
dialog.addEventListener("keydown", (event) => event.stopPropagation());
open.addEventListener("keydown", (event) => {
  if (event.key === "Enter") event.stopPropagation();
});

let drawnSnapshot: Snapshot | undefined;

function draw(state: Snapshot) {
  if (drawnSnapshot === state) return;
  drawnSnapshot = state;
  const expanded = new Set(Array.from(list.querySelectorAll("button[aria-expanded=true]"), (item) => item.id));
  list.replaceChildren();
  const villains = (state.encounterPiles ?? []).map((pile) => ({
    id: `encounter-pile-${pile.villainId}`,
    title: pile.name + (pile.defeated ? " · Defeated" : pile.villainId === state.villain.id ? " · Active" : ""),
    count: pile.count,
    discard: pile.discard,
    discardRule: "own" as const,
  }));
  const scenarios = (state.scenarioPiles ?? []).map((pile) => ({
    id: `scenario-pile-${encodeURIComponent(pile.name)}`,
    title: pile.name,
    count: pile.count,
    discard: pile.discard,
    discardRule: pile.discardPile,
  }));
  for (const pile of [...villains, ...scenarios]) {
    const row = make("section", "");
    const summary = make("button", "pile-summary");
    summary.type = "button";
    summary.id = pile.id;
    const contents = make("div", "");
    contents.id = `${summary.id}-cards`;
    contents.hidden = !expanded.has(summary.id);
    summary.setAttribute("aria-controls", contents.id);
    summary.setAttribute("aria-expanded", String(!contents.hidden));
    summary.onclick = () => {
      contents.hidden = !contents.hidden;
      summary.setAttribute("aria-expanded", String(!contents.hidden));
    };
    const count = `${pile.count} in deck`;
    summary.append(
      make("strong", "", pile.title),
      make("span", "", pile.discardRule === "own" ? `${count} · ${pile.discard.length} discarded` : count),
    );
    row.append(summary, contents);
    if (pile.discard.length) {
      const cards = make("div", "pile-cards");
      for (const card of pile.discard) {
        const figure = make("figure", "");
        if (card.art) {
          const image = make("img", "");
          image.alt = "";
          image.loading = "lazy";
          image.src = card.art;
          figure.append(image);
        }
        figure.append(make("figcaption", "", card.name));
        cards.append(figure);
      }
      contents.append(cards);
    } else {
      const description = {
        own: "Discard pile is empty.",
        encounter: "Discarded cards go to the encounter discard pile.",
        none: "This deck has no discard pile.",
      }[pile.discardRule];
      contents.append(make("p", "", description));
    }
    list.append(row);
  }
}

export function syncEncounterPiles(state: Snapshot, busy: boolean) {
  encounterLabel.title = state.encounterPiles ? `${state.villain.name}’s encounter deck` : "Encounter deck";
  const scenario = state.scenarioPiles?.length === 1 ? state.scenarioPiles[0] : undefined;
  const available = !!(state.encounterPiles || state.scenarioPiles);
  heading.textContent = state.scenarioPiles ? "Scenario decks" : "Encounter decks";
  open.textContent = scenario ? `${scenario.name} · ${scenario.count}` : "Decks";
  open.setAttribute(
    "aria-label",
    scenario ? `Inspect ${scenario.name}, ${scenario.count} in deck` : `Inspect ${heading.textContent.toLowerCase()}`,
  );
  open.hidden = !available;
  open.disabled = busy;
  if (dialog.open) {
    if (available) draw(state);
    else dialog.close();
  }
  open.onclick = () => {
    draw(state);
    dialog.showModal();
  };
}
