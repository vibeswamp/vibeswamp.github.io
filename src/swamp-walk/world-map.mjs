import { MAP_EXTENT, RETURN_PASSAGE, WATER_EXITS, WORLD_LIMIT } from "./land.mjs";

export function mapProjection(size, extent = MAP_EXTENT) {
  const half = size / 2;
  const coordinate = value => half + value * half / extent;
  return {
    coordinate,
    player(x, z) {
      const distance = Math.hypot(x, z), max = MAP_EXTENT - 6;
      const scale = distance > max ? max / distance : 1;
      return { x: coordinate(x * scale), z: coordinate(z * scale), outside: scale < 1 };
    },
  };
}

// The colours are the minimap's (dark ground); the swamp map on paper passes pencil ones.
export function drawWorldGeography(ctx, land, coordinate, { limit = "#aaa98070", exit = "#d7bf82" } = {}) {
  ctx.save();
  ctx.strokeStyle = limit;
  ctx.lineWidth = .8;
  ctx.setLineDash([1.8, 3.3]);
  const edge = coordinate(-WORLD_LIMIT);
  const width = coordinate(WORLD_LIMIT) - edge;
  ctx.strokeRect(edge, edge, width, width);
  ctx.setLineDash([]);
  ctx.strokeStyle = exit;
  ctx.lineWidth = 1.4;
  for (const { points } of WATER_EXITS) {
    const [x, z] = points[1];
    ctx.strokeRect(coordinate(x) - 1.65, coordinate(z) - 1.65, 3.3, 3.3);
  }
  if (land.deck.isShortcutOpen()) {
    ctx.strokeStyle = "#edd095";
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    for (const [x, z] of RETURN_PASSAGE.points) ctx.lineTo(coordinate(x), coordinate(z));
    ctx.stroke();
  }
  ctx.restore();
}
