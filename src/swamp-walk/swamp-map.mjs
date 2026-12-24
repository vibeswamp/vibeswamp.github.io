// The swamp map, stage 1 of docs/design/world-map.md: a page of a field notebook with our landing and the closed
// northern outpost. It is painted when it opens or the window changes size; nothing runs while it is shown.
import { THRESHOLD } from "../swamp/threshold.mjs";
import { BRIDGE, CELLS, LANDMARKS, RADIUS, WATER, WORLD_LIMIT, clamp, smooth } from "./land.mjs";
import { drawWorldGeography, mapProjection } from "./world-map.mjs";

export const ROAD_STATES = ["closed", "open", "passed"];
// The board on the porch, beside the shack's doorway: far enough from the door that each keeps its own prompt.
export const MAP_SPOT = { x: -2.0, z: 24.38 };
// The page in its own units; the screen scales it. The painted square is the walkable world.
const PAGE = { width: 360, height: 600 };
const SQUARE = { x: 8, y: 208, side: 344 };
const OUTPOST = { x: 262, y: 100 };
const INK = "#1e2619", PENCIL = "#535b4f";

// Stage 1 only reads the road's state (nothing writes it yet): a save without a map block means a closed road.
export function northRoad(raw) {
  try {
    const state = JSON.parse(raw)?.map?.roads?.north;
    return ROAD_STATES.includes(state) ? state : "closed";
  } catch {
    return "closed";
  }
}

// World metres to page units.
export function pagePoint(x, z) {
  const { coordinate } = mapProjection(SQUARE.side, WORLD_LIMIT);
  return { x: SQUARE.x + coordinate(x), y: SQUARE.y + coordinate(z) };
}

// Was this page opened by a link on `page`, one history entry back? Then «Назад» goes back to that entry: replacing
// this one with `page` would leave it in the history twice, and the browser's Back would seem to do nothing.
export const openedFrom = (page, referrer, entries) => entries > 1 && referrer.split(/[?#]/)[0] === page.split(/[?#]/)[0];

export function createSwampMap({ world, land, text, read }) {
  const doc = world.ownerDocument;
  const make = (tag, className, content) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (content) node.textContent = content;
    return node;
  };
  const dialog = make("dialog", "swamp-map");
  const head = make("header", "swamp-map-head");
  const back = make("button", "swamp-map-back", `← ${text.back}`);
  back.type = "button";
  const title = make("h2", "", text.title);
  title.id = "swalk-atlas-title";
  dialog.setAttribute("aria-labelledby", title.id);
  head.append(back, title);
  const sheet = make("div", "swamp-map-sheet"), page = make("figure", "swamp-map-page");
  const canvas = make("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const place = (className, point) => {
    const node = make("p", className);
    node.style.left = `${point.x / PAGE.width * 100}%`;
    node.style.top = `${point.y / PAGE.height * 100}%`;
    return node;
  };
  const houseAt = pagePoint(THRESHOLD.center.x, THRESHOLD.center.z);
  const klyop = make("img", "swamp-map-klyop");
  klyop.alt = "";
  klyop.width = 128;
  klyop.height = 95;
  klyop.style.left = `${houseAt.x / PAGE.width * 100}%`;
  klyop.style.top = `${(houseAt.y - 8) / PAGE.height * 100}%`;
  const home = place("swamp-map-label is-home", { x: houseAt.x, y: houseAt.y + 12 });
  home.append(make("strong", "", text.home), make("span", "", text.here));
  const outpost = place("swamp-map-label is-outpost", { x: OUTPOST.x - 52, y: OUTPOST.y });
  const outpostState = make("span");
  outpost.append(make("strong", "", text.outpost), outpostState);
  const note = make("p", "swamp-map-note");
  page.append(canvas, klyop, home, outpost);
  sheet.append(page, note);
  dialog.append(head, sheet);
  world.append(dialog);

  let road = "closed", ground = null, leave = null;

  function paint() {
    const width = page.clientWidth;
    if (!dialog.open || !width) return;
    const ratio = Math.min(2, doc.defaultView.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(width * ratio * PAGE.height / PAGE.width);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(canvas.width / PAGE.width, 0, 0, canvas.height / PAGE.height, 0, 0);
    ground ??= paintGround(doc, land);
    paintPage(ctx, land, ground, road, text.north);
  }
  new ResizeObserver(paint).observe(page);

  function close() {
    if (dialog.open) dialog.close();
  }
  function goBack() {
    const next = leave;
    leave = null;
    // A page being left keeps its map up, so the walk behind does not flash by.
    if (next) return next();
    close();
    doc.getElementById("swalk-view")?.focus({ preventScroll: true });
  }
  back.addEventListener("click", goBack);
  dialog.addEventListener("cancel", event => { event.preventDefault(); goBack(); });

  return {
    get isOpen() { return dialog.open; },
    // `onBack`: where «Назад» leads when the map was opened from a link; without it the walk just goes on.
    open(onBack = null) {
      if (dialog.open) return;
      leave = onBack;
      road = northRoad(read());
      outpostState.textContent = road === "closed" ? text.closed : "";
      note.textContent = road === "closed" ? text.roadClosed : text.roadOpen;
      klyop.src ||= "/brand/klyop-head.webp";
      dialog.showModal();
      paint();
    },
    close,
  };
}

// The watercolour under the pencil: land, water and paths of the real terrain, washed out towards the edges.
function paintGround(doc, land) {
  const size = 150, image = doc.createElement("canvas");
  image.width = image.height = size;
  const paint = image.getContext("2d");
  const pixels = paint.createImageData(size, size);
  const cell = value => clamp(Math.round((value + RADIUS) * CELLS / (2 * RADIUS)), 0, CELLS);
  const mix = (from, to, part) => from.map((channel, index) => channel + (to[index] - channel) * part);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i + .5) / size * 2 * WORLD_LIMIT - WORLD_LIMIT, z = (j + .5) / size * 2 * WORLD_LIMIT - WORLD_LIMIT;
      const h = land.heightAt(x, z);
      const index = cell(z) * (CELLS + 1) + cell(x);
      const grain = land.grain?.[index] ?? 0;
      let color = h < WATER ? (h > -.24 ? [168, 194, 178] : [140, 172, 160])
        : mix([209, 217, 174], [164, 180, 126], smooth(.04, 6.1, h));
      if (h >= WATER) color = mix(color, [214, 194, 152], land.paths[index] * .85);
      const edge = Math.max(Math.abs(x), Math.abs(z)) / WORLD_LIMIT + grain * .06;
      pixels.data.set([...color.map(channel => channel + grain * 9), 255 * (1 - smooth(.86, 1.03, edge))],
        (j * size + i) * 4);
    }
  }
  paint.putImageData(pixels, 0, 0);
  return image;
}

function paintPage(ctx, land, ground, road, north) {
  ctx.fillStyle = "#f4f6f0";
  ctx.fillRect(0, 0, PAGE.width, PAGE.height);
  ctx.lineWidth = .6;
  ctx.strokeStyle = "#6e825f22";
  ctx.beginPath();
  for (let x = 18; x < PAGE.width; x += 18) { ctx.moveTo(x, 0); ctx.lineTo(x, PAGE.height); }
  for (let y = 18; y < PAGE.height; y += 18) { ctx.moveTo(0, y); ctx.lineTo(PAGE.width, y); }
  ctx.stroke();

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(ground, SQUARE.x, SQUARE.y, SQUARE.side, SQUARE.side);
  paintShore(ctx, land);
  ctx.save();
  ctx.translate(SQUARE.x, SQUARE.y);
  const { coordinate } = mapProjection(SQUARE.side, WORLD_LIMIT);
  drawWorldGeography(ctx, land, coordinate, { limit: "#535b4f66", exit: "#535b4f99" });
  ctx.strokeStyle = "#6b4a2a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [x, z] of BRIDGE) ctx.lineTo(coordinate(x), coordinate(z));
  ctx.stroke();
  ctx.restore();

  const radio = LANDMARKS.find(mark => mark.id === "radio");
  const from = pagePoint(radio.x, radio.z), to = { x: OUTPOST.x, y: OUTPOST.y + 34 };
  paintRoad(ctx, { x: from.x, y: from.y - 17 }, to, road);
  paintMast(ctx, from);
  paintHouse(ctx, pagePoint(THRESHOLD.center.x, THRESHOLD.center.z));
  paintOutpost(ctx, OUTPOST, road === "closed");

  // North is up: the outpost lies beyond the radio mast.
  ctx.strokeStyle = ctx.fillStyle = PENCIL;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(30, 66); ctx.lineTo(30, 38); ctx.moveTo(24, 47); ctx.lineTo(30, 38); ctx.lineTo(36, 47);
  ctx.stroke();
  ctx.font = "600 13px Overpass, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(north, 30, 30);
}

// Pencil shoreline: where the terrain crosses the water level (marching squares).
function paintShore(ctx, land) {
  const n = 120, span = 2 * WORLD_LIMIT / n, unit = SQUARE.side / n;
  const level = new Float32Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      level[j * (n + 1) + i] = land.heightAt(i * span - WORLD_LIMIT, j * span - WORLD_LIMIT) - WATER;
    }
  }
  ctx.strokeStyle = "#535b4fb0";
  ctx.lineWidth = .9;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let j = 2; j < n - 2; j++) {
    for (let i = 2; i < n - 2; i++) {
      const a = level[j * (n + 1) + i], b = level[j * (n + 1) + i + 1];
      const d = level[(j + 1) * (n + 1) + i], c = level[(j + 1) * (n + 1) + i + 1];
      const cross = [];
      if ((a < 0) !== (b < 0)) cross.push([i + a / (a - b), j]);
      if ((b < 0) !== (c < 0)) cross.push([i + 1, j + b / (b - c)]);
      if ((d < 0) !== (c < 0)) cross.push([i + d / (d - c), j + 1]);
      if ((a < 0) !== (d < 0)) cross.push([i, j + a / (a - d)]);
      for (let k = 0; k + 1 < cross.length; k += 2) {
        ctx.moveTo(SQUARE.x + cross[k][0] * unit, SQUARE.y + cross[k][1] * unit);
        ctx.lineTo(SQUARE.x + cross[k + 1][0] * unit, SQUARE.y + cross[k + 1][1] * unit);
      }
    }
  }
  ctx.stroke();
}

// Closed: a pencil dashed line. Open: ink. Passed: ink with paw prints beside it.
function paintRoad(ctx, from, to, road) {
  const bend = { x: from.x - 26, y: (from.y + to.y) / 2 };
  ctx.strokeStyle = road === "closed" ? PENCIL : INK;
  ctx.lineWidth = road === "closed" ? 1.8 : 2.4;
  ctx.setLineDash(road === "closed" ? [6, 6] : []);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.quadraticCurveTo(bend.x, bend.y, to.x, to.y);
  ctx.stroke();
  ctx.setLineDash([]);
  if (road !== "passed") return;
  ctx.fillStyle = INK;
  for (let step = 1; step < 8; step++) {
    const t = step / 8, u = 1 - t;
    const x = u * u * from.x + 2 * u * t * bend.x + t * t * to.x + (step % 2 ? 9 : -9);
    const y = u * u * from.y + 2 * u * t * bend.y + t * t * to.y;
    for (const [dx, dy, r] of [[0, 2, 2.4], [-3, -2, 1.1], [0, -3.4, 1.1], [3, -2, 1.1]]) {
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function stroke(ctx, points, close = false) {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
  if (close) { ctx.closePath(); ctx.fill(); }
  ctx.stroke();
}

function paintMast(ctx, { x, y }) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.2;
  stroke(ctx, [[x - 6, y + 8], [x, y - 16], [x + 6, y + 8]]);
  stroke(ctx, [[x - 4, y], [x + 4, y]]);
  for (const r of [4, 8]) {
    ctx.beginPath();
    ctx.arc(x, y - 16, r, -.8, .8);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y - 16, r, Math.PI - .8, Math.PI + .8);
    ctx.stroke();
  }
}

function paintHouse(ctx, { x, y }) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.3;
  ctx.fillStyle = "#f4f6f0";
  stroke(ctx, [[x - 11, y + 8], [x - 11, y - 3], [x, y - 13], [x + 11, y - 3], [x + 11, y + 8]], true);
  stroke(ctx, [[x - 3, y + 8], [x - 3, y + 1], [x + 3, y + 1], [x + 3, y + 8]]);
}

function paintOutpost(ctx, { x, y }, closed) {
  ctx.fillStyle = "#cdd6ae88";
  ctx.beginPath();
  ctx.ellipse(x, y + 8, 56, 34, -.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PENCIL;
  ctx.lineWidth = 1.3;
  ctx.fillStyle = "#e4dcc4";
  // A palisade with a gap for the gate, and the nest behind it.
  for (const dx of [-38, -28, -18, 18, 28, 38]) {
    stroke(ctx, [[x + dx - 4, y + 30], [x + dx - 4, y + 9], [x + dx, y + 2], [x + dx + 4, y + 9], [x + dx + 4, y + 30]], true);
  }
  for (const [dx, dy, rx] of [[0, -8, 19], [2, -11, 15], [-2, -5, 16]]) {
    ctx.beginPath();
    ctx.ellipse(x + dx, y + dy, rx, 6, dy / 40, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (!closed) return;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  stroke(ctx, [[x - 17, y + 15], [x + 17, y + 24]]);
  stroke(ctx, [[x - 17, y + 24], [x + 17, y + 15]]);
}

// The board itself, pinned beside the doorway: two posts and a sheet with a few lines of the same map.
export function createMapBoard(THREE, scene, floor) {
  const root = new THREE.Group();
  root.name = "Swamp map board";
  root.position.set(MAP_SPOT.x - .33, floor, MAP_SPOT.z);
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: .9 });
  const box = (w, h, d, y, z, material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(0, y, z);
    root.add(mesh);
    return mesh;
  };
  for (const z of [-.24, .24]) box(.05, 1.0, .05, .5, z, wood);
  box(.04, .5, .58, 1.2, 0, wood);
  const image = document.createElement("canvas");
  image.width = 96; image.height = 80;
  const ctx = image.getContext("2d");
  ctx.fillStyle = "#e3e9da"; ctx.fillRect(0, 0, 96, 80);
  ctx.fillStyle = "#8cac9c"; ctx.beginPath(); ctx.ellipse(30, 54, 22, 14, .3, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = PENCIL; ctx.lineWidth = 3; ctx.setLineDash([7, 6]);
  ctx.beginPath(); ctx.moveTo(52, 60); ctx.quadraticCurveTo(40, 34, 68, 20); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeRect(62, 8, 18, 12);
  ctx.strokeRect(48, 56, 12, 12);
  const texture = new THREE.CanvasTexture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(.5, .42), new THREE.MeshStandardMaterial({ map: texture }));
  sheet.rotation.y = Math.PI / 2;
  sheet.position.set(.023, 1.2, 0);
  root.add(sheet);
  scene.add(root);
  const x = root.position.x;
  return { minX: x - .04, maxX: x + .04, minY: floor, maxY: floor + 1.46, minZ: MAP_SPOT.z - .29, maxZ: MAP_SPOT.z + .29 };
}
