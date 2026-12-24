const COPY = {
  ru: {
    phases: ["Подключаем движок 3D", "Скачиваем стартовые файлы", "Собираем сцену", "Подключаем управление"],
    files: { character: "Клёпа", motion: "Анимации", land: "Локация", textures: "Текстуры" },
    elapsed: "Прошло", skipped: "Пропущено", megabytes: "МБ",
    map: "Карта", pause: "Пауза", retry: "Повторить загрузку", reset: "Сбросить открытия 3D",
    confirm: "Сбросить открытия и трофей «Первого причала»?",
    resetDone: "Открытия 3D сброшены.", resetFailed: "Браузер не разрешил сбросить открытия.",
    player: "Клёпа", objective: "Цель вылазки",
  },
  uk: {
    phases: ["Підключаємо рушій 3D", "Завантажуємо стартові файли", "Збираємо сцену", "Підключаємо керування"],
    files: { character: "Кльопа", motion: "Анімації", land: "Локація", textures: "Текстури" },
    elapsed: "Минуло", skipped: "Пропущено", megabytes: "МБ",
    map: "Карта", pause: "Пауза", retry: "Повторити завантаження", reset: "Скинути відкриття 3D",
    confirm: "Скинути відкриття й трофей «Першого причалу»?",
    resetDone: "Відкриття 3D скинуто.", resetFailed: "Браузер не дозволив скинути відкриття.",
    player: "Кльопа", objective: "Мета вилазки",
  },
  en: {
    phases: ["Starting the 3D engine", "Downloading startup files", "Assembling the scene", "Setting up controls"],
    files: { character: "Klyop", motion: "Animations", land: "Location", textures: "Textures" },
    elapsed: "Elapsed", skipped: "Skipped", megabytes: "MB",
    map: "Map", pause: "Pause", retry: "Try loading again", reset: "Reset 3D discoveries",
    confirm: "Reset your First Landing discoveries and trophy?",
    resetDone: "3D discoveries reset.", resetFailed: "The browser blocked the reset.",
    player: "Klyop", objective: "Sortie objective",
  },
};

const copyFor = (lang) => COPY[lang] ?? COPY.en;

export function createWalkHud(world, text, { resetFacts } = {}) {
  const lang = world.ownerDocument.documentElement.lang;
  const copy = copyFor(lang);
  const doc = world.ownerDocument;
  const get = (id) => world.querySelector(`#swalk-${id}`);
  const make = (tag, className, label) => {
    const element = doc.createElement(tag);
    element.className = className;
    if (label) element.textContent = label;
    return element;
  };
  const button = (className, label) => {
    const element = make("button", className, label);
    element.type = "button";
    return element;
  };

  world.dataset.hud = "";
  const loading = get("loading");
  const loadingTitle = make("strong", "walk-load-title", text.loading);
  const loadingStep = make("span", "walk-load-step");
  loadingStep.setAttribute("role", "status");
  const progress = make("progress", "walk-load-progress");
  progress.max = 100;
  progress.setAttribute("aria-label", copy.phases[1]);
  const numbers = make("div", "walk-load-numbers");
  const amount = make("span", "walk-load-amount");
  const elapsed = make("span", "walk-load-time");
  numbers.append(amount, elapsed);
  const details = make("ul", "walk-load-files");
  details.hidden = true;
  const groups = Object.fromEntries(Object.entries(copy.files).map(([id, label]) => {
    const row = make("li", "walk-load-file");
    const value = make("span", "walk-load-file-value");
    row.append(make("span", "walk-load-file-label", label), value);
    details.append(row);
    return [id, { row, value }];
  }));
  const clock = doc.defaultView;
  function updateElapsed() {
    const seconds = Math.floor(clock.performance.now() / 1000);
    elapsed.textContent = `${copy.elapsed} ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }
  updateElapsed();
  const timer = clock.setInterval(updateElapsed, 1000);
  const mb = new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  let downloadState, drawFrame = 0;

  function drawDownload() {
    drawFrame = 0;
    const { loaded, total, groups: files } = downloadState;
    const percent = total ? Math.min(100, Math.floor(loaded * 100 / total)) : 100;
    progress.value = percent;
    amount.textContent = `${percent}% · ${mb.format(loaded / 1e6)} / ${mb.format(total / 1e6)} ${copy.megabytes}`;
    details.hidden = false;
    for (const [id, { row, value }] of Object.entries(groups)) {
      const file = files[id];
      row.hidden = !file;
      if (!file) continue;
      const done = file.finished === file.count;
      row.dataset.state = done ? "done" : file.loaded ? "active" : "waiting";
      value.textContent = done && file.skipped ? copy.skipped
        : done ? `${file.count}/${file.count}`
        : `${file.total ? Math.min(100, Math.floor(file.loaded * 100 / file.total)) : 0}%`;
    }
  }

  function finishLoading() {
    clock.clearInterval(timer);
    updateElapsed();
    if (drawFrame) clock.cancelAnimationFrame(drawFrame);
  }
  const retry = button("walk-load-retry", copy.retry);
  retry.hidden = true;
  retry.addEventListener("click", () => doc.defaultView.location.reload());
  loading.replaceChildren(loadingTitle, loadingStep, progress, numbers, details, retry);

  const map = get("map");
  const lookButton = get("look");
  const mapButton = button("walk-map-toggle", copy.map);
  const mapBar = make("div", "walk-map-bar");
  const tools = make("div", "walk-map-tools");
  tools.id = "swalk-map-tools";
  tools.hidden = true;
  mapButton.setAttribute("aria-controls", tools.id);
  mapButton.setAttribute("aria-expanded", "false");
  if (lookButton) lookButton.remove();
  tools.append(...map.children);
  if (lookButton) mapBar.append(lookButton);
  mapBar.append(mapButton);
  // The pause menu itself belongs to the sortie (expedition-scene.mjs); this button only asks for it.
  const pauseButton = button("walk-map-toggle walk-pause-toggle", copy.pause);
  pauseButton.id = "swalk-pause";
  pauseButton.addEventListener("click", () => world.dispatchEvent(new CustomEvent("walk:pause")));
  mapBar.append(pauseButton);
  const legend = make("ul", "walk-map-legend");
  const labels = [["▲", copy.player], ["⚑", copy.objective], ["●", text.places.stump[0]],
    ["■", text.places.beaver[0]], ["◆", text.places.radio[0]]];
  for (const [symbol, label] of labels) {
    const item = make("li", "");
    const icon = make("span", "", symbol);
    icon.setAttribute("aria-hidden", "true");
    item.append(icon, label);
    legend.append(item);
  }
  tools.append(legend);
  // Focus on a foe: a quiet toggle beside the dodge (pressed while a target is held), G on a keyboard.
  const fight = text.expedition ?? {};
  const dodgeButton = get("dodge");
  if (dodgeButton && fight.focus && !get("focus")) {
    const focus = button("walk-jump walk-focus", fight.focus);
    focus.id = "swalk-focus";
    focus.hidden = true;
    focus.title = "G";
    focus.setAttribute("aria-pressed", "false");
    dodgeButton.before(focus);
  }
  const keyLine = world.querySelector(".walk-help-desktop");
  if (keyLine && fight.focusKey) keyLine.append(` · ${fight.focusKey}`);
  // The key list fades from the screen after the first steps; the map panel keeps a copy.
  const coarse = doc.defaultView.matchMedia("(pointer: coarse)").matches;
  const helpLine = world.querySelector(coarse ? ".walk-help-touch" : ".walk-help-desktop");
  if (helpLine) tools.append(make("p", "walk-map-help", helpLine.textContent.trim()));
  if (resetFacts) {
    const clear = button("walk-clear-facts", copy.reset);
    const notice = make("span", "walk-clear-notice");
    notice.setAttribute("role", "status");
    clear.addEventListener("click", () => {
      if (doc.defaultView.confirm(copy.confirm)) notice.textContent = resetFacts() ? copy.resetDone : copy.resetFailed;
    });
    tools.append(clear, notice);
  }
  map.append(mapBar, tools);

  function toggleMap(open) {
    tools.hidden = !open;
    world.toggleAttribute("data-map-open", open);
    mapButton.setAttribute("aria-expanded", String(open));
  }
  mapButton.addEventListener("click", event => {
    const opening = tools.hidden;
    toggleMap(opening);
    if (!opening && event.detail > 0) get("view").focus({ preventScroll: true });
  });
  map.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !tools.hidden) {
      toggleMap(false);
      mapButton.focus();
    }
  });

  function phase(index) {
    loadingStep.textContent = copy.phases[index];
    if (index >= 2 && downloadState && drawFrame) {
      clock.cancelAnimationFrame(drawFrame);
      drawDownload();
    }
  }
  phase(0);

  return {
    phase,
    download(state) {
      downloadState = state;
      if (!drawFrame) drawFrame = clock.requestAnimationFrame(drawDownload);
    },
    get mapOpen() { return !tools.hidden; },
    ready() {
      finishLoading();
      loading.hidden = true;
      world.dataset.ready = "true";
      map.hidden = false;
    },
    fail() {
      finishLoading();
      loading.setAttribute("role", "alert");
      loadingTitle.textContent = text.error;
      loadingStep.hidden = progress.hidden = amount.hidden = details.hidden = true;
      retry.hidden = false;
    },
  };
}

const INTERACT_FACING = Math.cos(70 * Math.PI / 180);
const EXTENDED_FACING = Math.cos(95 * Math.PI / 180);

export function pickWalkAction(player, candidates, floorAt, obstructed) {
  if (!player.grounded || player.swimming || player.traversal || player.swing != null) return null;
  const facingX = Math.sin(player.heading), facingZ = Math.cos(player.heading);
  let nearest = null, closest = Infinity;
  // `face: false` lets a spot work from any side; `extraReach` widens it a little for thumbs (candidate C).
  for (const { action, point, radius, face = true, extraReach = 0 } of candidates) {
    const dx = point.x - player.x, dz = point.z - player.z;
    const distance = Math.hypot(dx, dz);
    if (distance >= Math.min(closest, radius + extraReach)) continue;
    const y = floorAt(point.x, point.z);
    if (Math.abs(player.y - y) >= 0.5) continue;
    const alignment = facingX * dx + facingZ * dz;
    if (face && distance > 0.35 && alignment < distance * INTERACT_FACING) continue;
    if (distance >= radius && alignment < distance * EXTENDED_FACING) continue;
    if (obstructed?.(player, { x: point.x, y, z: point.z })) continue;
    nearest = action;
    closest = distance;
  }
  return nearest;
}

const MARKER_OFFSETS = [[0, 0], [0, -15], [15, 0], [-15, 0], [0, 15], [13, -13], [-13, -13], [13, 13], [-13, 13]];

function offsetMarker(x, y, positions, size) {
  for (const [dx, dy] of MARKER_OFFSETS) {
    const u = x + dx, v = y + dy;
    if (u < 8 || v < 8 || u > size - 8 || v > size - 8) continue;
    if (positions.every(([a, b]) => Math.hypot(u - a, v - b) >= 13)) return [u, v];
  }
  return [x, y];
}

export function drawWalkMarkers(ctx, loc, landmarks, discovered, target, player, scale = 1) {
  const px = loc(player.x * scale), py = loc(player.z * scale);
  const positions = [[px, py]];
  const items = target ? [{ ...target, id: "objective" }, ...landmarks] : landmarks;
  for (const item of items) {
    const x = loc(item.x), y = loc(item.z);
    const [u, v] = offsetMarker(x, y, positions, ctx.canvas.width);
    positions.push([u, v]);
    if (u !== x || v !== y) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(u, v);
      ctx.strokeStyle = "#fff4d0aa"; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.beginPath();
    if (item.id === "objective") {
      ctx.moveTo(u - 4, v + 6); ctx.lineTo(u - 4, v - 5);
      ctx.lineTo(u + 6, v - 5); ctx.lineTo(u + 3, v); ctx.lineTo(u - 4, v); ctx.closePath();
    } else if (item.id === "beaver") ctx.rect(u - 4.2, v - 4.2, 8.4, 8.4);
    else if (item.id === "radio") {
      ctx.moveTo(u, v - 5.6); ctx.lineTo(u + 4.5, v); ctx.lineTo(u, v + 5.6); ctx.lineTo(u - 4.5, v); ctx.closePath();
    } else ctx.arc(u, v, 4.4, 0, 2 * Math.PI);
    ctx.fillStyle = item.id === "objective" ? "#ffe189" : discovered.has(item.id) ? "#c9de92" : "#20372c";
    ctx.strokeStyle = item.id === "objective" ? "#231a16" : "#fff4ce";
    ctx.lineWidth = 1.5; ctx.fill(); ctx.stroke();
  }

  ctx.save(); ctx.translate(px, py); ctx.rotate(-player.heading);
  ctx.beginPath(); ctx.moveTo(0, 7); ctx.lineTo(-4.3, -4.2); ctx.lineTo(4.3, -4.2); ctx.closePath();
  ctx.fillStyle = "#fff7d7"; ctx.strokeStyle = "#15251e"; ctx.lineWidth = 2.2;
  ctx.stroke(); ctx.fill(); ctx.restore();
}

// The sortie's signs over the canvas: the hut's bar and the wave line in the card, hearts, the arrows at the screen's
// edge, the red flash of a blow and the fade of a defeat. Plain DOM; expedition-scene.mjs decides what to show.

// Where an arrow goes for a thing the camera does not see. `view` is its point in camera space (x right, y up, -z
// forward), `tan` the tangents of half the horizontal and vertical field of view, `box` the canvas size and the strips
// an arrow keeps out of. Returns { x, y, angle } in canvas pixels, or null while the thing is on screen; one cut by
// the left or right edge (within `side` of it) counts as off.
export function edgeArrow(view, tan, { width, height, top = 0, bottom = 0, side = 0, rightSide = side }) {
  const left = side, right = width - rightSide, low = height - bottom;
  const cx = width / 2, cy = (top + low) / 2;
  const ahead = -view.z;
  let dx, dy;
  if (ahead > 0.1) {
    const x = (view.x / (ahead * tan.x) + 1) / 2 * width, y = (1 - view.y / (ahead * tan.y)) / 2 * height;
    if (x >= side && x <= width - side && y >= 0 && y <= height) return null;
    dx = x - cx;
    dy = y - cy;
  } else {
    // behind the camera: the side it is on, and the lower edge the more it is behind
    dx = view.x;
    dy = Math.max(0, view.z);
  }
  if (!dx && !dy) dy = 1;
  const reach = Math.min(dx > 0 ? (right - cx) / dx : dx < 0 ? (left - cx) / dx : Infinity,
    dy > 0 ? (low - cy) / dy : dy < 0 ? (top - cy) / dy : Infinity);
  return { x: cx + dx * reach, y: cy + dy * reach, angle: Math.atan2(dy, dx) };
}

// The screen side a blow came from, as the player sees it: "top" is ahead of the camera. Without a source, all round.
export function hitSide(player, from, forward) {
  if (!from || !forward) return "all";
  const dx = from.x - player.x, dz = from.z - player.z;
  const length = Math.hypot(forward.x, forward.z) || 1;
  const fx = forward.x / length, fz = forward.z / length;
  const ahead = dx * fx + dz * fz, right = dz * fx - dx * fz;
  if (Math.abs(right) > Math.abs(ahead)) return right > 0 ? "right" : "left";
  return ahead >= 0 ? "top" : "bottom";
}

const HEART = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 14.3 2.2 8.5C.4 6.7.4 3.9 2.1 2.4 3.7 1 6.1 1.2 7.5 2.9l.5.6.5-.6c1.4-1.7 3.8-1.9 5.4-.5 1.7 1.5 1.7 4.3-.1 6.1z"/></svg>';
const FLASH = 0.25, HUT_FLASH = 0.6;

export function createSortieHud(world, panel, health) {
  const doc = world.ownerDocument;
  const make = (tag, className) => {
    const element = doc.createElement(tag);
    element.className = className;
    return element;
  };
  const canvas = world.querySelector("#swalk-view");
  // Right after the canvas, so that the card and the buttons stay above the arrows and the red edge.
  const vignette = make("div", "walk-vignette"), edges = make("div", "walk-edges"), fade = make("div", "walk-fade");
  vignette.setAttribute("aria-hidden", "true");
  edges.setAttribute("aria-hidden", "true");
  fade.setAttribute("aria-hidden", "true");
  canvas.after(vignette, edges);
  world.append(fade);

  const wave = make("p", "walk-wave");
  wave.setAttribute("role", "status");
  wave.hidden = true;
  const hut = make("div", "walk-hut");
  const hutName = make("span", "walk-hut-name"), meter = make("span", "walk-hut-meter"), fill = make("i", "");
  const hutValue = make("span", "walk-hut-value");
  meter.append(fill);
  hut.append(hutName, meter, hutValue);
  hut.hidden = true;
  panel.querySelector("#swalk-objective").before(wave, hut);

  let hutHp = null, hutUntil = 0, flashUntil = 0, waveText = "";
  const arrows = [];
  return {
    hearts(left, max, label, show = true) {
      health.hidden = !show;
      if (health.childElementCount !== max) {
        health.innerHTML = HEART.repeat(max);
        health.setAttribute("role", "img");
      }
      [...health.children].forEach((heart, index) => heart.toggleAttribute("data-full", index < left));
      health.setAttribute("aria-label", label);
    },
    // hp null hides the bar; a drop since the last call makes it flash.
    hut(hp, max, name, time) {
      if (hp == null) {
        hut.hidden = true;
        hutHp = null;
        hutUntil = 0;
        return;
      }
      if (hutHp != null && hp < hutHp) hutUntil = time + HUT_FLASH;
      if (hp !== hutHp || hut.hidden) {
        hutName.textContent = name;
        hutValue.textContent = `${hp}/${max}`;
        fill.style.width = `${Math.max(0, Math.min(1, hp / max)) * 100}%`;
      }
      hutHp = hp;
      hut.hidden = false;
      hut.toggleAttribute("data-hit", time < hutUntil);
    },
    wave(text) {
      if (text === waveText) return;
      waveText = text;
      wave.textContent = text;
      wave.hidden = !text;
    },
    flash(side, time) {
      vignette.dataset.side = side;
      flashUntil = time + FLASH;
    },
    tick(time) {
      if (vignette.dataset.side && time >= flashUntil) delete vignette.dataset.side;
    },
    fade(on) { fade.toggleAttribute("data-on", on); },
    // Each item: { kind: "goal" | "hut" | "threat", x, y, angle, label? }.
    arrows(items) {
      while (arrows.length < items.length) {
        const element = make("span", "walk-edge");
        element.append(make("i", ""), make("b", ""));
        edges.append(element);
        arrows.push(element);
      }
      arrows.forEach((element, index) => {
        const item = items[index];
        element.hidden = !item;
        if (!item) return;
        element.dataset.kind = item.kind;
        element.style.transform = `translate(${Math.round(item.x)}px, ${Math.round(item.y)}px)`;
        element.firstElementChild.style.transform = `rotate(${item.angle.toFixed(2)}rad)`;
        element.lastElementChild.textContent = item.label ?? "";
      });
    },
    get size() { return { width: canvas.clientWidth, height: canvas.clientHeight }; },
  };
}
