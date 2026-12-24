// One device profile for the whole 3D mode. Phones and tablets get lighter models and textures; computers get
// 1024-pixel textures. walk-build.mjs marks the startup files with the same profile names.
const handheld = typeof matchMedia === "function" && matchMedia("(pointer: coarse), (max-width: 640px)").matches;

export const PROFILE = handheld ? "phone" : "desktop";

const ART = "/swamp-walk/mvp/";
export const MODELS = handheld ? {
  klyop: "/swamp-walk/klyop-walk-phone.glb",
  fly: `${ART}fly-512.glb`,
  beggar: `${ART}beggar-512.glb`,
} : {
  klyop: "/swamp-walk/klyop-walk-1024.glb",
  fly: `${ART}fly-1024.glb`,
  beggar: `${ART}beggar-1024.glb`,
};

// Automatic resolution for phones: they start at 1.25 and the measured frame time moves them. Three slow seconds
// step down; nine calm ones step back up. Water reflections are 192 px on every phone already (the economy profile),
// and computers keep their fixed ratio.
export const PHONE_RATIOS = [1.25, 1, 0.85];
// CALM_MS sits above one frame of a 60 Hz screen (16.7 ms plus jitter): a lower limit is never met there.
const WINDOW_MS = 3000, SLOW_MS = 24, CALM_MS = 18, CALM_WINDOWS = 3;

// `raised` marks a level reached by stepping back up; if it turns out slow, `best` keeps the game from trying it
// again, so the picture does not swing between two sharpnesses.
export function stepQuality({ level, calm, best = 0, raised = false }, p95) {
  if (p95 > SLOW_MS) {
    const next = Math.min(PHONE_RATIOS.length - 1, level + 1);
    return { level: next, calm: 0, best: raised ? next : best, raised: false };
  }
  if (p95 >= CALM_MS || level <= best) return { level, calm: 0, best, raised };
  return calm + 1 < CALM_WINDOWS ? { level, calm: calm + 1, best, raised }
    : { level: level - 1, calm: 0, best, raised: true };
}

export function createAutoQuality() {
  let state = { level: 0, calm: 0 }, span = 0;
  const frames = [];
  return {
    get ratio() { return PHONE_RATIOS[state.level]; },
    // Takes the time between two frames in milliseconds and says whether the ratio changed.
    frame(ms) {
      // A hidden tab or a long stall says nothing about what the picture costs.
      if (!(ms > 0 && ms < 500)) return false;
      frames.push(ms);
      span += ms;
      if (span < WINDOW_MS) return false;
      frames.sort((a, b) => a - b);
      const before = state.level;
      state = stepQuality(state, frames[Math.floor(frames.length * 0.95)]);
      frames.length = 0;
      span = 0;
      return state.level !== before;
    },
  };
}
