// The picture on High and Ultra: the scene into an HDR target, then a chain of small targets for the
// glow, then one last pass that puts everything together. Lighter presets draw straight to the screen.
// `last` is the finished scene of the frame before, at half size, with the distance in its alpha: the
// sea looks up its reflections there.
import { AdditiveBlending, Color, DepthTexture, HalfFloatType, LinearFilter, Matrix4, NearestFilter, ShaderMaterial, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget } from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { BLOOM, LENS, RAYS, SKY } from './config.js'

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`
const pass = (uniforms, fragmentShader, more) => new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...more })
const LEVELS = 5

// sun: direction towards it.
export function createPostFx(renderer, scene, camera, sun) {
  let clouds = null // render/clouds.js, drawn first
  let shafts = null // the sun shafts' target
  let sides = [] // two targets for the streak
  const at = new Vector3()
  const looking = new Vector3()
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
  // Sun shafts: from every point towards the sun, how much open sky lies on the way.
  const rays = pass({ frame: { value: null }, cloud: { value: null }, sunAt: { value: new Vector2() }, aspect: { value: 1 } }, /* glsl */ `
    uniform sampler2D frame, cloud;
    uniform vec2 sunAt;
    uniform float aspect;
    varying vec2 vUv;
    void main() {
      vec2 step_ = (sunAt - vUv) / ${RAYS.samples.toFixed(1)};
      float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec2 uv = vUv + step_ * j;
      float sum = 0.0, weight = 1.0;
      for (int i = 0; i < ${RAYS.samples}; i++) {
        vec2 in_ = step(vec2(0.0), uv) * step(uv, vec2(1.0));
        float open = in_.x * in_.y * step(50000.0, texture2D(frame, uv).a) * (1.0 - texture2D(cloud, uv).a);
        vec2 d = (uv - sunAt) * vec2(aspect, 1.0);
        sum += open * exp(-dot(d, d) * 5.0) * weight;
        weight *= 0.965;
        uv += step_;
      }
      vec2 d = (vUv - sunAt) * vec2(aspect, 1.0);
      gl_FragColor = vec4(vec3(sum / ${RAYS.samples.toFixed(1)} * exp(-length(d) * 1.1)), 1.0);
    }`)
  // The streak of a wide-screen lens: bright spots drawn out sideways, in two rounds.
  const smear = pass({ picture: { value: null }, step_: { value: 0 } }, /* glsl */ `
    uniform sampler2D picture;
    uniform float step_;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(picture, vUv).rgb;
      float sum = 1.0, k = 1.0;
      for (int i = 1; i <= 6; i++) {
        k *= 0.82;
        float x = float(i) * step_;
        c += (texture2D(picture, vUv + vec2(x, 0.0)).rgb + texture2D(picture, vUv - vec2(x, 0.0)).rgb) * k;
        sum += 2.0 * k;
      }
      gl_FragColor = vec4(c / sum, 1.0);
    }`)
  const finish = pass({
    picture: { value: null }, glow: { value: null }, rays: { value: null }, streak: { value: null }, frame: { value: null }, cloud: { value: null },
    glowStrength: { value: BLOOM.strength }, raysStrength: { value: 0 }, streakStrength: { value: LENS.streak }, sunColor: { value: new Color(SKY.sunColor) },
    sunAt: { value: new Vector3() }, aspect: { value: 1 }, haze: { value: new Vector4() }, time: { value: 0 },
  }, /* glsl */ `
    uniform sampler2D picture, glow, rays, streak;
    uniform float glowStrength, raysStrength, streakStrength, aspect, time;
    uniform vec3 sunColor, sunAt; // sunAt: place on screen, how much it is in view
    uniform vec4 haze; // the own jet's exhaust: place, size, strength
    varying vec2 vUv;
    varying float vSun;
    #include <common>
    // One reflection inside the lens: a soft disc with a brighter rim.
    float ghost(vec2 at, float size) {
      float d = length((vUv - at) * vec2(aspect, 1.0)) / size;
      return smoothstep(1.0, 0.86, d) * (0.35 + 0.65 * smoothstep(0.4, 1.0, d));
    }
    void main() {
      vec2 uv = vUv;
      if (haze.w > 0.0) {
        // Hot air bends the light behind the engines.
        vec2 d = (vUv - haze.xy) * vec2(aspect, 1.0) / haze.z;
        uv += haze.w * exp(-dot(d, d) * 2.2) * vec2(sin(vUv.y * 260.0 + time * 31.0), cos(vUv.x * 210.0 + time * 27.0)) * 0.0007;
      }
      vec3 c = texture2D(picture, uv).rgb + texture2D(glow, vUv).rgb * glowStrength;
      c += texture2D(streak, vUv).rgb * vec3(0.55, 0.78, 1.25) * streakStrength;
      if (raysStrength > 0.0) c += sunColor * texture2D(rays, vUv).r * raysStrength;
      if (vSun > 0.01) {
        vec2 axis = vec2(0.5) - sunAt.xy;
        c += vSun * ${LENS.flare.toFixed(2)} * (
          vec3(0.35, 0.65, 1.0) * ghost(sunAt.xy + axis * 0.55, 0.045) + vec3(1.0, 0.6, 0.3) * ghost(sunAt.xy + axis * 1.32, 0.085)
          + vec3(0.4, 1.0, 0.65) * ghost(sunAt.xy + axis * 1.62, 0.032) + vec3(0.55, 0.55, 1.0) * ghost(sunAt.xy + axis * 2.05, 0.15) * 0.5);
        vec2 d = (vUv - sunAt.xy) * vec2(aspect, 1.0);
        c += vSun * vec3(0.6, 0.8, 1.2) * exp(-abs(d.y) * 150.0) * exp(-abs(d.x) * 2.4) * 0.35;
      }
      // Darker towards the corners.
      vec2 v = vUv - 0.5;
      c *= 1.0 - dot(v, v) * ${LENS.vignette.toFixed(2)};
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      // Colour: a little more contrast and life, cooler shadows, warmer lights.
      vec3 g = gl_FragColor.rgb;
      float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
      g = mix(vec3(l), g, 1.07);
      g = mix(g, g * g * (3.0 - 2.0 * g), 0.12);
      g *= mix(vec3(0.97, 1.0, 1.05), vec3(1.025, 1.0, 0.975), smoothstep(0.0, 0.6, l));
      gl_FragColor.rgb = clamp(g, 0.0, 1.0);
      #include <colorspace_fragment>
      // Hides the steps in wide, smooth skies.
      gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
    }`, {
    toneMapped: true,
    // Whether the sun can be seen is asked once per corner, not for every pixel.
    vertexShader: /* glsl */ `
      uniform sampler2D frame, cloud;
      uniform vec3 sunAt;
      varying vec2 vUv;
      varying float vSun;
      void main() {
        vUv = uv;
        vSun = 0.0;
        if (sunAt.z > 0.0) {
          for (int i = 0; i < 5; i++) {
            vec2 p = sunAt.xy + vec2(i == 1 ? 0.006 : i == 2 ? -0.006 : 0.0, i == 3 ? 0.008 : i == 4 ? -0.008 : 0.0);
            vec2 in_ = step(vec2(0.0), p) * step(p, vec2(1.0));
            vSun += in_.x * in_.y * step(50000.0, textureLod(frame, p, 0.0).a) * (1.0 - textureLod(cloud, p, 0.0).a) * 0.2;
          }
          vSun *= sunAt.z;
        }
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
  })

  function drop() {
    for (const t of [main, half, shafts, ...sides, ...chain]) t?.dispose()
    main?.depthTexture.dispose()
    main = half = shafts = null
    sides = []
    chain = []
  }
  function build(samples) {
    drop()
    renderer.getDrawingBufferSize(size)
    const w = Math.max(2, size.x), h = Math.max(2, size.y)
    main = new WebGLRenderTarget(w, h, { type: HalfFloatType, samples, depthTexture: new DepthTexture(w, h, UnsignedIntType) })
    half = new WebGLRenderTarget(w >> 1, h >> 1, { type: HalfFloatType, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter })
    for (let i = 1; i <= LEVELS; i++) chain.push(new WebGLRenderTarget(Math.max(2, w >> i), Math.max(2, h >> i), { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }))
    shafts = new WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
    sides = [0, 1].map(() => new WebGLRenderTarget(Math.max(2, w >> 3), Math.max(2, h >> 3), { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }))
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
    setClouds: (c) => (clouds = c),
    setSun: () => finish.uniforms.sunColor.value.set(SKY.sunColor),
    // Heat behind the own jet. pose: as drawn; strength 0..1.
    heat(pose, strength) {
      const h = finish.uniforms.haze.value
      h.w = 0
      if (!on || strength <= 0) return
      const c = Math.cos(pose.pitch)
      at.set(pose.x + Math.sin(pose.yaw) * c * 15, pose.y - Math.sin(pose.pitch) * 15, pose.z + Math.cos(pose.yaw) * c * 15)
      const far = at.distanceTo(camera.position)
      at.project(camera)
      if (at.z < 1) h.set(at.x * 0.5 + 0.5, at.y * 0.5 + 0.5, 6.5 / (Math.max(6, far) * Math.tan((camera.fov * Math.PI) / 360) * 2), strength)
    },
    // preset: a graphicsPreset() result (bloom + antialias decide the setup).
    configure(preset) {
      on = !!preset.bloom
      clouds?.setVolumetric(on, preset.cloudSteps)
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
      clouds.prepare(camera)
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
      smear.uniforms.picture.value = chain[2].texture
      smear.uniforms.step_.value = 1.5 / sides[0].width
      draw(smear, sides[0])
      smear.uniforms.picture.value = sides[0].texture
      smear.uniforms.step_.value = 8 / sides[0].width
      draw(smear, sides[1])

      const f = finish.uniforms
      const facing = camera.getWorldDirection(looking).dot(sun)
      at.copy(camera.position).addScaledVector(sun, 1000).project(camera)
      f.sunAt.value.set(at.x * 0.5 + 0.5, at.y * 0.5 + 0.5, facing > 0.1 ? 1 : 0)
      f.aspect.value = camera.aspect
      f.time.value = (performance.now() / 1000) % 100
      f.frame.value = half.texture
      f.cloud.value = clouds.picture.value
      f.streak.value = sides[1].texture
      f.raysStrength.value = RAYS.strength * Math.min(1, Math.max(0, (facing - 0.25) / 0.35))
      if (f.raysStrength.value > 0) {
        rays.uniforms.sunAt.value.copy(f.sunAt.value)
        rays.uniforms.aspect.value = camera.aspect
        rays.uniforms.frame.value = half.texture
        rays.uniforms.cloud.value = clouds.picture.value
        draw(rays, shafts)
        f.rays.value = shafts.texture
      }
      finish.uniforms.picture.value = main.texture
      finish.uniforms.glow.value = chain[0].texture
      draw(finish, null)
      renderer.autoClear = auto
      renderer.shadowMap.autoUpdate = true
    },
  }
}
