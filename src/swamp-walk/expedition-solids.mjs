// What the sortie stands on the boards, as solid things: the signal post, the stock crate, the forge stump and
// Klyop's own barricades. They stop Klyop alone (main.mjs); raiders, blows and the camera go by the world's obstacles
// as before (raiders stop at a wall in expedition-combat.mjs).

// The barricade's model, 1.19 wide, 0.92 high and 0.28 through.
export const BARRICADE = Object.freeze({ width: 1.19, depth: 0.28, height: 0.92 });
// A wall is crossed by the vault only. Its solid stands higher than a jump reaches (1.14 m) from the higher side of an
// uneven spot, so Klyop never lands inside it or on top of it, where no raider's blow would find him.
const UNJUMPABLE = 1.6;

export const barricadeYaw = pad => pad.approach === "shore" ? Math.PI / 2 : 0.46;
// Which face of the boards a point is in front of: 1 or -1.
export const barricadeSide = (pad, { x, z }) =>
  Math.sign((x - pad.x) * Math.sin(barricadeYaw(pad)) + (z - pad.z) * Math.cos(barricadeYaw(pad)));

// The walls of a day that still stand. Each one is both a solid and a rail for rail.mjs.
export function standingBarricades(run, floorAt) {
  if (!run || run.phase === "lost") return [];
  return run.pads.filter(pad => pad.kind === "wall" && pad.hp > 0).map(pad => {
    const y = floorAt(pad.x, pad.z);
    return { id: "barricade", wall: true, x: pad.x, z: pad.z, ...BARRICADE, yaw: barricadeYaw(pad),
      y, minY: y - 0.5, top: y + UNJUMPABLE };
  });
}

// Where the kit's board, crate and stump stand, by the day's stops.
export function kitSpots({ store, bench }) {
  const crate = { x: -0.34, z: 26.25 };
  return {
    post: { x: store.x + 0.22, z: store.z + 0.75, yaw: 0.34 },
    crate: { ...crate, yaw: Math.atan2(store.x - crate.x, store.z - crate.z) },
    stump: { x: bench.x - 0.01, z: bench.z - 0.45, yaw: 0.34 },
  };
}

// The boxes and the post under those three models; the sizes are the models' own.
export function kitSolids(spots, floorAt) {
  const stand = (id, { x, z, yaw }, shape, height) => {
    const y = floorAt(x, z);
    return { id, x, z, yaw, ...shape, minY: y - 0.5, top: y + height };
  };
  return [
    stand("signal-post", spots.post, { width: 0.53, depth: 0.22 }, 1.3),
    stand("stock-crate", spots.crate, { width: 0.76, depth: 0.44 }, 0.27),
    stand("forge-stump", spots.stump, { radius: 0.26 }, 0.58),
  ];
}
