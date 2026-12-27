# Benchmarks

`npm run build`, `npm run preview`, then open `/?bench`. It flies five 8 s scenes with 15 jets, needs no server, takes 43 s and must stay visible. `?bench=Low|Medium|High|Ultra` picks the preset, `&auto` leaves automatic quality on (off otherwise). On a phone in the same network: `npm run preview -- --host`. "Copy numbers" gives the full report.

Compare the same device, preset and pixels only. At a steady 60 fps look at CPU and GPU ms: they show what is left. Worst 1% = fps of the slowest 1% of frames.

## V0 baseline, 2026-12-27 (before the visual overhaul)

Laptop, Intel Iris Plus Graphics, Chrome 156 inside the Claude app. **No real phone measured yet**: the 375x812 row is a phone-sized window on the laptop (1 pixel per CSS pixel; a phone draws more).

| Preset, pixels | | Launch | Sea | Canyon | Dogfight | Clouds |
|---|---|---|---|---|---|---|
| High, 915x1069 | fps | 60 | 60 | 60 | 60 | 60 |
| | CPU / GPU ms | 5.6 / 8.8 | 5.3 / 8.8 | 3.7 / 8.3 | 2.5 / 7.9 | 3.6 / 8.3 |
| High, 1920x1080 | fps | 50 | 49 | 46 | 50 | 50 |
| | CPU / GPU ms | 7.5 / 18.3 | 7.4 / 18.5 | 8.3 / 19.5 | 7.9 / 18.3 | 7.2 / 17.8 |
| High + auto, 1920x1080 | fps | 60 | 53 | 60 | 60 | 60 |
| Medium, 375x812 | fps | 60 | 60 | 60 | 60 | 60 |
| | CPU / GPU ms | 1.8 / 1.8 | 1.8 / 1.8 | 1.6 / 1.7 | 1.5 / 1.7 | 1.4 / 1.6 |

Most draw calls and triangles in a scene: High 1920x1080 100 and 115k; Medium 375x812 68 and 104k.

## V1 PBR jet and shadows, 2026-12-27

Same laptop, same limits. Triangles go up by at most 40k (more jet detail, and the own jet drawn again for its shadow).

| Preset, pixels | | Launch | Sea | Canyon | Dogfight | Clouds |
|---|---|---|---|---|---|---|
| High, 915x1069 | fps | 60 | 60 | 60 | 60 | 60 |
| | CPU / GPU ms | 3.5 / 10.2 | 4.0 / 10.8 | 2.9 / 10.2 | 1.6 / 10.5 | 2.1 / 10.6 |
| High, 1920x1080 | fps | 44 | 43 | 45 | 45 | 46 |
| | CPU / GPU ms | 8.5 / 19.9 | 9.2 / 20.3 | 8.9 / 19.5 | 9.1 / 19.7 | 7.9 / 18.8 |
| High + auto, 1920x1080 | fps | 58 | 59 | 59 | 60 | 59 |
| Medium, 375x812 | fps | 60 | 60 | 60 | 60 | 60 |
| | CPU / GPU ms | 1.7 / 2.1 | 1.7 / 2.0 | 1.6 / 1.9 | 1.6 / 1.9 | 1.4 / 1.8 |

Most draw calls and triangles in a scene: High 1920x1080 110 and 150k; Medium 375x812 69 and 120k (limits: 250 and 500k; 120 and 150k). A 2048 shadow map cost no more GPU time than the 1024 one used, only memory.

## V2 terrain, 2026-12-27

Taken in turns with V1 on the same evening (other programs were busy, so only the runs made on a quiet machine count).

| Preset, pixels | | Launch | Sea | Canyon | Dogfight | Clouds |
|---|---|---|---|---|---|---|
| High, 915x1069 | fps | 60 | 60 | 60 | 60 | 60 |
| | GPU ms, V1 | 10.5 | 10.4 | 10.2 | 10.0 | 9.5 |
| | GPU ms, V2 | 10.8 | 10.7 | 10.8 | 10.6 | 10.5 |
| High + auto, 1920x1080 | fps | 60 | 58 | 60 | 60 | 60 |
| Medium, 375x812 | fps | 60 | 60 | 60 | 60 | 60 |

Medium 375x812 at most 58 draw calls and 114k triangles. Baking heights, light, chunks and textures adds about 0.8 s to loading on this laptop.

## V3 foliage, 2026-12-27

High 915x1069: 60 fps in all scenes, GPU 10.8-11.8 ms, at most 84 draws and 131k triangles. Medium 375x812: 60 fps, GPU 1.9-2.1 ms, at most 60 draws and 94k triangles (V2: 58 and 114k).

## V4 ocean and V5 reflections, 2026-12-27

High 915x1069: 60 fps in all scenes, GPU 9.9-11.6 ms (V3: 10.8-11.8; the new glow chain saves what the sea costs), at most 81 draws and 145k triangles. Medium 375x812: 60 fps, GPU 2.0-2.2 ms, at most 61 draws and 101k triangles.

## V6 volumetric clouds and V7 sun shafts, 2026-12-27

High 915x1069: 60 fps in all scenes, GPU 10.1-11.1 ms, at most 83 draws and 123k triangles. Medium 375x812: 60 fps, GPU 3.3-3.5 ms (soft cloud pictures blend more than the solid balls did), at most 61 draws and 77k triangles.

## V8 particles and V9 vapor, 2026-12-27

High 915x1069: 60 fps in all scenes, GPU 11.0-12.4 ms, at most 83 draws and 104k triangles. Medium 375x812: 60 fps, GPU 2.0 ms, at most 60 draws and 63k triangles.

## V10 areas and ships, 2026-12-27

High 915x1069: 60 fps in all scenes, GPU 11.0-12.2 ms, at most 91 draws and 117k triangles. Medium 375x812: 60 fps, GPU 2.2-2.3 ms, at most 68 draws and 77k triangles.

## V11 lens and final look, 2026-12-27

High 915x1069: 60 fps in all scenes, GPU 10.3-11.6 ms, at most 93 draws and 117k triangles. Medium only gains one sprite.

## V12 interaction, 2026-12-27

High 915x1069: GPU 11.4-12.6 ms, at most 100 draws and 124k triangles. Medium 375x812: GPU 2.4-2.5 ms, at most 77 draws and 84k triangles. Both ran at 57 fps because the browser itself only refreshed at 55.6-57 that evening (measured on an empty page).

## V13 sound, 2026-12-27

High 915x1069 with sound on, whole benchmark: loudest sample 0.58 of 1, never clipped, at most 12 of 32 voices busy, CPU 3.0-3.4 ms per frame (V12 without sound: 2.9-3.3).

## V14 final check, 2026-12-27

The browser refreshed at 55.6-57 fps that evening (empty page), so 57 is the best possible here.

| Preset, pixels | | Launch | Sea | Canyon | Dogfight | Clouds |
|---|---|---|---|---|---|---|
| High + auto, 1920x1080 | fps | 57 | 57 | 57 | 53 | 57 |
| | CPU / GPU ms | 3.8 / 11.5 | 3.7 / 12.6 | 3.5 / 11.9 | 4.8 / 15.2 | 3.5 / 13.0 |
| Medium, 375x812 | fps | 57 | 58 | 57 | 57 | 57 |
| | CPU / GPU ms | 2.4 / 2.5 | 2.5 / 2.4 | 2.3 / 2.5 | 2.2 / 2.5 | 2.2 / 2.4 |
| Low, 375x812 | fps | 57 | 57 | 57 | 57 | 57 |

Most draws and triangles: High 110 and 131k, Medium 77 and 84k. Ready to play (`ready` mark): 1.8 s High, 1.2 s phone settings, on this laptop. Download 303 kB zipped plus the fonts. Three minutes online with 100 ms lag: steady frame rate, memory, textures and shaders constant, no errors. Graphics loss and recovery tested on High and Medium. **Not measured: a real phone.**

## Destruction phase 1: jets that break up, 2026-12-27

Same laptop, same evening. The dogfight scene brings a jet down every 0.8 s, so it is full of wrecks. The "before" run shared the machine with a build during Launch and Sea.

| Preset, pixels | | Launch | Sea | Canyon | Dogfight | Clouds |
|---|---|---|---|---|---|---|
| High, 592x1069, before | fps | 54 | 54 | 60 | 60 | 60 |
| | CPU / GPU ms | 9.1 / 14.0 | 6.1 / 10.6 | 3.2 / 8.5 | 3.2 / 11.6 | 3.5 / 10.3 |
| High, 592x1069, after | fps | 60 | 60 | 60 | 60 | 60 |
| | CPU / GPU ms | 3.8 / 11.3 | 3.2 / 10.8 | 2.8 / 9.0 | 3.6 / 12.2 | 3.4 / 12.1 |
| Medium, 375x812, after | fps | 60 | 60 | 60 | 60 | 60 |
| | CPU / GPU ms | 2.5 / 3.5 | 2.5 / 2.9 | 2.2 / 2.9 | 2.4 / 3.5 | 2.6 / 4.1 |

Most draws and triangles: High 124 and 137k (before 100 and 122k), Medium 83 and 90k. **Not measured: a real phone.**

## Destruction phases 2 to 8: hurt jets and breaking scenery, 2026-12-27

The dogfight scene now also breaks something on the ground every 0.6 s, and half of the jets are damaged.

| Preset, pixels | | Launch | Sea | Canyon | Dogfight | Clouds |
|---|---|---|---|---|---|---|
| High, 592x1069 | fps | 60 | 60 | 60 | 60 | 60 |
| | CPU / GPU ms | 4.4 / 8.1 | 3.4 / 7.7 | 3.2 / 7.4 | 3.2 / 11.2 | 2.5 / 11.2 |
| Medium, 375x812 | fps | 60 | 60 | 60 | 60 | 60 |
| | CPU / GPU ms | 2.1 / 2.9 | 1.9 / 2.6 | 1.9 / 2.8 | 2.1 / 3.0 | 2.3 / 2.7 |

Most draws and triangles: High 128 and 130k, Medium 89 and 82k (fewer triangles than before: buildings are culled one by one). **Not measured: a real phone.**
