# Jet Clash: client

Multiplayer arcade dogfighting for Bloxity. The build plan is `../FIGHTER_JET_PROMPT.md` (phases, rules, numbers); project-wide rules are in `../CLAUDE.md`. **Phase 1 is done** (flight, guns, missiles, flares, bots, one map, one jet, HUD, touch, sound); Phase 2 is next.

- **Bases update** (agreed after Phase 1, replaces the 16-player rooms of the build plan). Done: 5-player rooms, one home base each, start and respawn parked on the own runway, LAUNCH; anti-aircraft guns and base safety (`AA` in tuning.js); 2 duplicate jets per player (`WING`); money per takedown (`CASH`, shown as $; nothing to buy yet and not saved until identity exists); automatic landing (`LANDING`) and walking on the own base (`deck/`). All steps of that update are built. Ideas next: a hangar shop.
- Server: `../Jet-clash-backend` (Colyseus, see its CLAUDE.md). It decides everything; this client predicts its own jet and draws the rest.
- GitHub: `breeze92823/airplane-combat` (client) and `breeze92823/airplane-combat-backend` (server), both public. Game slug and hosting id: `airplane-combat`. Ask before pushing or deploying.
- Never any Gems/Bux code or prices. Never bind P or Enter. Escape opens the portal menu.
- three.js (no React) + Vite. No physics engine: Rapier was removed, the deck is a few boxes.

## Commands
- `npm run dev` (needs the backend on :2567), `npm run build`, `npm test` (node test runner: flight vectors, prediction, interpolation).
- `npm run sync` copies `src/shared/` and `test/flight-vectors.json` to the server repo. Run it after **every** edit in `src/shared/`; tests in both repos fail while they differ. After a deliberate change to how jets fly, run `node scripts/make-vectors.mjs` first.
- `?lag=100&jitter=20` (dev only) simulates 100 ms of round trip and shows fps, draw calls and the last prediction error. `__game` in the console holds the live objects.
- `?bench` flies a fixed benchmark without a server (`src/bench/`); how to run it and past results are in `BENCHMARKS.md`. Run it before and after every visual change.
- Dev console shows one refused request to localhost:4000: the SDK looking for a local Bloxity API. Harmless.

## Files (`src/`)
- `shared/` (identical in the server repo, no three.js): `tuning.js` every gameplay number, `flight.js` the deterministic step, `combat.js` gun direction + aim assist, `map.js` terrain height, rocks, clouds, stunt gates, home bases (`bases`, and `BASE_PARTS`: the solid boxes both sides use), `math.js` (yaw 0 = -Z, grows left; Euler order YXZ).
- `net/`: `net.js` connection, retries, lag simulator; `predict.js` local jet (inputs kept until acknowledged, replayed on the server's `me` state, error blended out, snap over 60 m); `interp.js` server clock + other jets drawn 100 ms in the past.
- `game.js` ties it together per frame; `main.js` boots; `config.js` all non-gameplay settings; `env.js` the only source of Bloxity URLs; `bloxity.js` the only caller of the SDK (never throws).
- `input.js` / `touch.js`: mouse moves the aim; sticks and keys push it off the nose. One-shot actions (missile, flare, roll) wait for the next simulation step. Where pointer lock is refused, and before the first click, the cursor's place on screen steers.
- On the ground (`GROUND` in tuning.js, the flight state's `ground`): parked until `BTN.LAUNCH`, then `stepFlight` flies the take-off itself, and the landing after `BTN.LAND`, so it is predicted like everything else. No weapons and no damage until airborne.
- Duplicates are ordinary entries in `state.pilots` with `leader` set (and their leader's name): skip them wherever players are counted, ranked or listed. Same `base` = same side.
- Base guns: the server deals the damage; `render/base.js` `createBaseGuns` only plays the show from the same distances. `map.steerClear` bends a heading around the bases' guns: the autopilot (in `flight.js`) and the bots use it.
- `render/`: `builder.js` flat-shaded vertex-colour geometry, `jet.js` (3 LODs, one draw call per body; see below), `pilot.js` own Bloxity avatar in the cockpit, `map.js`, `base.js`, `fx.js` pooled puffs, tracers, rings, contrails. No allocation in the frame loop. `shadows.js`: soft jet shadows without a shadow map, on every device; High and Ultra add one real shadow map around the own jet (`SHADOW` in config.js, `lighting.setShadows`).
- `quality.js`: automatic quality. The portal's `graphics_quality` is the ceiling; slow frames lower the resolution first, then the effects (`AUTO_QUALITY` in config.js), and it climbs back. `main.js` `applyQuality` is the only place that sets the pixel ratio and preset.
- The land: `shared/map.js` works the island formulas out once into `map.grid` (10 m squares) and `heightAt` reads that grid, so drawing and collisions are the same surface; put new shapes in `shape()`, never add height on one side only. `terrainMesh.js` chunks, levels of detail and baked sunlight; `terrain.js` the material (sand, grass, layered rock, ash) and one `BatchedMesh` for all of it; `groundMap.js` its texture. After a change run `node scripts/make-vectors.mjs`, `npm run sync`, and `npx tsx scripts/mapcheck.ts [seeds]` in the server repo (stunt gates, take-offs, bot crashes).
- The jet: `jetModel.js` pure geometry (paint slots, surface values and a moving-part number per vertex; `PART`, `HINGES`), `jetMaterial.js` the PBR shader that turns the parts from `motion`, `detailMap.js` the panel/rivet/scratch texture made at load. `JetView.animate` drives flaps, rudders, nozzles and gear from the drawn pose, so other players' jets move theirs too. Call `dispose()` when a jet leaves.
- Plants: `plants.js` shapes and where each kind grows, `foliage.js` drawing: far ones are pictures taken of the models at load (one draw), the nearest become real models, grass only near a low camera. `mapView.gust()` makes low jets bend them.
- The sea: `waveSpectrum.js` works out one 12 s loop of a wind spectrum at load, `ocean.js` draws it (surf, foam, wakes via `mapView.wake()`). Waves stay under 1.25 m: flat things on the water sit at 1.3 m. Reflections of the scene (High, Ultra) read `postfx.last`, the frame before at half size with the distance in its alpha.
- `postfx.js` is our own chain (HDR scene, glow, final pass), used on High and Ultra only; Low and Medium draw straight to the screen. Anything a phone must show has to exist without it.
- Clouds: `clouds.js` fills exactly the balls of `map.clouds` that break missile locks. High and Ultra march them at a third of the screen (`cloudSteps` in the presets) before the scene is drawn, and lay them in with their real depth; other presets and the far banks use pictures taken at load. Sun shafts are a pass in `postfx.js` (`RAYS`).
- Effects: `particles.js` moves everything on the graphics chip (a particle is written once, at birth; `KIND` smoke, fire, spark, chip, glow), `fx.js` composes explosions, spray, dust, flares, lava from it. `vapor.js` marches turn vapor and the sound-barrier cone in the jet`s own space for up to 3 close jets; phones get `fx.wisp`.
- `hud.js` + `hud.css`: DOM panels + one canvas for markers. Kept out of Bloxity's reserved areas; nothing in the top-left.
- `audio.js`: everything synthesised, calm + combat music layers. `flightCamera.js`: chase camera, honours `prefers-reduced-motion`.
- `deck/`: the player on foot, only in this client (for the server the jet is parked; other players do not see it). `physics.js` collision against `BASE_PARTS` and parked jets (no three.js, tested), `walker.js` avatar + orbit camera, `config.js` numbers and the animation of `avatar/animator.js`. `game.js` `act()` decides what the G key / blue button does: LAND, GET OUT, GET IN.

## Left for later phases
- Phase 2: verified identity (names are only display text now), rounds and timer, Bloxity death screen (respawn is a plain 3 s timer), ad breaks, join links (`locateRoom` is ready), portal "Reset Character", a way in when the SDK is blocked on the hosted page (there is no matchmaker without it).
- Pickups (section 3) are in no phase list: do them with Cash in Phase 3.

## Mobile & responsive (required for every change)
The game must play on phones and tablets (portrait and landscape) as well as desktop. Treat a feature as unfinished until it works on touch and on a small screen.
- **Input**: every action needs a touch path, not just a key. Use Pointer Events (`pointerdown/move/up`, check `e.pointerType`), never mouse-only events. Layout (implemented in `src/touch.js`): left-thumb virtual joystick steers, a right-side swipe rolls, buttons do the rest. Everything still feeds `inputState` in `src/input.js` so game code stays input-agnostic. Pointer lock does not exist on touch; never rely on it.
- **Detection**: decide touch UI with `matchMedia('(pointer: coarse)')` / `navigator.maxTouchPoints`, not the user agent. Show touch controls only on coarse pointers; a device can have both.
- **Layout/UI**: HUD and menus use relative units (`%`, `vw/vh`, `dvh`, `clamp()`) and flexbox/grid, no fixed pixel layouts. Tap targets >= 44px. Respect notches with `env(safe-area-inset-*)` (viewport already has `viewport-fit=cover`). Text readable at 360px width. No hover-only interactions. Add `touch-action: none` on the canvas and game controls so the browser does not scroll/zoom.
- **Resize/orientation**: anything sized to the screen (camera aspect, renderer, HUD) must react to `resize` (covers orientation changes). Use `visualViewport` where the on-screen keyboard or browser bars matter.
- **Performance**: mobile GPUs are weak. Respect the `graphics_quality` presets in `src/config.js` (DPR, bloom, particles, LOD distance); default to a lower preset on coarse-pointer devices. Avoid per-frame allocations; keep draw calls and texture sizes low.
- **Testing**: check every UI/input change at a phone viewport (e.g. 375x812 and landscape 812x375) with touch emulation, plus desktop, before calling it done.
