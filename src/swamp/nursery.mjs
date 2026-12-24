// The pot at the edge of the tussock (docs/design/pet-farm.md, stages 1 and 2): mossleaf grows GROW_MS and gives one
// feed portion. Optional block `nursery` of vibeswamp-swamp:v2: { pots: [null | { type, readyAt, id }], feed, sown };
// a save without it has one empty pot. Pure rules shared by the clicker and the 3D swamp: the caller writes under the
// clicker's lock, first the save and only then the page.
import { baseRate } from "./engine.mjs";

export const GROW_MS = 90 * 1000;
// a sprout further off than this comes from a phone clock moved back by days: it grows its 90 s again
const FAR_MS = 24 * 3600 * 1000;

const count = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);

export function readNursery(state, time = Date.now()) {
  const block = state?.nursery, raw = block?.pots?.[0];
  let pot = null;
  if (raw?.type === "mossleaf" && Number.isFinite(raw.readyAt) && count(raw.id)) {
    pot = { type: raw.type, id: raw.id, readyAt: raw.readyAt > time + FAR_MS ? time + GROW_MS : raw.readyAt };
  }
  const left = pot ? Math.max(0, pot.readyAt - time) : 0;
  const ripe = Boolean(pot) && left === 0;
  // how the pot looks
  const look = !pot ? "empty" : ripe ? "ripe" : left > GROW_MS / 2 ? "sprout" : "leaves";
  return { pot, left, ripe, look, feed: count(block?.feed), sown: count(block?.sown) };
}

// The clock fix has to be kept, or "90 s from now" would be counted again on every look. Same state when all is well.
export function tendNursery(state, time = Date.now()) {
  if (!(state?.nursery?.pots?.[0]?.readyAt > time + FAR_MS)) return state;
  const { pot } = readNursery(state, time);
  return { ...state, nursery: { ...state.nursery, pots: [pot] } };
}

export function plantPot(state, time = Date.now()) {
  const view = readNursery(state, time);
  if (view.pot) return state;
  const id = view.sown + 1;
  return { ...state, nursery: { ...state.nursery, pots: [{ type: "mossleaf", readyAt: time + GROW_MS, id }], feed: view.feed, sown: id } };
}

// the same small reward as the duckweed garden button
export const potReward = (state, data) => Math.max(15, baseRate(state, data) * data.activities.garden.rewardSeconds);

// `id` names the sprout the player saw ripe: a repeat after a failed write, or a second press, finds it gone.
export function harvestPot(state, data, id, time = Date.now()) {
  const view = readNursery(state, time);
  if (!view.ripe || view.pot.id !== id) return { state, flies: 0 };
  const flies = potReward(state, data);
  return {
    state: { ...state, flies: state.flies + flies, total: state.total + flies,
      nursery: { ...state.nursery, pots: [null], feed: view.feed + 1 } },
    flies,
  };
}
