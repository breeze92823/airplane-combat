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
