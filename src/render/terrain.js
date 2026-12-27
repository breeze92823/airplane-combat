// The land on screen: chunks in three levels of detail, one material that mixes sand, grass, layered
// rock and ash by height and slope, with the sunlight baked in (terrainMesh.js).
import { BatchedMesh, Color, Matrix4, MeshLambertMaterial } from 'three'
import { TERRAIN } from '../config.js'
import { createGroundMap } from './groundMap.js'
import { bakeLight, buildChunks } from './terrainMesh.js'

const rgb = (hex) => { const c = new Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})` }

// Shared by the land and the loose rocks. `rich`: also bends the light with the texture (High, Ultra).
const SURFACE = /* glsl */ `
uniform sampler2D ground;
varying vec3 vAt, vFace;
vec4 bump; // what the surface is made of here, kept for its relief
// Rock seen from the side: the texture stands upright, on the side the face looks at.
vec4 side(vec3 p, vec3 n, float k) {
  return texture2D(ground, (abs(n.x) > abs(n.z) ? p.zy : p.xy) * k);
}
#ifdef RICH
vec3 relief(vec3 n, float height, float strength) {
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec3 a = cross(py, n), b = cross(n, px);
  float det = dot(px, a);
  vec3 slope = sign(det) * (dFdx(height) * a + dFdy(height) * b);
  return normalize(abs(det) * n - strength * slope);
}
#endif
`
const VERTEX = (s) => s
  .replace('void main() {', 'varying vec3 vAt, vFace;\n#ifdef LIT\nattribute vec4 light;\nvarying vec3 vLight;\n#endif\nvoid main() {')
  .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;\nvFace = normal;\n#ifdef LIT\nvLight = light.rgb;\n#endif')
// Loose detail fades out with distance: far off only the large shapes and colours are left.
const FADE = 'float close = 1.0 - smoothstep(250.0, 1100.0, vFogDepth);'
const BUMP = `#include <normal_fragment_maps>
#ifdef RICH
if (vFogDepth < 420.0) normal = relief(normal, bump.x, bump.y * (1.0 - smoothstep(180.0, 420.0, vFogDepth)));
#endif`

// g: the colours of the ground (moods.js).
function landMaterial(ground, rich, g, id) {
  const m = new MeshLambertMaterial()
  m.customProgramCacheKey = () => `land ${id}`
  m.defines = { LIT: '', ...(rich && { RICH: '' }) }
  m.onBeforeCompile = (shader) => {
    shader.uniforms.ground = ground
    shader.vertexShader = VERTEX(shader.vertexShader)
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${SURFACE}varying vec3 vLight;\nvoid main() {`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec3 n0 = normalize(vFace);
        ${FADE}
        vec4 near = texture2D(ground, vAt.xz / 17.0);
        vec4 wide = texture2D(ground, vAt.xz / 610.0);
        vec4 mid = texture2D(ground, vAt.xz / 97.0);
        vec4 wall = side(vAt, n0, 1.0 / 46.0);
        float patchy = wide.a - 0.5, spots = mid.a - 0.5;

        // How much of each surface.
        float steep = 1.0 - n0.y;
        float rock = smoothstep(${(0.23 + (g.hold ?? 0)).toFixed(2)}, ${(0.36 + (g.hold ?? 0) * 1.2).toFixed(2)}, steep + spots * 0.14 + (wall.b - 0.5) * 0.10);
        float sand = 1.0 - smoothstep(4.5, 8.5, vAt.y + spots * 6.0);
        float ash = smoothstep(0.3, 0.7, vLight.z + spots * 0.7);
        rock *= 1.0 - sand * 0.7;

        // Grass: fresh and dry patches, darker up high.
        vec3 grass = mix(${rgb(g.grass[0])}, ${rgb(g.grass[1])}, clamp(0.5 + patchy * 2.6 + spots, 0.0, 1.0));
        grass = mix(grass, ${rgb(g.grass[2])}, smoothstep(0.10, 0.34, spots - patchy * 0.6) * 0.55);
        grass = mix(grass, ${rgb(g.grass[3])}, smoothstep(70.0, 190.0, vAt.y));
        grass *= 1.0 + (near.g - 0.5) * 0.75 * close;
        // Rock: layers of different stone, a little warped.
        float bed = vAt.y * 0.046 + wide.a * 1.3 + mid.a * 0.16;
        float band = abs(fract(bed) - 0.5) * 2.0, thin = abs(fract(bed * 3.3 + wall.a * 0.12) - 0.5) * 2.0;
        vec3 stone = mix(${rgb(g.stone[0])}, ${rgb(g.stone[1])}, smoothstep(0.2, 0.8, band));
        stone = mix(stone, ${rgb(g.stone[2])}, smoothstep(0.6, 0.95, thin) * 0.32);
        stone = mix(stone, ${rgb(g.stone[3])}, clamp(0.25 + patchy * 1.6, 0.0, 0.5));
        stone *= 1.0 + (wall.b - 0.5) * (0.42 + 0.3 * close);
        // The volcano: ash on the slopes, dark basalt in the gullies, burnt red near the rim.
        vec3 cinder = mix(${rgb('#7d6670')}, ${rgb('#4c3c4a')}, clamp(0.5 + spots * 2.0 + (wall.b - 0.5) * 1.4, 0.0, 1.0));
        cinder = mix(cinder, ${rgb('#8a4a3c')}, smoothstep(330.0, 470.0, vAt.y + patchy * 160.0) * 0.6);
        cinder *= 1.0 + (wall.b - 0.5) * 0.6;
        vec3 beach = mix(${rgb(g.beach[0])}, ${rgb(g.beach[1])}, smoothstep(3.0, -1.5, vAt.y)) * (1.0 + (near.r - 0.5) * 0.3 * close);

        vec3 land = mix(grass, beach, sand);
        land = mix(land, stone, rock);
        land = mix(land, cinder, ash);
        diffuseColor.rgb = land;
        bump = vec4(mix(mix(near.g, near.r * 0.4, sand), wall.b * 1.5, max(rock, ash)), 0.32, 0.0, 0.0);`)
      .replace('#include <normal_fragment_maps>', BUMP)
      // The baked light: sun on the direct part, open sky on the rest.
      .replace('#include <aomap_fragment>', /* glsl */ `
        reflectedLight.directDiffuse *= vLight.x;
        reflectedLight.indirectDiffuse *= vLight.y * mix(vec3(0.80, 0.88, 1.06), vec3(1.0), vLight.x);`)
  }
  return m
}

// Arches and sea stacks: their own colours with the same rock on them.
export function rockMaterial(ground, rich) {
  const m = new MeshLambertMaterial({ vertexColors: true })
  if (rich) m.defines = { RICH: '' }
  m.onBeforeCompile = (shader) => {
    shader.uniforms.ground = ground
    shader.vertexShader = VERTEX(shader.vertexShader)
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${SURFACE}void main() {`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        ${FADE}
        vec4 wall = side(vAt, normalize(vFace), 1.0 / 38.0);
        float thin = abs(fract(vAt.y * 0.09 + wall.a * 0.8) - 0.5) * 2.0;
        diffuseColor.rgb *= (1.0 + (wall.b - 0.5) * (0.45 + 0.3 * close)) * (0.86 + 0.2 * smoothstep(0.3, 0.8, thin));
        diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(-1.0, 5.0, vAt.y)); // wet at the foot
        bump = vec4(wall.b * 1.5, 0.32, 0.0, 0.0);`)
      .replace('#include <normal_fragment_maps>', BUMP)
  }
  return m
}

// rich: whether this device gets the relief. sun: direction towards it.
export function createTerrain(scene, map, sun, rich, colors) {
  const ground = { value: createGroundMap(rich ? TERRAIN.texture : TERRAIN.texture / 2) }
  const light = bakeLight(map.grid, sun, map.islands.find((i) => i.kind === 'volcano'))
  const material = landMaterial(ground, rich, colors, map.id)
  const chunks = buildChunks(map.grid, light)
  // All chunks in one draw call, each still skipped on its own when it is out of sight.
  let points = 0
  let corners = 0
  for (const c of chunks) for (const g of c.geometries) {
    points += g.attributes.position.count
    corners += g.index.count
  }
  const mesh = new BatchedMesh(chunks.length, points, corners, material)
  mesh.sortObjects = false
  mesh.matrixAutoUpdate = false
  const still = new Matrix4()
  for (const c of chunks) {
    c.ids = c.geometries.map((g) => mesh.addGeometry(g))
    c.level = 2
    c.instance = mesh.addInstance(c.ids[2])
    mesh.setMatrixAt(c.instance, still)
    c.geometries = null // copied into the batch
  }
  scene.add(mesh)
  return {
    dispose: () => ground.value.dispose(),
    rock: rockMaterial(ground, rich),
    light,
    // k: 1 = the distances of config.js, less on lighter presets.
    update(camera, k) {
      const { x, y, z } = camera.position
      for (const c of chunks) {
        const dx = Math.max(0, Math.abs(x - c.x) - 200), dz = Math.max(0, Math.abs(z - c.z) - 200), dy = Math.max(0, y - c.y1)
        const d = Math.sqrt(dx * dx + dz * dz + dy * dy) / k
        // A little further out than in, so a chunk at the edge does not flip back and forth.
        let level = c.level
        while (level < 2 && d > TERRAIN.lod[level] * 1.08) level++
        while (level > 0 && d < TERRAIN.lod[level - 1]) level--
        if (level === c.level) continue
        c.level = level
        mesh.setGeometryIdAt(c.instance, c.ids[level])
      }
    },
  }
}
