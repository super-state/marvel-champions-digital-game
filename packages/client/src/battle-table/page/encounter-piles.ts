import { element, encounterLabel, make, type Snapshot } from "./dom.js";

const dialog = element<HTMLDialogElement>("encounter-piles");
const open = element<HTMLButtonElement>("encounter-piles-open");
const list = element("encounter-piles-list");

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
  for (const pile of state.encounterPiles ?? []) {
    const row = make("section", "");
    const summary = make("button", "pile-summary");
    summary.type = "button";
    summary.id = `encounter-pile-${pile.villainId}`;
    const contents = make("div", "");
    contents.id = `${summary.id}-cards`;
    contents.hidden = !expanded.has(summary.id);
    summary.setAttribute("aria-controls", contents.id);
    summary.setAttribute("aria-expanded", String(!contents.hidden));
    summary.onclick = () => {
      contents.hidden = !contents.hidden;
      summary.setAttribute("aria-expanded", String(!contents.hidden));
    };
    const status = pile.defeated ? " · Defeated" : pile.villainId === state.villain.id ? " · Active" : "";
    summary.append(
      make("strong", "", pile.name + status),
      make("span", "", `${pile.count} in deck · ${pile.discard.length} discarded`),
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
    } else contents.append(make("p", "", "Discard pile is empty."));
    list.append(row);
  }
}

export function syncEncounterPiles(state: Snapshot, busy: boolean) {
  encounterLabel.title = state.encounterPiles ? `${state.villain.name}’s encounter deck` : "Encounter deck";
  open.hidden = !state.encounterPiles;
  open.disabled = busy;
  if (dialog.open) {
    if (state.encounterPiles) draw(state);
    else dialog.close();
  }
  open.onclick = () => {
    draw(state);
    dialog.showModal();
  };
}
