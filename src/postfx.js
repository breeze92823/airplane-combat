// The picture on High and Ultra: the scene into an HDR target, then a chain of small targets for the
// glow, then one last pass that puts everything together. Lighter presets draw straight to the screen.
// `last` is the finished scene of the frame before, at half size, with the distance in its alpha: the
// sea looks up its reflections there.
import { AdditiveBlending, DepthTexture, HalfFloatType, LinearFilter, Matrix4, NearestFilter, ShaderMaterial, UnsignedIntType, Vector2, WebGLRenderTarget } from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { BLOOM } from './config.js'

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`
const pass = (uniforms, fragmentShader, more) => new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...more })
const LEVELS = 5

export function createPostFx(renderer, scene, camera) {
  let on = false
  let main = null // the scene, HDR, with depth
  let half = null // `last`
  let chain = [] // glow, each half as large as the one before
  const size = new Vector2()
  const quad = new FullScreenQuad()
  const last = { color: { value: null }, matrix: { value: new Matrix4() }, on: { value: 0 } }

  const keep = pass({ picture: { value: null }, depth: { value: null }, near: { value: 1 }, far: { value: 1 } }, /* glsl */ `
    uniform sampler2D picture, depth;
    uniform float near, far;
    varying vec2 vUv;
    void main() {
      float z = texture2D(depth, vUv).r;
      gl_FragColor = vec4(texture2D(picture, vUv).rgb, z >= 1.0 ? 60000.0 : near * far / (far - z * (far - near)));
    }`)
  // Down: 13 samples in overlapping boxes, so small bright things do not flicker.
  const down = pass({ picture: { value: null }, texel: { value: new Vector2() }, threshold: { value: 0 } }, /* glsl */ `
    uniform sampler2D picture;
    uniform vec2 texel;
    uniform float threshold;
    varying vec2 vUv;
    vec3 at(float x, float y) { return texture2D(picture, vUv + texel * vec2(x, y)).rgb; }
    void main() {
      vec3 c = at(0.0, 0.0) * 0.125 + (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) * 0.125;
      c += (at(-2.0, 0.0) + at(2.0, 0.0) + at(0.0, -2.0) + at(0.0, 2.0)) * 0.0625 + (at(-2.0, -2.0) + at(2.0, -2.0) + at(-2.0, 2.0) + at(2.0, 2.0)) * 0.03125;
      if (threshold > 0.0) {
        c = min(c, vec3(12.0));
        float bright = max(c.r, max(c.g, c.b));
        c *= smoothstep(threshold * 0.75, threshold * 1.25, bright);
      }
      gl_FragColor = vec4(c, 1.0);
    }`)
  const up = pass({ picture: { value: null }, texel: { value: new Vector2() }, strength: { value: 1 } }, /* glsl */ `
    uniform sampler2D picture;
    uniform vec2 texel;
    uniform float strength;
    varying vec2 vUv;
    vec3 at(float x, float y) { return texture2D(picture, vUv + texel * vec2(x, y)).rgb; }
    void main() {
      vec3 c = at(0.0, 0.0) * 4.0 + (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) * 2.0 + at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0);
      gl_FragColor = vec4(c / 16.0 * strength, 1.0);
    }`, { blending: AdditiveBlending, transparent: true })
  const finish = pass({ picture: { value: null }, glow: { value: null }, glowStrength: { value: BLOOM.strength } }, /* glsl */ `
    uniform sampler2D picture, glow;
    uniform float glowStrength;
    varying vec2 vUv;
    #include <common>
    void main() {
      vec3 c = texture2D(picture, vUv).rgb + texture2D(glow, vUv).rgb * glowStrength;
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`, { toneMapped: true })

  function drop() {
    for (const t of [main, half, ...chain]) t?.dispose()
    main?.depthTexture.dispose()
    main = half = null
    chain = []
  }
  function build(samples) {
    drop()
    renderer.getDrawingBufferSize(size)
    const w = Math.max(2, size.x), h = Math.max(2, size.y)
    main = new WebGLRenderTarget(w, h, { type: HalfFloatType, samples, depthTexture: new DepthTexture(w, h, UnsignedIntType) })
    half = new WebGLRenderTarget(w >> 1, h >> 1, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter })
    for (let i = 1; i <= LEVELS; i++) chain.push(new WebGLRenderTarget(Math.max(2, w >> i), Math.max(2, h >> i), { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }))
    last.color.value = half.texture
    last.on.value = 0 // nothing in it yet
  }
  let samples = 0
  function draw(material, target) {
    quad.material = material
    renderer.setRenderTarget(target)
    quad.render(renderer)
  }

  return {
    last,
    // preset: a graphicsPreset() result (bloom + antialias decide the setup).
    configure(preset) {
      on = !!preset.bloom
      samples = preset.antialias ? 4 : 0
      last.on.value = 0
      if (on) build(samples)
      else drop()
    },
    setSize() {
      if (!on) return
      renderer.getDrawingBufferSize(size)
      if (main.width !== size.x || main.height !== size.y) build(samples)
    },
    render() {
      if (!on) return renderer.render(scene, camera)
      const auto = renderer.autoClear
      renderer.setRenderTarget(main)
      renderer.render(scene, camera)
      renderer.autoClear = false
      renderer.shadowMap.autoUpdate = false

      keep.uniforms.picture.value = main.texture
      keep.uniforms.depth.value = main.depthTexture
      keep.uniforms.near.value = camera.near
      keep.uniforms.far.value = camera.far
      draw(keep, half)
      last.matrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      last.on.value = 1

      let from = main
      for (let i = 0; i < LEVELS; i++) {
        down.uniforms.picture.value = from.texture
        down.uniforms.texel.value.set(1 / from.width, 1 / from.height)
        down.uniforms.threshold.value = i ? 0 : BLOOM.threshold
        draw(down, chain[i])
        from = chain[i]
      }
      for (let i = LEVELS - 1; i > 0; i--) {
        up.uniforms.picture.value = chain[i].texture
        up.uniforms.texel.value.set(1 / chain[i].width, 1 / chain[i].height)
        up.uniforms.strength.value = BLOOM.spread
        draw(up, chain[i - 1])
      }
      finish.uniforms.picture.value = main.texture
      finish.uniforms.glow.value = chain[0].texture
      draw(finish, null)
      renderer.autoClear = auto
      renderer.shadowMap.autoUpdate = true
    },
  }
}
