// The sky dome, one sun, a sky fill, fog in the horizon colour, and the sky baked into an environment
// map for the few shiny materials. No shadow maps: at 4 km they cost much and show little.
import { BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import { FOG, SKY } from './config.js'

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
  scene.add(hemi, sun)

  const bake = new Scene()
  bake.add(new Mesh(sky.geometry, material))
  const pmrem = new PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(bake, 0, 1, RADIUS * 2).texture
  scene.environmentIntensity = SKY.envIntensity
  pmrem.dispose()

  return {
    update(camera) {
      sky.position.copy(camera.position)
    },
  }
}
