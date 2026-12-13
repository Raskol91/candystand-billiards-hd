# Candystand Billiards HD

**[Play live](https://raskol91.github.io/candystand-billiards-hd/)** &nbsp; · &nbsp; **[Download v1.0.0 for offline play](https://github.com/Raskol91/candystand-billiards-hd/releases/download/v1.0.0/candystand-billiards-hd-v1.0.0.zip)** &nbsp; · &nbsp; **[Play the classic on Candystood](https://candystood.com/billiards/)**

An unofficial, non-commercial HD fan remaster of the pool game originally hosted on Candystand.com. Break a rack against the computer, share a table with a friend, or see how many balls you can sink in ten turns. No plug-ins or account required.

[![Classic table with green felt, brass pocket fittings and the 8-ball opening rack](docs/screenshots/classic.png)](https://raskol91.github.io/candystand-billiards-hd/)

| High Tech · 9-Ball | Cosmopolitan · High Score |
| --- | --- |
| ![A 9-ball game on blue felt with brushed silver rails](docs/screenshots/high-tech.png) | ![A three-point High Score run on red felt with dark wood and gunmetal caps](docs/screenshots/cosmopolitan.png) |

*Captured in-game at 1,836 × 1,185. Open a screenshot for the full-resolution view.*

## How to play

1. Choose **Classic**, **High Tech** or **Cosmopolitan**, then select a mode. For a computer match, choose Beginner, Easy, Original or Hard in the toolbar before play. **Original** uses the preserved opponent.
2. Click or tap to place the cue ball in an allowed position. Move the pointer or aim on the felt.
3. Hold the left mouse button to draw the cue back. Release to shoot. On a phone, turn it sideways and hold **SHOOT** to build power.
4. Open **Rules** for the selected game. Use **Menu** to switch modes or return to the table chooser. **Quit/Submit** resets local play. This edition has no online rooms, score uploads or prizes.

| Mode | Goal |
| --- | --- |
| 8-Ball | Clear your solids or stripes, then pocket the 8-ball legally. |
| 9-Ball | Contact the lowest numbered ball first. A legal combination can win the game early. |
| Straight Pool | Score a point for each legal pot. First to 50 wins. |
| High Score Contest | Keep a run alive across racks for ten turns. A scratch costs one point, down to zero. |

## What changed in HD

- **Three distinct tables.** Classic keeps engraved brass and warm wood. High Tech pairs a charcoal sight strip with brushed silver caps and curved rims. Cosmopolitan uses dark wood, satin gunmetal corners and recessed side pockets.
- **High-density Canvas 2D.** Supersampled surfaces, procedural felt fibers, wood grain and overhead lighting preserve the playfield at different window sizes.
- **Projected rolling balls.** Each ball carries its own 3D orientation. Stripes and numbers turn around the sphere while the reflections stay under the table light.
- **Original timing and geometry.** A fixed 30 Hz simulation preserves the original 1:1 stage coordinates, ball dimensions, shot power, friction, cushion limits and six pocket profiles. The renderer interpolates motion between ticks.
- **Continuous High Score play.** Tight 14- and 15-ball reracks preserve the survivor where applicable, clear leftover speed and move a blocked cue ball to a free spot.

The release audit compared 633,420 collision positions and replayed 540 High Score shots against [the preserved browser game](https://candystood.com/billiards/). The two versions also share some edge cases. [Read the engineering notes and limits](ENGINEERING.md).

## Run locally

**From the [release ZIP](https://github.com/Raskol91/candystand-billiards-hd/releases/download/v1.0.0/candystand-billiards-hd-v1.0.0.zip)** — Extract the folder, then open **Play Billiards.html** in a current desktop browser. All graphics, code and audio are embedded. The ZIP also includes instructions, credits and a rights notice. [Release notes and SHA-256](https://github.com/Raskol91/candystand-billiards-hd/releases/tag/v1.0.0)

**From source** — With Python 3 installed, run the following in the repository root, then open [localhost:8000](http://localhost:8000/).

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory docs
```

The source uses ES modules and fetches local assets, so it needs HTTP. The packaged HTML runs directly from disk.

**Build a standalone copy** — With Node.js 22 and Python 3.9 or newer, run `python tools/package.py`. This calls the Node builder, verifies the archive contents and writes the game, ZIP and SHA-256 file under `dist/`. To build only the HTML, run `node tools/build-standalone.mjs`. Both scripts use standard libraries.

## Architecture

The JavaScript runtime keeps match state separate from the high-resolution display. Native browser modules, Canvas 2D and Web Audio run without a framework, backend or package install.

| Location | Responsibility |
| --- | --- |
| [docs/billiards/](docs/billiards/) | Browser entry point, toolbar, styles, movie manifest, graphics and audio. |
| [docs/js/](docs/js/) | Director-compatible runtime, Lingo types, deterministic math and pointer input. |
| [game.js](docs/billiards/js/game.js) and [runtime.js](docs/billiards/js/runtime.js) | Preserved game logic, simulation, original computer player and local integration. |
| [HD renderer](docs/billiards/js/hd-art.js) and [rolling balls](docs/billiards/js/hd-balls.js) | Cached table artwork, sprite presentation and projected ball surfaces. |
| [tools/](tools/) | Offline bundling and release packaging. |

GitHub Pages serves `/docs` from `main`. The landing page redirects to `billiards/`. The relative import map keeps the shared modules inside this repository's URL path.

## Disclaimer, attribution & copyright

I did not create the original game. This is an unofficial, non-commercial, fan-made HD modernization of Candystand Billiards, the 2002 Skyworks Interactive game originally hosted on Candystand.com. The original is no longer officially available there.

This game comes from the Adobe Flash and Shockwave era. The preserved billiards code uses Director/Lingo. Credit goes to [Candystood](https://candystood.com/billiards/), an independent third-party preservation project, for republishing the playable classic and providing the browser version on which this remaster is based. [Play the preserved classic](https://candystood.com/billiards/) or [read its history](https://candystood.com/about/).

I own no copyright, trademark or licensing rights to the original game. All rights to the original game, its name, likeness, code, artwork, audio, brands and other intellectual property remain with their respective owners. This fan project has no official affiliation, sponsorship or endorsement.

I share this work solely for nostalgia, education and preservation. I will promptly modify or remove it at the request of a rights holder.

Rights holders can [contact the maintainer](https://github.com/Raskol91/candystand-billiards-hd/issues). See [NOTICE](https://github.com/Raskol91/candystand-billiards-hd/blob/main/NOTICE) for provenance and [LICENSE](https://github.com/Raskol91/candystand-billiards-hd/blob/main/LICENSE) for the scope of this distribution.
