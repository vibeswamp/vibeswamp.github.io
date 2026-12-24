// How the pot looks in the clicker: drawn by code at the edge of the tussock, and a small panel under the action
// row with big buttons. The rules live in nursery.mjs; swamp.js plants, collects and saves.
const leaf = (x, y, r, turn, fill) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.6}" transform="rotate(${turn} ${x} ${y})" fill="${fill}"/>`;

const PLANT = {
  empty: "",
  sprout: `<path d="M24 28v-8" stroke="#8fae48" stroke-width="2" fill="none"/>${leaf(20, 20, 4.5, 25, "#a9c65c")}${leaf(28, 19, 4.5, -25, "#8fb04a")}`,
  leaves: `<path d="M24 28V17M24 26l-7-4M24 25l7-4" stroke="#6f8f38" stroke-width="2" fill="none"/>${leaf(16, 22, 6, 25, "#7f9f40")}${leaf(32, 21, 6, -25, "#8fb04a")}${leaf(20, 17, 5.5, 40, "#9bbb50")}${leaf(28, 16, 5.5, -40, "#a9c65c")}${leaf(24, 13, 5, 90, "#b7d269")}`,
  ripe: `<g fill="#5f7d31"><circle cx="16" cy="24" r="6"/><circle cx="32" cy="24" r="6"/><circle cx="24" cy="21" r="8"/></g>${leaf(12, 21, 7, 25, "#7f9f40")}${leaf(36, 21, 7, -25, "#86a845")}${leaf(17, 15, 7, 45, "#9bbb50")}${leaf(31, 14, 7, -45, "#a9c65c")}${leaf(24, 11, 6.5, 90, "#b7d269")}${leaf(24, 21, 6, 0, "#9bbb50")}<g fill="#efe7a6"><circle cx="19" cy="18" r="1.6"/><circle cx="29" cy="20" r="1.6"/><circle cx="24" cy="13" r="1.6"/></g>`,
};

export const potSvg = (look) => `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><ellipse cx="24" cy="45" rx="15" ry="2.6" fill="#0007"/>
<path d="M10.5 30h27L33.5 45h-19z" fill="#94573a"/><path d="M28 30h9.5L33.5 45h-7z" fill="#784530"/><ellipse cx="24" cy="28" rx="14" ry="3.4" fill="#3a2a1b"/>${PLANT[look] || ""}
<path d="M9 27.5c3 4.6 27 4.6 30 0v3.6c-3 4.6-27 4.6-30 0z" fill="#b06d46"/><path d="M9 27.5c3 4.6 27 4.6 30 0" stroke="#d08f62" stroke-width="1" fill="none"/></svg>`;

// `words` is content/swamp.json v2.ui.pots. The returned function draws the current pot and does nothing twice.
export function createPotView({ spot, action, panel, words, growSeconds, fill }) {
  const pic = panel.querySelector(".sw-pots-pic"), line = panel.querySelector(".sw-pots-line"), feed = panel.querySelector(".sw-pots-feed");
  const plant = panel.querySelector(".sw-pot-plant"), collect = panel.querySelector(".sw-pot-collect");
  const small = action.querySelector("small");
  const set = (element, text) => { if (element.textContent !== text) element.textContent = text; };
  let look = "";
  return (view) => {
    if (view.look !== look) {
      look = view.look;
      spot.innerHTML = potSvg(look);
      pic.innerHTML = potSvg(look);
    }
    // a clock set back leaves more than the growing time: then the line says it grows and names no number
    const seconds = Math.ceil(view.left / 1000), counted = view.pot && !view.ripe && seconds <= growSeconds;
    const short = !view.pot ? words.empty : view.ripe ? words.ripe : counted ? fill(words.growingShort, { n: seconds }) : words.waitShort;
    const full = !view.pot ? fill(words.emptyLine, { n: growSeconds }) : view.ripe ? words.ripeLine : counted ? fill(words.growingLine, { n: seconds }) : words.waitLine;
    set(small, short);
    // read aloud when the pot changes, not on every second of growing
    line.setAttribute("aria-live", counted && line.dataset.counting === "true" ? "off" : "polite");
    line.dataset.counting = String(counted);
    set(line, full);
    set(feed, fill(words.feed, { n: view.feed }));
    const label = `${words.name}: ${counted ? words.waitLine : full}`;
    if (spot.getAttribute("aria-label") !== label) { spot.setAttribute("aria-label", label); spot.title = label; action.title = full; }
    plant.disabled = Boolean(view.pot);
    collect.disabled = !view.ripe;
  };
}
