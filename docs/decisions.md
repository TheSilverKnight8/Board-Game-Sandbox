# Decisions made by Claude Code

`SPEC.md` is Caleb's and says what the sandbox does. This file records the stage plan, Caleb's answers, and every choice left to the builder, so Caleb can read it, test it and change it. Anything about *what* the sandbox does that is not here or in `SPEC.md` is asked first.

## Build stages (proposed by Claude Code; Caleb: "full stage plan")

Macro to micro, with a test checkpoint at the end of each stage. Each stage starts with its open questions for Caleb. The plan can change as the build goes. (SPEC's "Next steps" says there is no fixed build order; Caleb chose to keep a full plan anyway.)

1. **Foundation:** the workspace (the board canvas behind docked windows that can float: project tree, properties, console and log); the project format (manifest, folders, JSON, CSV and script files, stable IDs that update on rename); new, open, save, pack and unpack; the Mac app, its updates and its releases; tests and workflows. **(built)**
2. **Board:** zones, cells of any polygon, nodes on centers, edges and vertices, channels, node and channel types with fixed properties, hex and square generators, snapping, saved cell layouts and path presets, the physical and logical layouts kept apart.
3. **Things:** the one base object, faces, visibility and ownership, resources as counts on nodes, the component editor with templates, data tables with CSV import, assets by ID, placeholder art.
4. **Time and playtest:** nestable stages, actor modes, stage ends, the event system with response windows, the history log, game end and victory checks; playtest mode (every seat hotseat with pass-the-device and per-player views, inspect, step through the log, set the seed, force a draw or roll). Rules here are properties only.
5. **The language:** parser, type checker and interpreter; `on`, `before` and `after` rules; dot paths and the query syntax; ask-the-player pauses, loop cap, seeded randomness; the text editor with live errors and autocomplete; scripts on types. The keyword list comes to Caleb for approval.
6. **Block view:** a block for every construct, toggled with text, converting both ways.
7. **Remaining mechanics:** the graph queries (marked "proposed" in SPEC, so confirmed with Caleb first), boards changing during play, negotiation and bidding.
8. **Bots and saved games:** scripted bots, save states, campaigns with persistent elements (how persistence works is an open question for this stage).
9. **Expansions:** projects layered on a base project.
10. **Export:** the player runtime as a desktop app and a web build, with play-screen themes and layouts.
11. **Tuning** from Caleb's playtests.

Templates and presets are marked "planned" in SPEC; they are in stages 2 and 3 because the component editor and data tables are built on templates. Left out because SPEC marks them planned or later: the rulebook creator, print export, sounds on events, online play, search AI.

## Caleb's answers

| Question | Answer |
| --- | --- |
| Workflow | The same as Caleb's other projects ("you know the drill"). |
| Repository | `TheSilverKnight8/Board-Game-Sandbox`, created by Caleb. Public. |
| How checkpoints are tried | Installers with updates: each release is a Mac installer on GitHub, and installed copies update themselves. Pages is off for now. |
| Systems | Apple Silicon Macs. |
| Build order | The full stage plan, changeable as the build goes. |
| Look | The Portal style. |
| Reference games | Kept out of the repository. |
| App name | Board Game Design Sandbox. |
| Saving | Cmd+S, with a marker for unsaved changes. |
| With no project open | A Home screen with New project, Open project folder and Open packed project. (No list of recent projects: not asked for.) |
| Floating windows | Separate Mac windows. |

## Platform and delivery

| Item | Choice | Why |
| --- | --- | --- |
| Stack | React, TypeScript, Vite, Tailwind CSS, Lucide icons, at the versions of Caleb's other apps; Tauri 2 (2.13) for the desktop app; fflate for packing. | The same family as the other apps; SPEC: Tauri. |
| What Rust does | Reads and writes files (`src-tauri/src/lib.rs`) and hosts Tauri's dialog, updater and process plugins. Everything else, the project format and later the engine and language, is TypeScript. | SPEC: the interpreter is likely JavaScript or TypeScript; data files are JSON read by TypeScript; the web build (Stage 10) needs the engine in TypeScript. |
| Releases | A push to `main` whose `package.json` version has no release yet builds the Apple Silicon app on GitHub's Mac runner and publishes it as release `v<version>`, with the `.dmg`, the signed update and `latest.json`. Version 0.1.0 is Stage 1. | Caleb: installers with updates. |
| Updates | The app looks for an update when it opens and from **Check for Updates…** in the app menu. When there is one, Home and the workspace's top bar offer it; it installs only when chosen, asks about unsaved changes first, then restarts the app. The update is signed with Caleb's key and checked against the public key in the app. | Caleb: installers with updates. |
| Signing | Ad-hoc signed (no Apple developer account). macOS stops the first open; System Settings > Privacy & Security > Open Anyway allows it. | Apple Silicon needs a signature on apps from the internet; a paid Apple account is not needed for Caleb's own testing. |
| Before merging | `mac-build.yml` builds the Mac app on every branch push (not released), so a stage is known to build before it reaches `main`. | A broken release would reach installed copies. |
| Lowest macOS | 13 (Ventura). | Tauri 2's WebKit features; any Apple Silicon Mac can run 13 or later. |

## Stage 1: Foundation

### The project folder

| Item | Choice |
| --- | --- |
| Layout | `manifest.json`, then `boards/`, `types/`, `templates/` (data files), `rules/` (script files), `tables/` (CSV) and `assets/`, as SPEC lists them. New projects get all six folders. |
| Manifest | `{ "format": "board-game-design-sandbox", "version": 1, "name": "…" }`, two-space JSON with a final newline and a fixed key order, so git diffs stay small. A manifest from a newer app is refused with a message, never read wrongly. |
| Where a new project goes | A new folder named after the game inside the chosen location (Documents at first, then the last location used). A folder that already holds files is never used. |
| Renaming the game | Changes the manifest's name only; the folder keeps its name. |
| Saving | Cmd+S (or the Save button) writes only the files that changed and deletes the ones that went. Each file is written to a temporary file beside it and then swapped in, so a failed save never leaves half a file. Hidden files and folders (`.git`, `.DS_Store`) are never read or written. |
| Unsaved changes | A red **Unsaved changes** marker in the top bar, a dot beside the project in the tree, and a ● in the window's title. Closing the window, Close Project, Quit, opening another project and installing an update all ask first: Save, Don't save, or Cancel. |
| Packed project | The folder as one zip file with the extension `.bgsandbox`, packed from the project as saved (with unsaved changes, Pack offers Save and pack, Pack as saved, or Cancel). The manifest comes first and every file has the same fixed date, so packing the same project twice gives the same file. Hidden files are left out. |
| Unpacking | Asks for the packed file, then where to put the project; makes a new folder named after the game ("Name 2" and so on when taken) and opens it. A zip with everything inside one folder (as Finder makes) is read from inside it. A pack holding paths that climb out of its folder is refused. |

### IDs

| Item | Choice |
| --- | --- |
| Shape | `kind.name`, each part lowercase letters, digits and underscores, starting with a letter: `card.ocean_city`. An ID made from a name drops accents and punctuation and adds `_2`, `_3` when taken. |
| References | Each kind of definition declares which of its fields hold IDs (paths into its data, with `*` for every item of a list or object). A rename changes the ID and every declared reference, and nothing that merely looks like an ID. The kinds arrive with stages 2 and 3; renames inside rules go through the language's parser in Stage 5. Stage 1 has the machinery and its tests; there is nothing to rename in the app yet. |
| Duplicates | Found with the files that hold them, for the editor to show as problems once definitions exist. |

### The workspace

| Item | Choice |
| --- | --- |
| Frame | A top bar (the app mark, the game's name, the unsaved marker, Save, Pack, Close), the workspace, and the slim stripe with the C mark along the bottom. |
| Board canvas | Fills the workspace behind the docks. Stage 1 has an empty board with a dot grid and the origin marked: two-finger scrolling pans, pinching (or Cmd+wheel) zooms, dragging pans; the zoom readout resets the view. |
| Docks | Project tree on the left, properties on the right, console and log along the bottom between them. Each resizes by its inner edge (within set limits). |
| Floating | Drag a panel's header out of its dock (more than 24 points past its edge) and let go: it becomes a Mac window of its own where it was let go, and can go on another screen. The header's float button does the same without dragging. Let go inside its own dock, it stays. Its Dock button, or closing its window, docks it again; **Window > Dock All Panels** docks them all. Floating windows close with the project and come back where they were with the next one. |
| What is remembered | Dock sizes and which panels float, and where: for the app, not per project, between launches. |
| Project tree | The project, then its six folders and the files in each. An empty folder shows the stage that starts filling it. Files outside the six folders (a README, say) are listed under Other files. |
| Properties | The project: its name (editable; Return or leaving the field keeps it, Escape puts it back), folder, format version and whether it is saved. A folder: what it holds, its path and its files. A file: its path and size. |
| Console and log | One panel with two tabs. Console: the editor's messages with times (opened, saved, packed, errors); it clears when a project opens. Log: the history log, which fills once games run in playtest (Stage 4). |
| Menus | The Mac menu bar: the app menu (About, Check for Updates…, Hide, Quit), File (New Project… Cmd+N, Open Project Folder… Cmd+O, Open Packed Project… Shift+Cmd+O, Save Cmd+S, Pack Project…, Close Project), Edit (so copy, paste and undo work in text fields), Window. The shortcuts work from floating panel windows too. |
| Quit | The app's own Quit (Cmd+Q) asks about unsaved changes. A quit from the Dock's menu or at logout cannot be stopped by the app, so it does not ask. |
| Home | The full logo, the app's name and version, New project, Open project folder, Open packed project, why the last open failed (if it did), and an update when there is one. |
| App icon | Three hexes of a board, two outlined in cream and one in red, on navy. |

### Builder's additions in Stage 1 (not named in the spec; easy to remove)

- **"Stage N" tags** on the empty folders, the board canvas and the Log tab, saying which stage fills them. Removed as the stages arrive.
- **The version on Home**, and **Check for Updates…** in the app menu.
- **Window > Dock All Panels.**
- **Pack as saved**, besides Save and pack, when packing with unsaved changes.
- **The zoom readout** on the board canvas, which resets the view.

## Questions for Caleb

- **Before Stage 5:** does "keep reference games out" cover short single-rule test scripts (like the Catan robber example already in `SPEC.md`), or only full recreations?

## Testing (Stage 1)

`npm run typecheck`, `npm run build` and `npm test` pass. The 33 Playwright tests check: IDs (shape, making them from names, refusals, renames through declared references only, lists of IDs, duplicates); the manifest (saved form, refusals, newer versions); packing (round trip, same bytes twice, hidden files, Finder-style zips, unsafe paths); projects on the in-memory folders (new project, refusing a used folder, saving only what changed and deleting what went, folders without a manifest, unpacking to "Name 2"); and the workspace in a browser (Home, a new project's tree, unsaved marker and Cmd+S, asking before closing, a folder that is not a project, pack and unpack, save before packing, dragging a panel out and docking it, letting go inside the dock, resizing a dock and remembering it, panning and zooming the canvas).

The desktop-only parts cannot run in those tests. The builder checked them by building the Linux version of the desktop app (the same code; Linux's WebKit in place of the Mac's) and driving it through WebDriver (tauri-driver), all passing: New project suggests Documents; the project folder is written by the native side; the window title names the project and shows ● for unsaved changes; Ctrl+S writes the manifest to disk and clears the ●; floating the project tree opens a window of its own that gets the project from the main window; a click in that window reaches the main window's properties; the panel leaves its dock while it floats; Dock closes its window and puts it back. Not checked here: the Mac's own file pickers, the Mac menu bar, the first install and updates. `mac-build.yml` builds the Mac app on GitHub for every branch push; the first release is the first real test of installing, and the release after it the first test of updating.
