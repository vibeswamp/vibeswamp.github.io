import * as T from "./vendor/three.mjs";
import { reflectInWater } from "./water-reflection.mjs";
import { TREE_ANCHORS } from "./forest-layout.mjs";
import { MANGROVE, SHORE_TREES, shorePrototypes } from "./forest-shore.mjs";
import { WATER, mix, onSunLine, random } from "./land.mjs";
import { sunwardFogShader } from "./surface.mjs";

export const FOREST_ATLAS = "/swamp-walk/models/forest-atlas.webp";
const CELL = 6;
const DAM_TREE_SITES = [
  { from: [24, 4.7], to: [24, 8.2] },
  { from: [30.23557, -.57711], to: [34.75, 1.5] },
];
const STYLES = [
  { lean: .11, crown: .94, root: .19, bark: .062, tile: 3, boughs: 6, spread: .28 },
  { lean: -.24, crown: .84, root: .25, bark: .073, tile: 1, boughs: 6, spread: .35 },
  { lean: .13, crown: .73, root: .15, bark: .053, tile: 3, boughs: 3, spread: .21 },
];
const Y = new T.Vector3(0, 1, 0);
const X = new T.Vector3(1, 0, 0);

function prototype(kind, level) {
  const style = STYLES[kind], rng = random(1324 + kind * 258);
  const vertices = [], indices = [], uv = [], colors = [], sway = [];
  function vertex(point, u, v, tile, tint, wind) {
    const index = vertices.length / 3;
    vertices.push(...point);
    const border = .013;
    uv.push((tile % 2 + mix(border, 1 - border, u)) * .5, 1 - (Math.floor(tile / 2) + mix(border, 1 - border, v)) * .5);
    colors.push(tint, tint * (wind ? 1.04 : .99), tint * (wind ? .93 : .87));
    sway.push(wind);
    return index;
  }
  function tube(path, sizes, sides, shade = 1) {
    const positions = path.map(point => new T.Vector3(...point));
    const normal = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3(), ring = new T.Vector3();
    const origin = vertices.length / 3;
    for (let row = 0; row < positions.length; row++) {
      normal.copy(positions[Math.min(row + 1, positions.length - 1)])
        .sub(positions[Math.max(0, row - 1)]).normalize();
      a.crossVectors(normal, Math.abs(normal.y) > .85 ? X : Y).normalize();
      b.crossVectors(normal, a);
      for (let side = 0; side <= sides; side++) {
        const angle = side * Math.PI * 2 / sides;
        const radius = sizes[row] * (1 + .09 * Math.sin(angle * 3. + row * .65));
        ring.copy(positions[row]).addScaledVector(a, Math.cos(angle) * radius)
          .addScaledVector(b, Math.sin(angle) * radius);
        vertex(ring.toArray(), side / sides, 1 - row / (positions.length - 1), 0, shade * mix(.61, 1.16, row / (positions.length - 1)), 0);
        if (side && row) {
          const i = origin + row * (sides + 1) + side;
          const below = i - sides - 1;
          indices.push(below - 1, below, i - 1, below, i, i - 1);
        }
      }
    }
  }
  function card(center, width, height, angle, tilt, tile, tint, wind = 1) {
    const [x, y, z] = center;
    const sx = Math.cos(angle), sz = Math.sin(angle);
    const up = Math.sqrt(1 - tilt ** 2);
    const origin = vertices.length / 3;
    for (const [u, v] of [[0, 1], [1, 1], [0, 0], [1, 0]]) {
      const a = (u - .5) * width, b = (.5 - v) * height;
      vertex([x + sx * a - sz * b * tilt, y + b * up, z + sz * a + sx * b * tilt], u, v, tile, tint, wind);
    }
    indices.push(origin, origin + 1, origin + 2, origin + 2, origin + 1, origin + 3);
  }
  const stem = height => [style.lean * Math.max(0, height) ** 1.7 + .041 * Math.sin(height * 7), height, .065 * Math.sin(height * 3.9)];
  const y = [-.11, .06, .28, .51, .73, style.crown];
  const width = kind === 2 ? [1.62, 1.00, .70, .48, .28, .016] : [1.59, 1.00, .74, .54, .35, .052];
  const sides = level === 0 ? 6 : level === 1 ? 5 : 4;
  const rings = level === 2 ? [0, 2, 4, 5] : y.map((_, i) => i);
  tube(rings.map(i => stem(y[i])), rings.map(i => style.bark * width[i]), sides);
  const branches = Array.from({ length: style.boughs }, (_, i) => {
    const a = i * 2.4 + rng() * .8;
    const start = style.crown * (.42 + .40 * i / style.boughs);
    const base = stem(start);
    const reach = style.spread * mix(.67, 1.34, rng()) * (1 - .28 * i / style.boughs);
    const tip = [base[0] + Math.cos(a) * reach, start + .14 + rng() * .12, base[2] + Math.sin(a) * reach];
    const elbow = [mix(base[0], tip[0], .59), start + .125, mix(base[2], tip[2], .63)];
    return { base, elbow, tip, a, reach, shade: .79 + rng() * .40 };
  });
  for (const [i, { base, elbow, tip, a, reach, shade }] of branches.entries()) {
    if (level < 2 || i % 2 === 0) tube(level === 0 ? [base, elbow, tip] : [base, tip],
      level === 0 ? [style.bark * .44, style.bark * .24, .005] : [style.bark * .38, .007],
      4, .96);
    if (kind === 2) {
      if (level === 0) {
        tube([elbow, [elbow[0] + Math.cos(a + .6) * .08, elbow[1] + .10, elbow[2] + Math.sin(a + .6) * .08]],
          [style.bark * .16, .003], 3, .85);
      }
      if (level < 2 && i % 2 === 0) card([elbow[0], elbow[1] - .095, elbow[2]], .15, .24, a, .06, 2, .70);
      continue;
    }
    if (level === 2 && i % 2) continue;
    const size = .38 + reach * .48;
    card(tip, size, size * .82, a, .84, style.tile, shade);
    card([tip[0] * .86, tip[1] + .03, tip[2] * .86], size * .89, size * .73, a + 1.28, .55, style.tile, shade * .96);
    if (level === 0) {
      const crown = [mix(elbow[0], tip[0], .63), tip[1] + .105, mix(elbow[2], tip[2], .65)];
      if (i % 2 === 0) tube([elbow, crown], [style.bark * .19, .004], 4, .93);
      card(crown, size * .74, size * .64, a - .62, .71, 1, shade * 1.14);
      const droop = i % 3 === 0 ? .38 : .27;
      card([tip[0], tip[1] - droop * .36, tip[2]], .19 + reach * .24, droop, a + .7, .09, 2, shade * .73, .58);
    }
  }
  const roots = level === 0 ? 5 : level === 1 ? 3 : 2;
  for (let i = 0; i < roots; i++) {
    const angle = i * 2.39 + kind * .87, r = style.root * (.83 + .24 * Math.sin(i * 3 + kind));
    const dx = Math.cos(angle) * r, dz = Math.sin(angle) * r;
    tube([[0, .13, 0], [dx * .47, .025, dz * .42], [dx, -.21, dz]],
      [style.bark * .70, style.bark * .40, .006], level === 0 ? 4 : 3, .75);
    if (level === 0 && kind === 0 && i % 2 === 0) {
      tube([[dx * 1.15, -.14, dz * 1.15], [dx * 1.18, .036, dz * 1.12], [dx * 1.12, .062, dz * 1.05]],
        [style.bark * .21, style.bark * .17, .009], 3, .76);
    }
  }
  if (kind === 2) {
    const top = stem(style.crown);
    tube([top, [top[0] + .035, style.crown + .09, top[2] - .02]], [style.bark * .13, .003], 4, .80);
    tube([top, [top[0] - .032, style.crown + .065, top[2] + .028]], [style.bark * .11, .003], 4, .76);
  } else {
    const top = stem(style.crown - .01);
    card(top, .35, .28, .47 + kind, .73, style.tile, 1.03);
    if (level < 2) card(top, .36, .31, 2.12 + kind, .60, style.tile, .94);
  }
  const geometry = new T.BufferGeometry();
  geometry.setIndex(indices);
  for (const [name, values, size] of [["position", vertices, 3], ["uv", uv, 2], ["color", colors, 3], ["sway", sway, 1]]) {
    geometry.setAttribute(name, new T.Float32BufferAttribute(values, size));
  }
  geometry.computeVertexNormals();
  return geometry;
}

// Metres, as GLSL smoothstep edges: all gone below the first, whole beyond the second.
const NEAR = { strand: "5.0, 7.8", leaf: "1.6, 3.0" };
const HOLE = { strand: "1.0, 2.5", leaf: ".55, 1.55" };
// The edges are a comma pair, so each call is written whole: inside `a ? x : y` GLSL would read the comma as an operator.
const fade = (edges, value) => "smoothstep(" + edges + ", " + value + ")";

function forestMaterial(map, time, sight, level) {
  const material = new T.MeshLambertMaterial({
    map, color: 0xffffff, vertexColors: true, alphaTest: .40, alphaToCoverage: true, side: T.DoubleSide,
  });
  // Level changes dither only in a 2-3 m ring. In the main view foliage also clears near the camera and between the
  // camera and Klyop. Hanging strands (atlas tile 2) clear from farther away, by whole threads (not by screen dots).
  material.customProgramCacheKey = () => "forest-atlas-cell-lod-v5";
  material.onBeforeCompile = shader => {
    sunwardFogShader(shader);
    shader.uniforms.forestTime = time;
    shader.uniforms.forestLevel = { value: level };
    shader.uniforms.forestTarget = sight.target;
    shader.uniforms.forestEye = sight.eye;
    shader.uniforms.forestSight = sight.active;
    shader.vertexShader = "attribute float sway;\nuniform float forestTime, forestLevel;\nvarying vec2 forestBand;\nvarying vec3 forestWorld;\nvarying float forestSeed;\n"
      + shader.vertexShader.replace("#include <begin_vertex>", "" +
        "#include <begin_vertex>\n" +
        "vec2 root = instanceMatrix[3].xz;\n" +
        "forestSeed = fract(root.x * .371 + root.y * .733);\n" +
        "float d = length(cameraPosition.xz - root);\n" +
        "float a = 1. - smoothstep(25.5, 27.5, d);\n" +
        "float b = 1. - smoothstep(52., 55., d);\n" +
        "forestBand = forestLevel < .5 ? vec2(0., a) : forestLevel < 1.5 ? vec2(a, b) : vec2(b, 1.);\n" +
        "float gust = sin(forestTime * 1.25 + root.x * .18 + root.y * .19 + position.y * 4.5);\n" +
        "transformed.x += gust * sway * .013;\n" +
        "transformed.z += gust * sway * .007;\n" +
        "forestWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;");
    shader.fragmentShader = "uniform vec3 forestTarget, forestEye;\nuniform float forestSight;\nvarying vec2 forestBand;\nvarying vec3 forestWorld;\nvarying float forestSeed;\n"
      + shader.fragmentShader.replace("#include <alphatest_fragment>",
        "#include <alphatest_fragment>\n" +
        "float pattern = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));\n" +
        "if (forestBand.x > 0. || forestBand.y < 1.) {\n" +
        "  if (pattern < forestBand.x || pattern >= forestBand.y) discard;\n" +
        "}\n" +
        "if (forestSight > .5 && distance(cameraPosition, forestEye) < .35) {\n" +
        "  bool strand = vMapUv.x < .5 && vMapUv.y < .5;\n" +
        "  float threads = fract(sin(floor(vMapUv.x * 150.) * 12.9898 + forestSeed * 78.233) * 43758.5453);\n" +
        "  float away = distance(cameraPosition, forestWorld);\n" +
        "  bool bark = vMapUv.x < .5 && vMapUv.y > .5;\n" +
        "  float gone = bark ? 0. : 1. - (strand ? " + fade(NEAR.strand, "away") + " : " + fade(NEAR.leaf, "away") + ");\n" +
        "  vec3 seg = forestTarget - cameraPosition;\n" +
        "  float segLen = length(seg);\n" +
        "  if (segLen > .3) {\n" +
        "    vec3 dir = seg / segLen;\n" +
        "    float proj = dot(forestWorld - cameraPosition, dir);\n" +
        "    if (proj > 0. && proj < segLen - .35) {\n" +
        "      float perp = length(forestWorld - (cameraPosition + dir * proj));\n" +
        "      float hole = 1. - (strand ? " + fade(HOLE.strand, "perp") + " : " + fade(HOLE.leaf, "perp") + ");\n" +
        "      gone = max(gone, hole * .95);\n" +
        "    }\n" +
        "  }\n" +
        "  if (gone > .02 && (strand ? threads : pattern) < gone) discard;\n" +
        "}");
  };
  return material;
}

export function addForest(scene, land, atlas, shore = shorePrototypes()) {
  atlas.colorSpace = T.SRGBColorSpace;
  atlas.anisotropy = 2;
  const time = { value: 0 }, seed = random(69173);
  const sight = {
    target: { value: new T.Vector3() },
    eye: { value: new T.Vector3() },
    active: { value: 0 },
  };
  const transform = new T.Object3D();
  const tint = new T.Color();
  const anchors = TREE_ANCHORS.map(([sourceX, sourceZ, h, radius]) => {
    const moved = land.beaver?.occupied(sourceX, sourceZ, radius + .24)
      ? DAM_TREE_SITES.find(site => site.from[0] === sourceX && site.from[1] === sourceZ)
      : null;
    const [x, z] = moved?.to ?? [sourceX, sourceZ];
    const ground = land.heightAt(x, z);
    const minRim = Math.min(land.heightAt(x + .9, z), land.heightAt(x - .9, z),
      land.heightAt(x, z + .9), land.heightAt(x, z - .9));
    const y = Math.max(WATER - .60, ground - Math.max(0, ground - minRim) * .55);
    const pick = seed(), kind = pick < .105 ? 2 : y < WATER + .46 || pick < .38 ? 0 : 1;
    const yaw = seed() * 6.283, shape = mix(.90, 1.11, seed());
    const size = h * mix(.94, 1.10, seed());
    transform.position.set(x, y, z);
    transform.rotation.set(.018 * Math.sin(x), yaw, .035 * Math.sin(z));
    transform.scale.set(size * shape, size, size / shape);
    transform.updateMatrix();
    tint.setRGB(.78 + .22 * seed(), .82 + .19 * seed(), .77 + .23 * seed());
    return { sourceX, sourceZ, x, y, z, h: size, radius, kind, yaw, matrix: transform.matrix.clone(), color: tint.clone() };
  }).filter(({ x, z, radius }) => !land.beaver?.occupied(x, z, radius + .24) && !onSunLine(x, z));
  // Mangroves stand in the water on their roots (the mud under them), willows on the bank.
  if (shore) for (const [x, z, h, radius, kind] of SHORE_TREES) {
    const ground = land.heightAt(x, z);
    const y = kind === MANGROVE ? Math.max(WATER - 1.05, ground) : ground;
    const yaw = seed() * 6.283, size = h * mix(.95, 1.06, seed());
    transform.position.set(x, y, z);
    transform.rotation.set(0, yaw, .02 * Math.sin(x + z));
    transform.scale.set(size, size, size);
    transform.updateMatrix();
    tint.setRGB(.84 + .16 * seed(), .86 + .14 * seed(), .8 + .2 * seed());
    anchors.push({ sourceX: x, sourceZ: z, x, y, z, h: size, radius, kind, yaw, matrix: transform.matrix.clone(), color: tint.clone() });
  }
  const ranges = [[0, 0, 35], [1, 18, 63], [2, 44, 158]];
  const kinds = shore ? 5 : STYLES.length;
  const meshes = Array.from({ length: kinds }, (_, kind) => {
    const capacity = anchors.filter(anchor => anchor.kind === kind).length;
    return [0, 1, 2].map(level => {
      const geometry = kind < STYLES.length ? prototype(kind, level) : shore[kind][level];
      const mesh = new T.InstancedMesh(geometry, forestMaterial(atlas, time, sight, level), Math.max(1, capacity));
      mesh.name = "SwampTree-" + kind + "-" + level;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      if (capacity) mesh.setColorAt(0, tint);
      mesh.instanceColor?.setUsage(T.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      // Far trees (LOD 2, beyond 44 m) stay out of the water reflection: tiny there, and a draw call less per kind.
      scene.add(level < 2 ? reflectInWater(mesh) : mesh);
      return mesh;
    });
  });
  const batches = meshes.flat();
  let cx = Infinity, cz = Infinity, repacks = 0;
  return {
    anchors,
    stats() {
      const rows = batches.map(mesh => ({ name: mesh.name, instances: mesh.count,
        triangles: (mesh.geometry.index?.count ?? mesh.geometry.getAttribute("position").count) / 3 }));
      return { anchors: anchors.length, repacks, batches: rows, submitted: rows.reduce((sum, row) => sum + row.instances * row.triangles, 0) };
    },
    update(elapsed, eye, player = null) {
      time.value = elapsed;
      if (player) {
        sight.eye.value.copy(eye);
        sight.target.value.set(player.x, player.y + 1.05, player.z);
        sight.active.value = 1;
      } else {
        sight.active.value = 0;
      }
      const x = Math.floor(eye.x / CELL), z = Math.floor(eye.z / CELL);
      if (x === cx && z === cz) return;
      cx = x;
      cz = z;
      repacks++;
      const px = (x + .5) * CELL, pz = (z + .5) * CELL;
      for (const mesh of batches) mesh.count = 0;
      for (const anchor of anchors) {
        const d = Math.hypot(anchor.x - px, anchor.z - pz);
        const kinds = meshes[anchor.kind];
        for (const [level, minimum, maximum] of ranges) {
          if (d < minimum || d > maximum) continue;
          const mesh = kinds[level];
          mesh.setMatrixAt(mesh.count, anchor.matrix);
          mesh.setColorAt(mesh.count++, anchor.color);
        }
      }
      for (const mesh of batches) {
        // An empty batch is skipped outright, so it costs no draw call (here or in the water reflection).
        mesh.visible = mesh.count > 0;
        if (!mesh.count) continue;
        for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, mesh.count * attribute.itemSize);
          attribute.needsUpdate = true;
        }
      }
    },
  };
}
