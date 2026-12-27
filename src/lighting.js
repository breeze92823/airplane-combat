// The sky dome, one sun, a sky fill, fog in the horizon colour, and the sky baked into an environment
// map for the shiny materials. The one shadow map covers only the surroundings of the own jet.
import { BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import { FOG, SEA, SHADOW, SKY } from './config.js'

const RADIUS = 500

export function createLighting(scene, renderer) {
  const el = (SKY.sunElevation * Math.PI) / 180
  const az = (SKY.sunAzimuth * Math.PI) / 180
  const dir = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))

  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: {
      top: { value: new Color(SKY.zenith) },
      bottom: { value: new Color(SKY.horizon) },
      sunDir: { value: dir },
      sunColor: { value: new Color(SKY.sunColor) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top, bottom, sunDir, sunColor;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = mix(bottom, top, smoothstep(0.0, 0.6, d.y));
        float s = max(dot(d, sunDir), 0.0);
        col += sunColor * (pow(s, 1400.0) * 5.0 + pow(s, 28.0) * 0.22);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const sky = new Mesh(new SphereGeometry(RADIUS, 32, 20), material)
  sky.renderOrder = -10
  sky.frustumCulled = false
  scene.add(sky)
  scene.fog = new Fog(SKY.horizon, FOG.near, FOG.far)

  const hemi = new HemisphereLight(SKY.hemiSky, SKY.hemiGround, SKY.hemiIntensity)
  const sun = new DirectionalLight(SKY.sunColor, SKY.sunIntensity)
  sun.position.copy(dir)
  scene.add(hemi, sun, sun.target)
  sun.shadow.mapSize.set(SHADOW.size, SHADOW.size)
  sun.shadow.bias = SHADOW.bias
  sun.shadow.normalBias = SHADOW.normalBias
  Object.assign(sun.shadow.camera, { left: -SHADOW.reach, right: SHADOW.reach, top: SHADOW.reach, bottom: -SHADOW.reach, near: 10, far: SHADOW.above + SHADOW.below })

  // Mirrored at full strength the deep blue of the sky and sea would turn every grey navy.
  const pale = new Color(SKY.horizon).multiplyScalar(0.8)
  const bake = new Scene()
  bake.add(new Mesh(sky.geometry, material))
  // Below the horizon the shiny things mirror the sea.
  const below = new MeshBasicMaterial({ color: new Color(SEA.deep).lerp(new Color('#8fa3ad'), 0.6).multiplyScalar(0.6), side: BackSide, fog: false })
  bake.add(new Mesh(new SphereGeometry(RADIUS * 0.98, 24, 8, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48), below))
  let baked = null
  function mirror() {
    material.uniforms.top.value.lerp(pale, 0.55)
    const pmrem = new PMREMGenerator(renderer)
    baked?.dispose()
    baked = pmrem.fromScene(bake, 0, 1, RADIUS * 2)
    pmrem.dispose()
    material.uniforms.top.value.set(SKY.zenith)
    return baked.texture
  }
  scene.environment = mirror()
  scene.environmentIntensity = SKY.envIntensity

  return {
    // SKY, SEA and FOG have changed (moods.js). Returns the new environment.
    repaint() {
      material.uniforms.top.value.set(SKY.zenith)
      material.uniforms.bottom.value.set(SKY.horizon)
      material.uniforms.sunColor.value.set(SKY.sunColor)
      scene.fog.color.set(SKY.horizon)
      scene.fog.near = FOG.near
      scene.fog.far = FOG.far
      hemi.color.set(SKY.hemiSky)
      hemi.groundColor.set(SKY.hemiGround)
      hemi.intensity = SKY.hemiIntensity
      sun.color.set(SKY.sunColor)
      sun.intensity = SKY.sunIntensity
      pale.set(SKY.horizon).multiplyScalar(0.8)
      below.color.copy(new Color(SEA.deep).lerp(new Color('#8fa3ad'), 0.6).multiplyScalar(0.6))
      return (scene.environment = mirror())
    },
    environment: scene.environment,
    // After the graphics chip was reset. Returns the new environment.
    restore: () => (scene.environment = mirror()),
    sun: dir, // towards it
    setShadows(on) {
      sun.castShadow = on
    },
    // focus: the own jet, what the shadow map follows.
    update(camera, focus) {
      sky.position.copy(camera.position)
      sun.target.position.copy(focus)
      sun.position.copy(dir).multiplyScalar(SHADOW.above).add(focus)
    },
  }
}
