// The player's own Bloxity avatar, sitting in the cockpit. It is rebuilt when the look changes.
import * as bloxity from '../bloxity.js'
import { buildDefaultCharacter, loadBaseCharacter } from '../avatar/character.js'
import { applyProportions, attachEquippedAccessories } from '../avatar/loader.js'
import { PlayerRig, PoseBuffer } from '../avatar/rig.js'
import { Group } from 'three'

const SCALE = 1.7 // chunky on purpose: the head has to read from the chase camera
const SEATED = {
  LegL1: { x: -1.5 }, LegR1: { x: -1.5 }, LegL2: { x: 1.2 }, LegR2: { x: 1.2 },
  ArmL1: { x: -0.75, z: -0.14 }, ArmR1: { x: -0.75, z: 0.14 }, ArmL2: { x: -0.5 }, ArmR2: { x: -0.5 },
}

function seat(character) {
  const rig = new PlayerRig(character) // while still in its bind pose
  const pose = new PoseBuffer()
  pose.applyDefinition(SEATED)
  rig.applyPose(pose)
  const g = new Group()
  g.add(character)
  g.rotation.y = Math.PI // the rig faces +Z, the jet -Z
  g.scale.setScalar(SCALE)
  g.position.set(0, 1.5 - 0.675 * SCALE, -3)
  return g
}

// onReady(group) runs with the stand-in at once, then with every finished look.
export function loadOwnPilot(onReady) {
  let generation = 0
  let character = null
  onReady(seat(buildDefaultCharacter()))

  async function load() {
    const mine = ++generation // the SDK fires twice per change; only the newest load may land
    const next = await loadBaseCharacter()
    const signedIn = !!bloxity.authState.user
    if (mine !== generation) return
    await attachEquippedAccessories(next, signedIn ? bloxity.getEquippedAvatar() : null, { skinTextureUrl: bloxity.getSkinTextureUrl() })
    if (mine !== generation) return
    applyProportions(next, signedIn ? bloxity.getProportions() : null)
    character = next
    onReady(seat(next))
  }

  let signedIn = null
  bloxity.subscribeAuth((s) => {
    if (!!s.user === signedIn) return
    signedIn = !!s.user
    load()
  })
  bloxity.onAvatarChanged(load)
  bloxity.onProportionsChanged(() => character && applyProportions(character, bloxity.getProportions()))
}
