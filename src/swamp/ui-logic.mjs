// Small rules of the clicker page that need no page: word forms, the step gate, the order of the build list,
// the room swipe, the order of Klyop's messages and what the return cards say. Tested in tests/swamp-ui.test.mjs.

const pluralRules = new Map();

// The word that fits the number as it is shown ("1 муха", "2 мухи", "5 мух", "1,5 мухи").
// From a million up the number is usually written short ("1,2 млн"), and the word then goes with "млн";
// where the number is written in full (prices on the buttons) pass compact = false.
export function pluralWord(locale, value, forms, compact = value >= 1e6) {
  if (!forms) return "";
  if (compact) return forms.many ?? forms.other ?? "";
  let rules = pluralRules.get(locale);
  if (!rules) pluralRules.set(locale, (rules = new Intl.PluralRules(locale)));
  return forms[rules.select(value)] ?? forms.other ?? "";
}

// What is left before the next step of the hut opens, or null when it is open (or there is no next step).
export function gateOf(next, total) {
  if (!next || !(total < next.total)) return null;
  const done = Math.max(0, Math.floor(total));
  return { left: Math.ceil(next.total - total), done, need: next.total, percent: Math.floor(done / next.total * 100) };
}

// The trophy badge: a day with a trophy on record, or amber on the shelf that was not bought from Tolya.
export const earnedTrophy = (state, amber = 0) => (state?.expedition3d?.best?.trophies > 0)
  || state?.expedition3d?.receipt?.delivered === true || amber - (state?.market?.amber || 0) > 0;

// The build list: the running one, then the ones that can be bought, then the rest in sight; finished ones apart.
export function buildOrder(builds, { done = {}, run = null, flies = 0, total = 0 } = {}) {
  const running = [], can = [], later = [], hidden = [], finished = [];
  builds.forEach((build, i) => {
    if (done[build.id]) finished.push(build.id);
    else if (run?.id === build.id) running.push(build.id);
    else if (!(i === 0 || done[builds[i - 1].id] || total >= build.cost * 0.3)) hidden.push(build.id);
    else if (!run && flies >= build.cost) can.push(build.id);
    else later.push(build.id);
  });
  return { open: [...running, ...can, ...later, ...hidden], done: finished, hidden };
}

export const canStartBuild = (builds, state) => !state.run && builds.some((build) => !state.done?.[build.id] && state.flies >= build.cost);

// A sideways swipe over the scene: 1 is the next room, -1 the one before, 0 is not a swipe.
export const swipeStep = (dx, dy) => (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy) ? (dx < 0 ? 1 : -1) : 0);

export function roomAfterSwipe(rooms, isOpen, current, step) {
  const open = rooms.filter(isOpen);
  const at = open.indexOf(current);
  return (step && at >= 0 && open[at + step]) || null;
}

// Klyop says one thing at a time. News (rank, a finished build, what the swamp did without you) waits its turn,
// the answer to a tap shows at once, idle chatter only fills silence.
export function createSpeech({ show, hide, setTimer = setTimeout, clearTimer = clearTimeout, duration = 3400 }) {
  const CHATTER = 0, ANSWER = 1, NEWS = 2, LIMIT = 4;
  const queue = [];
  let current = null, timer = null;
  const run = (item) => {
    clearTimer(timer);
    current = item;
    show(item.text);
    timer = setTimer(next, duration);
  };
  const next = () => {
    const item = queue.shift();
    if (item) return run(item);
    current = null;
    hide();
  };
  return {
    announce(text) {
      if (!text || current?.text === text || queue.some((item) => item.text === text)) return;
      const item = { text, level: NEWS };
      if (!current || current.level === CHATTER) return run(item);
      queue.push(item);
      if (queue.length > LIMIT) queue.shift();
    },
    say(text) {
      if (!text) return;
      if (current?.level === NEWS && current.text !== text) queue.unshift(current);
      const waiting = queue.findIndex((item) => item.text === text);
      if (waiting >= 0) queue.splice(waiting, 1);
      run({ text, level: ANSWER });
    },
    chatter(text) {
      if (text && !current && !queue.length) run({ text, level: CHATTER });
    },
    clear() {
      clearTimer(timer);
      queue.length = 0;
      current = null;
      hide();
    },
  };
}

// "1 ч 5 мин": the time the swamp worked on its own; strings are { h: "{h} ч", m: "{m} мин" }.
export function durationText(seconds, strings) {
  const minutes = Math.floor(Math.max(0, seconds) / 60), h = Math.floor(minutes / 60), m = minutes % 60;
  return [h ? strings.h.replace("{h}", h) : "", m || !h ? strings.m.replace("{m}", m) : ""].filter(Boolean).join(" ");
}

export const awayWorthACard = (seconds, gain) => seconds >= 60 && gain > 0;

// A hidden tab is paid like a closed one: two hours for one stretch, however often it saves meanwhile.
// Returns the seconds still to pay between two moments, given what this stretch was already paid for.
export const hiddenSpan = (from, paid, to, cap = 2 * 3600) => Math.max(0, Math.min((to - from) / 1000, cap - paid));

const count = (value) => (Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);

// Changes when the last 3D day brought something new, so the same trip is not told twice.
export function tripSignature(state) {
  const receipt = state?.expedition3d?.receipt;
  return receipt ? `${receipt.id}:${Object.keys(receipt.events || {}).length}` : "";
}

// What the last 3D day brought home, or null when there is nothing to tell.
export function tripSummary(state) {
  const receipt = state?.expedition3d?.receipt;
  if (!receipt) return null;
  const amber = receipt.delivered === true ? 1 : 0;
  const wood = count(receipt.brought?.wood), resin = count(receipt.brought?.resin);
  const flies = count(receipt.result?.flies), kills = count(receipt.result?.kills), trophies = count(receipt.result?.trophies);
  if (!amber && !wood && !resin && !flies && !kills) return null;
  return { amber, wood, resin, flies, kills, trophies, ended: Boolean(receipt.result) };
}
