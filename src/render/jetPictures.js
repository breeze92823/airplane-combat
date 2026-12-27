// Pictures of the eight jets for the hangar, taken once from the real models with the game's renderer.
import { AmbientLight, DirectionalLight, NoToneMapping, PerspectiveCamera, Scene, Vector2, WebGLRenderTarget } from 'three'
import { JetView } from './jet.js'

const W = 320
const H = 180
export function takePicture(renderer, id, paint) {
  const scene = new Scene()
  const sun = new DirectionalLight('#fff4dc', 3.2)
  sun.position.set(-3, 6, -4)
  scene.add(sun, new AmbientLight('#cfe4ff', 1.6))
  const camera = new PerspectiveCamera(26, W / H, 1, 200)
  camera.position.set(-24, 15, -31)
  camera.lookAt(0, 0.4, -0.6)
  const jet = new JetView(paint, false, id)
  jet.update({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 120 }, 0, 0, { distance: 0, lod: 1e9, protect: false, ground: false })
  jet.flame.visible = false
  scene.add(jet.root)
  const target = new WebGLRenderTarget(W, H, { samples: 4 })
  const was = { target: renderer.getRenderTarget(), tone: renderer.toneMapping, size: renderer.getSize(new Vector2()), shadows: renderer.shadowMap.enabled }
  const alpha = renderer.getClearAlpha()
  const px = new Uint8Array(W * H * 4)
  try {
    renderer.toneMapping = NoToneMapping
    renderer.setClearAlpha(0)
    renderer.setRenderTarget(target)
    renderer.clear()
    renderer.render(scene, camera)
    renderer.readRenderTargetPixels(target, 0, 0, W, H, px)
  } finally {
    renderer.setRenderTarget(was.target)
    renderer.setClearAlpha(alpha)
    renderer.toneMapping = was.tone
    jet.dispose()
    target.dispose()
  }
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const g = canvas.getContext('2d')
  const img = g.createImageData(W, H)
  const curve = (v) => 255 * Math.min(1, v / 255) ** (1 / 2.2) // the target holds linear light
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = ((H - 1 - y) * W + x) * 4, b = (y * W + x) * 4
    for (let k = 0; k < 3; k++) img.data[b + k] = curve(px[a + k])
    img.data[b + 3] = px[a + 3]
  }
  g.putImageData(img, 0, 0)
  return canvas
}
