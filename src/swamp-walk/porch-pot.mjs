// The pot by Klyop's porch: the same one the clicker's «Горшочки» shows (src/swamp/nursery.mjs, block `nursery` of
// the shared save), drawn by code. A press writes the save first and only then changes the pot on screen
// (writer.change in ../swamp/expedition-3d-save.mjs), so a refused write leaves it ripe for another try.
import * as T from "./vendor/three.mjs";
import { CABIN } from "./cabin.mjs";
import { GROW_MS, harvestPot, plantPot, readNursery, tendNursery } from "../swamp/nursery.mjs";
import { readSaveText, SAVE_KEY } from "../swamp/save.mjs";
import { pluralWord } from "../swamp/ui-logic.mjs";

// On the porch against the open door leaf (the other side has the forge stump): off the way from the door to the board
// and to the pier, and far enough from the gate post to leave the gap beside it as wide as it was.
export const PORCH_POT = { x: -2.1, z: 26.5, radius: 0.8 };
export const PORCH_POT_SOLID = { id: "porch-pot", x: PORCH_POT.x, z: PORCH_POT.z, radius: 0.17,
  minY: CABIN.floor - 0.05, top: CABIN.floor + 0.27 };

const SOIL = 0.232;
const STEM = 0x5f7d31, DARK = 0x6f8f38, MID = 0x8fb04a, LIGHT = 0x9bbb50, PALE = 0xb7d269, FLOWER = 0xefe7a6;
// one part of the plant: where it sits over the soil, its half sizes, which way it points and how far it tips up
const part = (color, x, y, z, sx, sy, sz, yaw = 0, tip = 0) => ({ color, x, y, z, sx, sy, sz, yaw, tip });
// leaves around the stem, pointing outwards
const ring = (count, radius, y, length, width, tip, colors, start = 0) => Array.from({ length: count }, (_, i) => {
  const yaw = start + i * Math.PI * 2 / count;
  return part(colors[i % colors.length], Math.cos(yaw) * radius, y, -Math.sin(yaw) * radius, length, 0.016, width, yaw, tip);
});
const PLANTS = {
  empty: [],
  sprout: [part(STEM, 0, 0.04, 0, 0.012, 0.045, 0.012), ...ring(2, 0.042, 0.088, 0.052, 0.033, 0.45, [LIGHT, MID], 0.6)],
  leaves: [part(STEM, 0, 0.07, 0, 0.018, 0.08, 0.018), ...ring(5, 0.075, 0.07, 0.078, 0.048, 0.4, [DARK, MID]),
    ...ring(3, 0.042, 0.13, 0.06, 0.038, 0.55, [LIGHT, PALE], 0.9), part(PALE, 0, 0.17, 0, 0.038, 0.014, 0.028)],
  ripe: [part(STEM, 0, 0.06, 0, 0.085, 0.07, 0.085), ...ring(7, 0.135, 0.05, 0.095, 0.058, 0.2, [DARK, MID]),
    ...ring(6, 0.082, 0.12, 0.085, 0.052, 0.45, [MID, LIGHT], 0.45), ...ring(4, 0.04, 0.18, 0.062, 0.04, 0.7, [LIGHT, PALE], 0.2),
    ...[[0.07, 0.17, 0.045], [-0.055, 0.185, -0.04], [0.01, 0.235, 0], [-0.085, 0.135, 0.07]]
      .map(([x, y, z]) => part(FLOWER, x, y, z, 0.022, 0.022, 0.022))],
};
const MOST = Math.max(...Object.values(PLANTS).map((parts) => parts.length));

function makeModel(floorAt) {
  const model = new T.Group();
  model.name = "Porch pot";
  const clay = new T.MeshLambertMaterial({ color: 0xa8623f, emissive: 0x1f0d05, side: T.DoubleSide });
  const profile = [[0, 0], [0.108, 0], [0.142, 0.198], [0.168, 0.2], [0.172, 0.252], [0.146, 0.254], [0.14, 0.224]]
    .map(([x, y]) => new T.Vector2(x, y));
  model.add(new T.Mesh(new T.LatheGeometry(profile, 14), clay));
  const soil = new T.Mesh(new T.CircleGeometry(0.142, 14), new T.MeshLambertMaterial({ color: 0x3a2a1b }));
  soil.rotation.x = -Math.PI / 2;
  soil.position.y = SOIL;
  model.add(soil);
  // all leaves and flowers are one draw
  const plant = new T.InstancedMesh(new T.SphereGeometry(1, 7, 5),
    new T.MeshLambertMaterial({ color: 0xffffff, emissive: 0x121a06 }), MOST);
  const white = new T.Color(0xffffff);
  for (let i = 0; i < MOST; i++) plant.setColorAt(i, white);
  plant.count = 0;
  model.add(plant);
  model.position.set(PORCH_POT.x, floorAt(PORCH_POT.x, PORCH_POT.z), PORCH_POT.z);
  const dummy = new T.Object3D(), color = new T.Color();
  let shown = "empty";
  return {
    model,
    show(look) {
      if (look === shown) return;
      shown = look;
      const parts = PLANTS[look] ?? [];
      parts.forEach((leaf, i) => {
        dummy.position.set(leaf.x, SOIL + leaf.y, leaf.z);
        dummy.rotation.set(0, leaf.yaw, leaf.tip, "YZX");
        dummy.scale.set(leaf.sx, leaf.sy, leaf.sz);
        dummy.updateMatrix();
        plant.setMatrixAt(i, dummy.matrix);
        plant.setColorAt(i, color.setHex(leaf.color));
      });
      plant.count = parts.length;
      plant.instanceMatrix.needsUpdate = true;
      plant.instanceColor.needsUpdate = true;
      plant.computeBoundingSphere?.();
    },
  };
}

const fill = (template, values) => String(template ?? "").replace(/\{(\w+)\}/g, (_, key) => values[key]);

// `words` is content/swamp.json v2.ui.pots with the clicker's fly forms, `copy` the day's texts (first-landing.json).
export function createPorchPot({ floorAt, writer, storage, data, words, copy, lang, feedback }) {
  if (!words) return null;
  const locale = { uk: "uk-UA", ru: "ru-RU" }[lang] || "en-GB";
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const big = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 2 });
  const { model, show } = makeModel(floorAt);
  let saved = null, hint = null, pending = false, rest = 0;

  const view = () => readNursery(saved, Date.now());
  // `text` may be a function, so that a line with seconds in it keeps counting
  const say = (text, time) => { hint = { text, until: time + 7 }; };
  function line(now) {
    if (!now.pot) return fill(words.emptyLine, { n: GROW_MS / 1000 });
    if (now.ripe) return words.ripeLine;
    const seconds = Math.ceil(now.left / 1000);
    // a clock set back leaves more than the growing time: the line names no number then
    return seconds <= GROW_MS / 1000 ? fill(words.growingLine, { n: seconds }) : words.waitLine;
  }
  async function change(apply, time) {
    if (pending) return null;
    pending = true;
    try {
      const next = await writer.change(apply);
      if (next) saved = next;
      else say(copy.busy, time);
      return next;
    } catch {
      say(navigator.locks && storage ? copy.saveError : copy.storageUnavailable, time);
      return null;
    } finally {
      pending = false;
    }
  }
  async function plant(time) {
    // the second half of a double press on "Collect" must not replant and wipe the harvest line
    if (time < rest) return;
    if (!await change((state) => plantPot(state, Date.now()), time)) return;
    say(() => line(view()), time);
    feedback("knock");
  }
  async function collect(id, time) {
    let flies = 0;
    rest = time + 0.6;
    const next = await change((state) => {
      const harvest = harvestPot(state, data, id, Date.now());
      flies = harvest.flies;
      return harvest.state;
    }, time);
    if (!next || !flies) return;
    const n = flies >= 1e6 ? big.format(flies) : whole.format(Math.floor(flies));
    say(fill(words.got, { n, flyAcc: pluralWord(locale, flies >= 1e6 ? flies : Math.floor(flies), words.flyForms) }), time);
    feedback("win");
  }
  function read() {
    try { saved = JSON.parse(readSaveText(storage) ?? "null"); } catch { saved = null; }
    // a sprout dated days ahead (the clock was set back) is kept as growing its usual time; a busy lock can wait
    if (saved && tendNursery(saved, Date.now()) !== saved) {
      writer.change((state) => tendNursery(state, Date.now()))?.then?.((next) => { if (next) saved = next; }, () => {});
    }
  }
  read();
  show(view().look);
  addEventListener("storage", (event) => {
    if (event.key === SAVE_KEY || event.key === null) read();
  });

  return {
    model,
    update: () => show(view().look),
    ripe: () => view().ripe,
    hint: (time) => (!hint || time >= hint.until ? "" : typeof hint.text === "function" ? hint.text() : hint.text),
    // The context button at the pot, or null: not at dusk and at night, when the porch is for the wave.
    action(phase, time) {
      if (phase === "dusk" || phase === "night") return null;
      const now = view();
      if (!now.pot) return { label: words.walkPlant, use: () => plant(time) };
      if (now.ripe) return { label: words.walkCollect, use: () => collect(now.pot.id, time) };
      const seconds = Math.ceil(now.left / 1000);
      return { label: seconds <= GROW_MS / 1000 ? fill(words.walkGrowing, { n: seconds }) : words.walkWait,
        use: () => say(() => line(view()), time) };
    },
  };
}
