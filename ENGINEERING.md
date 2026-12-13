# Engineering notes · v1.0.0

[Play](https://raskol91.github.io/candystand-billiards-hd/) · [Overview](README.md) · [Credits](NOTICE) · [Preserved game](https://candystood.com/billiards/)

## One simulation, two coordinate spaces

The [movie](docs/billiards/data/movie.json) describes the stage, members and timeline. [BilliardsDirector](docs/billiards/js/runtime.js) owns the player, ball and scoring state, the input sample for each tick and a seeded random stream. The [preserved game script](docs/billiards/js/game.js) supplies the shot, collision, rack and rule handlers. The shared [math library](docs/js/detmath.js) makes replayed shots deterministic.

The logical stage remains 608 × 395. The registered table bitmap spans 612 × 345 at (0, −1). The [display canvas](docs/billiards/js/hd-display.js) gives the rightmost four decorative columns room, then clips foreground sprites to the logical stage. Mouse and touch input stay aligned with the original coordinates. The browser loads the shared modules through a relative import map so a repository subpath works.

## Reconstructing the tables

[Artwork preparation](docs/billiards/js/hd-art.js) caches 4× table bases, selects 4×, 6× or 8× tiers for high-density artwork and retains a copy sized to the active display transform. At higher zoom it redraws the table at the required resolution. Static artwork stays out of the rolling-ball loop. A separate cache handles the score strip.

The renderer uses a private deterministic generator to build a seamless 1,024-pixel felt texture. Diagonal fibers, broad pools of light, fine wood rays and pores give the surfaces detail without consuming gameplay randomness. The [frame renderer](docs/billiards/js/hd-table-frame.js) draws the brass plates and scrollwork only on Classic. High Tech uses compact satin-metal corner caps and curved silver rims. Cosmopolitan uses charcoal wraps and narrow dark liners where the grain reaches the middle pockets. Both kinds of side rims reuse the existing outer pocket path. The inner opening and collision tables stay independent of the finish.

Some [interface artwork](docs/billiards/js/hd-imagegen.js) was reconstructed with AI assistance from reference images and reviewed in-game. The resulting PNGs ship with the game. There is no live image generation. The original member geometry and hit masks continue to handle interaction.

## Rolling and readable numbers

[Ball rendering](docs/billiards/js/hd-balls.js) waits for the movie to assign the correct numbered sprite to each ball before initializing its pose. It samples completed game ticks and skips hypothetical computer shots. A normalized quaternion tracks rotation around the axis perpendicular to the ball’s travel. The original animation phase controls angular advance. A bounce can remap the phase without adding travel.

An orthographic hemisphere projects the stripe and each circular badge. The label basis foreshortens with the surface, and a bounded tilt keeps 6 and 9 distinguishable. Numbers fade near the silhouette. Diffuse shading and specular reflections remain fixed relative to the table. Interpolated poses smooth the motion between simulation updates.

## Physics and scoring

- The [frame loop](docs/billiards/js/main.js) accumulates elapsed time in 1/30-second steps. A press starts from power 1 and adds one unit each held tick up to 40. The displayed frame rate does not set shot speed.
- A ball is 15 units wide. The center limits are x = 44–568 and y = 46–298. The foot and head spots are (169,171) and (439,171). The six jaw profiles each have their own row boundaries and reflection angles.
- Potential collisions use smaller steps based on the fastest ball. The first straight bank retains normal speed. Later banks retain 80% of that component, and the jaw factor is 70%. Speed falls by 0.1, 0.4 or 0.6 per tick at the two transition speeds of 13.2 and 26.4. A result below 0.2 stops.
- High Score reracks 14 balls around an open apex or all 15 after a clearance. The existing [rack guard](docs/billiards/js/runtime.js) clears residual speed and checks the final cue position. A blocked cue moves to the head spot or the next unobstructed position behind it. The survivor, shuffled order and animation seeds are retained.

## Verification and known limits

The pre-release comparison used isolated local games in Chromium against [Candystood’s browser build](https://candystood.com/billiards/) 1791809925. It did not use a historical plug-in. The source game script, manifest, atlas and 22 sounds matched the public responses byte for byte.

| Test | Observed result |
| --- | --- |
| Three-table collision sweep | All 633,420 position responses matched. |
| Simulated 60, 120 and 144 Hz | Each sampled 10 seconds at three powers. Both versions produced 300 ticks per run and the same trajectories. |
| Original opponent | 214 shots across complete 8-Ball, 9-Ball and Straight Pool matches produced the same outcomes. |
| High Score | 540 shots, 48,951 ticks and 39 natural reracks matched. |
| Targeted reracks | Across 210 setups the existing guard prevented 121 cue overlaps and cleared one deliberately injected stale-speed case. |

The audit also reproduced three quirks in both games. Moving balls briefly overlapped on the 60 tested full breaks, with none overlapping at rest. An exactly vertical shot at x = 305 sometimes entered the top middle pocket without completing the drop. That occurred in 107 of 9,867 targeted approaches, and moving the test shot one unit to either side restored normal capture. A rare two-ball collision can leave a center one stage unit past the upper-left jaw. The release preserves the reference behavior in these cases.

## Distribution

GitHub Pages serves the static [docs](docs/) tree. [The Node builder](tools/build-standalone.mjs) embeds the modules, art, manifest, stylesheet, icon and sounds in a single HTML document. [The packager](tools/package.py) adds the player guide and rights notices, reopens the ZIP to verify the bytes and produces a SHA-256 sidecar. The source edition requires an HTTP server while the release HTML opens directly from disk.
