import * as T from "./vendor/three.mjs";
import { ledgePoint } from "./day-world.mjs";
import { reflectInWater } from "./water-reflection.mjs";
import { groundMist } from "./surface.mjs";
import { WATER } from "./land.mjs";

// Peat from the wet foot up to the turf lip, coloured like the trail banks (surface.mjs mud and reed).
const BANDS = [0x2a251b, 0x342d24, 0x3f3527, 0x4a4030, 0x49512f].map(color => new T.Color(color));
const TURF = new T.Color(0x56622f);
const TRODDEN = new T.Color(0x6a5a3e); // the ramp is walked on: earth like the paths
const TUFTS = [0x7c8b4d, 0x72824c, 0xaea463, 0x536643, 0x859655, 0x8f8a55].map(color => new T.Color(color));

const hash = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };

// Extra points on long edges, so the outline breaks up instead of reading as a flat box.
function broken(outline) {
  return outline.flatMap((from, i) => {
    const to = outline[(i + 1) % outline.length];
    const parts = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / .36));
    return Array.from({ length: parts }, (_, k) => from.map((v, axis) => v + (to[axis] - v) * k / parts));
  });
}

// A small tileable grain, so the faces are not one flat colour (the terrain has its own, much larger one).
function grainTexture() {
  const size = 64, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const value = 188 + Math.round(hash(x, y) * 40 + hash(x >> 2, (y >> 2) + 17) * 62) - 14;
      data.set([value, value, value, 255].map(v => Math.min(255, v)), (y * size + x) * 4);
    }
  }
  const texture = new T.DataTexture(data, size, size);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Five bent blades; the same shape as the ground grass, only small.
function tuftGeometry() {
  const positions = [], colors = [];
  const root = new T.Color(0x8c8966), crown = new T.Color(0xeeeabf), tint = new T.Color();
  for (const [angle, height, width] of [[.12, .86, .09], [1.43, .61, .09], [2.71, 1, .07], [3.92, .81, .10], [5.2, .58, .10]]) {
    const x = Math.cos(angle), z = Math.sin(angle);
    for (const point of [[x * .16 - z * width, 0, z * .16 + x * width], [x * .16 + z * width, 0, z * .16 - x * width],
      [x * .55, height, z * .55]]) {
      positions.push(...point);
      colors.push(...tint.copy(root).lerp(crown, point[1]).toArray());
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function addDayLedges(scene, land) {
  if (!land.day) return;
  const material = groundMist(new T.MeshStandardMaterial({
    vertexColors: true, roughness: .96, map: grainTexture(),
  }));
  const wood = groundMist(new T.MeshStandardMaterial({
    color: 0x6f5335, roughness: .90,
  }));
  const lip = groundMist(new T.MeshStandardMaterial({
    color: 0x8d6c46, roughness: .88,
  }));
  const tint = new T.Color();
  const tufts = [];
  function bank(ledge, name, shape, { keepInner = false, beam = false } = {}) {
    const outline = broken(shape);
    const count = outline.length;
    const midSide = shape.reduce((s, p) => s + p[0], 0) / shape.length;
    const midFwd = shape.reduce((s, p) => s + p[1], 0) / shape.length;
    const positions = [], colors = [], faces = [];
    const rings = BANDS.length + 1;
    for (let ring = 0; ring < rings; ring++) {
      const flare = (1 - ring / (rings - 1)) ** 1.05;
      for (const [i, [side, forward, top]] of outline.entries()) {
        const ds = side - midSide, df = forward - midFwd;
        const len = Math.hypot(ds, df) || 1;
        const wear = Math.sin(i * 3.63 + ledge.x * .8);
        const frontFace = !keepInner && forward <= .08;
        let spread = keepInner ? (side > midSide ? .95 * flare : .18 * flare)
          : (frontFace ? .46 * flare : (1.28 + wear * .12) * flare);
        // The reed ledge stands beside the shore trail (+side is toward it): a steep foot there, or the path
        // looks closed and Klyop walks through the mound.
        const trail = ledge.id === "reed-ledge" && side > midSide;
        if (trail) spread = Math.min(spread, .35 * flare);
        // Lumps only between the foot and the lip, never on the face Klyop climbs, and only small ones inward.
        if (ring > 0 && ring < rings - 2 && !frontFace) spread += (hash(i, ring + ledge.x) - .3) * (trail ? .06 : .13);
        const [x, z] = ledgePoint(ledge, side + (ds / len) * spread, forward + (df / len) * spread);
        const bottom = Math.min(top - .34, land.heightAt(x, z) - .28);
        const y = ring === 0 ? bottom : ring === rings - 1 ? top : ring === rings - 2 ? top - .06 - wear * .02
          : bottom + (top - bottom) * [0, .30, .55, .76][ring] + (hash(i + 7, ring) - .5) * .06;
        positions.push(x, y, z);
        colors.push(...tint.copy(BANDS[Math.min(ring, BANDS.length - 1)])
          .multiplyScalar(.82 + hash(i + ledge.z, ring) * .36).toArray());
      }
    }
    for (let ring = 0; ring < rings - 1; ring++) {
      for (let i = 0; i < count; i++) {
        const a = count * ring + i, b = count * ring + (i + 1) % count;
        faces.push(a, b, a + count, b, b + count, a + count);
      }
    }
    // The crown has its own vertices (colour and flat light stop at the edge), with a middle ring for mottling.
    const crown = count * rings, paint = keepInner ? TRODDEN : TURF;
    const midTop = shape.reduce((s, p) => s + p[2], 0) / shape.length;
    for (const [ring, pull] of [0, .45].entries()) {
      for (const [i, [side, forward, top]] of outline.entries()) {
        const [x, z] = ledgePoint(ledge, side + (midSide - side) * pull, forward + (midFwd - forward) * pull);
        positions.push(x, top + (midTop - top) * pull, z);
        colors.push(...tint.copy(paint).multiplyScalar(.78 + hash(i + ring * 31, ledge.x) * .44).toArray());
      }
    }
    for (let i = 0; i < count; i++) {
      const n = (i + 1) % count;
      faces.push(crown + i, crown + n, crown + count + i, crown + n, crown + count + n, crown + count + i);
    }
    const [cx, cz] = ledgePoint(ledge, midSide, midFwd), centre = crown + count * 2;
    positions.push(cx, midTop, cz);
    colors.push(...paint.toArray());
    for (let i = 0; i < count; i++) faces.push(crown + count + i, crown + count + (i + 1) % count, centre);
    const uvs = [];
    for (let i = 0; i < positions.length; i += 3) {
      uvs.push(positions[i] * .9 + positions[i + 1] * .35, positions[i + 2] * .9 + positions[i + 1] * .8);
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    geometry.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(faces);
    geometry.computeVertexNormals();
    const shelf = new T.Mesh(geometry, material);
    shelf.name = name;
    if (beam) {
      const [bx, bz] = ledgePoint(ledge, 0, .055);
      const log = new T.Mesh(new T.CylinderGeometry(.075, .08, ledge.width - .22, 8), lip);
      log.position.set(bx, ledge.y - .072, bz);
      log.rotation.order = "YXZ";
      log.rotation.set(0, ledge.yaw, Math.PI / 2);
      shelf.add(log);
    }
    scene.add(reflectInWater(shelf));
    // Grass along the crown edge, clear of the front lip.
    for (const [i, [side, forward, top]] of outline.entries()) {
      if (forward <= .2 || (keepInner && side <= midSide)) continue;
      const next = outline[(i + 1) % count];
      for (const t of [0, .5]) {
        const s = side + (next[0] - side) * t, f = forward + (next[1] - forward) * t;
        const inset = .07 + hash(i + t, 3) * .07, len = Math.hypot(s - midSide, f - midFwd) || 1;
        const [x, z] = ledgePoint(ledge, s - (s - midSide) / len * inset, f - (f - midFwd) / len * inset);
        tufts.push([x, top + (next[2] - top) * t - .02, z]);
      }
    }
  }
  for (const ledge of land.day.ledges) {
    const half = ledge.width / 2;
    const cut = ledge.chamfer, end = ledge.length;
    const crown = [[-half + cut, 0], [-half, cut], [-half, end - cut], [-half + cut, end],
      [half - cut, end], [half, end - cut], [half, cut], [half - cut, 0]];
    bank(ledge, ledge.id, crown.map(([side, forward]) => [side, forward, ledge.y]), { beam: true });
    const ramp = ledge.ramp;
    if (ramp) {
      const { inner, outer, from, flat, to, y } = ramp;
      bank(ledge, "Radio bank slope", [[inner, from, y], [inner, flat, ledge.y],
        [outer, flat, ledge.y], [outer, from, y]], { keepInner: true });
      bank(ledge, "Radio bank turn", [[inner, flat, ledge.y], [inner, to, ledge.y],
        [outer, to, ledge.y], [outer, flat, ledge.y]], { keepInner: true });
    }
  }
  const grass = new T.InstancedMesh(tuftGeometry(), groundMist(new T.MeshStandardMaterial({
    vertexColors: true, roughness: .93, side: T.DoubleSide,
  })), tufts.length);
  grass.name = "LedgeGrass";
  const dummy = new T.Object3D();
  tufts.forEach(([x, y, z], i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, hash(i, 1) * Math.PI * 2, 0);
    dummy.scale.set(.17 + hash(i, 2) * .08, .14 + hash(i, 4) * .14, .17 + hash(i, 2) * .08);
    dummy.updateMatrix();
    grass.setMatrixAt(i, dummy.matrix);
    grass.setColorAt(i, TUFTS[Math.floor(hash(i, 5) * TUFTS.length)]);
  });
  scene.add(grass);
  const { takeoff, landing } = land.day.jump;
  const points = [], faces = [];
  const sides = 5;
  for (const [x, z] of [takeoff, landing]) {
    for (const offset of [-.67, .67]) {
      const y = land.heightAt(x, z + offset);
      if (y <= WATER) continue;
      const base = points.length / 3;
      const leanX = Math.sin(x * 1.9 + offset) * .018;
      const leanZ = Math.cos(z * 1.3 + offset) * .015;
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        points.push(x + Math.cos(a) * .036, y - .08, z + offset + Math.sin(a) * .036);
      }
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        points.push(x + leanX + Math.cos(a) * .023, y + .28, z + offset + leanZ + Math.sin(a) * .023);
      }
      points.push(x + leanX, y + .31, z + offset + leanZ);
      const top = base + sides * 2;
      for (let i = 0; i < sides; i++) {
        const n = (i + 1) % sides;
        faces.push(base + i, base + sides + i, base + n, base + n, base + sides + i, base + sides + n);
        faces.push(base + sides + i, top, base + sides + n);
      }
    }
  }
  const posts = new T.BufferGeometry();
  posts.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  posts.setIndex(faces);
  posts.computeVertexNormals();
  const marker = new T.Mesh(posts, wood);
  marker.name = "ReedCutMarkers";
  scene.add(marker);
}
