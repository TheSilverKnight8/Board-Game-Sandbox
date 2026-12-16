# Board Game Design Sandbox

A freeform tool for designing strategy board games end to end, then testing, playing and exporting them as digital games. A desktop app for Apple Silicon Macs.

What the sandbox does is in [`SPEC.md`](SPEC.md) (Caleb's spec). It is built in stages, each tried before the next starts; the stage plan and every choice left to the builder are in [`docs/decisions.md`](docs/decisions.md).

## Where it is

Stage 5 of 11: the language. Rules are written in the sandbox's own scripting language, in text files: the game's own in `rules/`, and rules on a stage, a node or channel type, a template or a component, opened from its properties. The **Rules** tab edits them with colours, completion and errors shown as you type. In a playtest the rules react to what players do (and can refuse it), ask players to choose (on the board or in a list), offer named actions as buttons, keep declared properties, and can end turns and stages, make seats win or lose, and set who acts next. Rolls and random picks made by the rules can be forced.

Stage 4 built time and playtest: stages that hold stages (rounds, phases, turns), each saying who acts (fixed rotation, dynamic order, simultaneous, automatic, or the seat of the stage above), when a turn ends, how often it runs and whether its actions open a response window; game-end conditions and what follows them. **Playtest** runs the game in the main window with every seat at one device: drag things along channels or anywhere with free move, flip, roll, draw, shuffle and change counts, end actions and turns, see everything or one seat's view with a pass-the-device screen, inspect anything, and step back and forward through the log. A seed makes shuffles, draws and rolls repeatable, and a draw or roll can be forced. Nothing in a playtest is saved.

Stage 3 built things: cards, pieces, tokens, dice and tiles (and kinds of your own) from templates laid out in the component editor and filled from data tables; assets; resources counted on nodes; node types that hold and allow things; players and seats, zones copied for each seat, zone art and the starting setup. Stage 2 built the board editor: zones on one table at their physical size, in centimetres or inches; cells of any shape, drawn by hand or generated as grids; nodes, channels and their types; saved layouts and a library. Stage 1 built the workspace, project folders with saving, packing and unpacking, and the Mac app with updates.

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
  stages.json        the stages and the game-end conditions
  boards/            per zone: <zone>.json (the logical layout), <zone>.layout.json (where
                     everything is) and <zone>.start.json (what its nodes start with, and
                     whether they are shuffled);
                     saved/ holds saved layouts
  types/             node/ and channel/ types, kind/ (kinds of your own), resource/ (JSON)
  templates/         component templates (JSON)
  rules/             the game's rules (<name>.rules), and rules written on something at its
                     ID's path (stage/round.rules, template/harbour_card.rules)
  tables/            each template's components, a row each (CSV)
  assets/            images, fonts and sounds, with assets.json listing their IDs
```

Plain text throughout, so a project can live in git. **Pack** turns the folder into one `.bgsandbox` file for sharing.
