// The player's own Bloxity avatar, sitting in the cockpit. It is rebuilt when the look changes.
import * as bloxity from '../bloxity.js'
import { buildDefaultCharacter, loadBaseCharacter } from '../avatar/character.js'
import { applyProportions, attachEquippedAccessories } from '../avatar/loader.js'
import { makeAnimator } from '../avatar/animator.js'
import { ClipPlayer } from '../avatar/clip.js'
import { PlayerRig, PoseBuffer } from '../avatar/rig.js'
import { Group } from 'three'

export const PILOT_SCALE = 1.7 // chunky on purpose: the head has to read from the chase camera
const SEATED = {
  LegL1: { x: -1.5 }, LegR1: { x: -1.5 }, LegL2: { x: 1.2 }, LegR2: { x: 1.2 },
  ArmL1: { x: -0.75, z: -0.14 }, ArmR1: { x: -0.75, z: 0.14 }, ArmL2: { x: -0.5 }, ArmR2: { x: -0.5 },
}

// { group: what sits in the cockpit, character, animator: for walking, sit(): back into the seat }
function seat(character) {
  const rig = new PlayerRig(character) // both while still in its bind pose
  const emote = new ClipPlayer(character)
  const walk = new ClipPlayer(character)
  const animator = makeAnimator(character)
  const pose = new PoseBuffer()
  pose.applyDefinition(SEATED)
  const g = new Group()
  const sit = () => {
    animator.dispose()
    rig.applyPose(pose)
    g.add(character)
  }
  sit()
  g.rotation.y = Math.PI // the rig faces +Z, the jet -Z
  g.scale.setScalar(PILOT_SCALE)
  g.position.set(0, 1.5 - 0.675 * PILOT_SCALE, -3)
  return { group: g, character, animator, sit, emote, walk }
}

// onReady(pilot) runs with the stand-in at once, then with every finished look.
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
    const pilot = seat(next)
    onReady(pilot)
    if (signedIn) pilot.walk.play(await bloxity.getWalk())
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
