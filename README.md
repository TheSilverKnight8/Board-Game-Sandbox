# Board Game Design Sandbox

A freeform tool for designing strategy board games end to end, then testing, playing and exporting them as digital games. A desktop app for Apple Silicon Macs.

What the sandbox does is in [`SPEC.md`](SPEC.md) (Caleb's spec). It is built in stages, each tried before the next starts; the stage plan and every choice left to the builder are in [`docs/decisions.md`](docs/decisions.md).

## Where it is

Stage 2 of 11: the board editor. Zones laid out on one table at their physical size, in centimetres or inches; cells of any shape, drawn by hand or generated as hex and rectangle grids; nodes on cell centres, edges and corners, or free; channels between nodes and zones; node and channel types; snapping, undo and redo; saved layouts and path presets, in the project and in a library every project shares.

Stage 1 built the workspace (the board canvas with the project tree, properties, and console and log docked around it, each able to float in a window of its own), project folders with saving, packing and unpacking, and the Mac app with updates.

## Install

Download the `.dmg` from the latest [release](https://github.com/TheSilverKnight8/Board-Game-Sandbox/releases/latest), open it and drag the app into Applications. macOS stops the first open, because the app is not from the App Store or an identified developer: open System Settings > Privacy & Security and choose **Open Anyway**. After that, the app offers each new release itself.

## Run it from the source

Needs Node.js 20.19 or newer. In a browser, with folders kept in memory (for development):

```bash
npm install
npm run dev
```

As the desktop app (also needs Rust and Xcode's command line tools):

```bash
npm run tauri dev
```

Checks: `npm run typecheck`, `npm run build`, `npm test` (Playwright).

## A project on disk

```
My Game/
  manifest.json      the game's name, the format version, the unit and the snapping step
  boards/            one zone per pair of files: <zone>.json (the logical layout)
                     and <zone>.layout.json (where everything is); saved/ holds saved layouts
  types/             node/ and channel/ types (JSON)
  templates/         component templates (JSON)
  rules/             rules (script files)
  tables/            data tables (CSV)
  assets/            images, fonts and sounds
```

Plain text throughout, so a project can live in git. **Pack** turns the folder into one `.bgsandbox` file for sharing.
