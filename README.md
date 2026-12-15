# Board Game Design Sandbox

A freeform tool for designing strategy board games end to end, then testing, playing and exporting them as digital games. A desktop app for Apple Silicon Macs.

What the sandbox does is in [`SPEC.md`](SPEC.md) (Caleb's spec). It is built in stages, each tried before the next starts; the stage plan and every choice left to the builder are in [`docs/decisions.md`](docs/decisions.md).

## Where it is

Stage 3 of 11: things. Cards, pieces, tokens, dice and tiles (and kinds of your own) made from templates: a size, faces and fields, laid out in the component editor with text, images and shapes at real size, and filled from a data table, a row per component, that can be imported from CSV. Images and fonts imported as assets; resources counted on nodes, with optional limits; node types that hold things as a stack, bag, hand or spread, and allow or block kinds, components and tags. Players and their seats, zones copied for each seat, zone art, and the starting setup: components dragged onto nodes.

Stage 2 built the board editor: zones on one table at their physical size, in centimetres or inches; cells of any shape, drawn by hand or generated as grids; nodes, channels and their types; saved layouts and a library. Stage 1 built the workspace, project folders with saving, packing and unpacking, and the Mac app with updates.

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
  manifest.json      the game's name, the format version, the unit, the snapping step and the players
  boards/            per zone: <zone>.json (the logical layout), <zone>.layout.json (where
                     everything is) and <zone>.start.json (what its nodes start with);
                     saved/ holds saved layouts
  types/             node/ and channel/ types, kind/ (kinds of your own), resource/ (JSON)
  templates/         component templates (JSON)
  rules/             rules (script files)
  tables/            each template's components, a row each (CSV)
  assets/            images, fonts and sounds, with assets.json listing their IDs
```

Plain text throughout, so a project can live in git. **Pack** turns the folder into one `.bgsandbox` file for sharing.
