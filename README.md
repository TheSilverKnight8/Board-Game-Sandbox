# Board Game Design Sandbox

A freeform tool for designing strategy board games end to end, then testing, playing and exporting them as digital games. A desktop app for Apple Silicon Macs.

What the sandbox does is in [`SPEC.md`](SPEC.md) (Caleb's spec). It is built in stages, each tried before the next starts; the stage plan and every choice left to the builder are in [`docs/decisions.md`](docs/decisions.md).

## Where it is

Stage 1 of 11: the workspace (the board canvas with the project tree, properties, and console and log docked around it, each able to float in a window of its own), project folders with saving, packing and unpacking, and the Mac app with updates.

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
  manifest.json      the game's name and the format version
  boards/            boards: zones, cells, nodes and channels (JSON)
  types/             node and channel types (JSON)
  templates/         component templates (JSON)
  rules/             rules (script files)
  tables/            data tables (CSV)
  assets/            images, fonts and sounds
```

Plain text throughout, so a project can live in git. **Pack** turns the folder into one `.bgsandbox` file for sharing.
