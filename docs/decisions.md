# Decisions made by Claude Code

`SPEC.md` is Caleb's and says what the sandbox does. This file records the stage plan, Caleb's answers, and every choice left to the builder, so Caleb can read it, test it and change it. Anything about *what* the sandbox does that is not here or in `SPEC.md` is asked first.

## Build stages (proposed by Claude Code; Caleb: "full stage plan")

Macro to micro, with a test checkpoint at the end of each stage. Each stage starts with its open questions for Caleb. The plan can change as the build goes. (SPEC's "Next steps" says there is no fixed build order; Caleb chose to keep a full plan anyway.)

1. **Foundation:** the workspace (the board canvas behind docked windows that can float: project tree, properties, console and log); the project format (manifest, folders, JSON, CSV and script files, stable IDs that update on rename); new, open, save, pack and unpack; the Mac app, its updates and its releases; tests and workflows. **(built)**
2. **Board:** zones, cells of any polygon, nodes on centers, edges and vertices, channels, node and channel types with fixed properties, hex and square generators, snapping, saved cell layouts and path presets, the physical and logical layouts kept apart. **(built)**
3. **Things:** the one base object, faces, visibility and ownership, resources as counts on nodes, the component editor with templates, data tables with CSV import, assets by ID, placeholder art. **(built)**
4. **Time and playtest:** nestable stages, actor modes, stage ends, the event system with response windows, the history log, game end and victory checks; playtest mode (every seat hotseat with pass-the-device and per-player views, inspect, step through the log, set the seed, force a draw or roll). Rules here are properties only. **(built)**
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
| Manifest | `{ "format": "board-game-design-sandbox", "version": 1, "name": "…" }` (version 2 since Stage 2, below), two-space JSON with a final newline and a fixed key order, so git diffs stay small. A manifest from a newer app is refused with a message, never read wrongly. |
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
| Board canvas | Fills the workspace behind the docks. Stage 1 has an empty board with a dot grid and the origin marked: two-finger scrolling pans, pinching (or Cmd+wheel) zooms, dragging pans; the zoom readout resets the view. (Stage 2 makes it the board editor, below.) |
| Docks | Project tree on the left, properties on the right, console and log along the bottom between them. Each resizes by its inner edge (within set limits). |
| Floating | Drag a panel's header out of its dock (more than 24 points past its edge) and let go: it becomes a Mac window of its own where it was let go, and can go on another screen. The header's float button does the same without dragging. Let go inside its own dock, it stays. Its Dock button, or closing its window, docks it again; **Window > Dock All Panels** docks them all. Floating windows close with the project and come back where they were with the next one. |
| What is remembered | Dock sizes and which panels float, and where: for the app, not per project, between launches. |
| Project tree | (Stage 2 replaces the Boards and Types folders with the board's zones and types, below.) The project, then its six folders and the files in each. An empty folder shows the stage that starts filling it. Files outside the six folders (a README, say) are listed under Other files. |
| Properties | The project: its name (editable; Return or leaving the field keeps it, Escape puts it back), folder, format version and whether it is saved. A folder: what it holds, its path and its files. A file: its path and size. |
| Console and log | One panel with two tabs. Console: the editor's messages with times (opened, saved, packed, errors); it clears when a project opens. Log: the history log, which fills once games run in playtest (Stage 4). |
| Menus | The Mac menu bar: the app menu (About, Check for Updates…, Hide, Quit), File (New Project… Cmd+N, Open Project Folder… Cmd+O, Open Packed Project… Shift+Cmd+O, Save Cmd+S, Pack Project…, Close Project), Edit (so copy, paste and undo work in text fields), Window. The shortcuts work from floating panel windows too. |
| Quit | The app's own Quit (Cmd+Q) asks about unsaved changes. A quit from the Dock's menu or at logout cannot be stopped by the app, so it does not ask. |
| Home | The full logo, the app's name and version, New project, Open project folder, Open packed project, why the last open failed (if it did), and an update when there is one. |
| App icon | Three hexes of a board, two outlined in cream and one in red, on navy. (Since 0.2.1 the red hex is at the top right: Caleb, at the Stage 2 checkpoint.) |

### Builder's additions in Stage 1 (not named in the spec; easy to remove)

- **"Stage N" tags** on the empty folders, the board canvas and the Log tab, saying which stage fills them. Removed as the stages arrive.
- **The version on Home**, and **Check for Updates…** in the app menu.
- **Window > Dock All Panels.**
- **Pack as saved**, besides Save and pack, when packing with unsaved changes.
- **The zoom readout** on the board canvas, which resets the view.

## Stage 2: Board

### Caleb's answers (Stage 2)

| Question | Answer |
| --- | --- |
| Zones on the canvas | All on one canvas: "a visual representation of the size and intended layout of the physical game". |
| Nodes and cells | Cells optional: a node can stand free, off any cell. |
| Generators | Cells plus options (nodes and channels as chosen). Square and hex are not the only cell types; the games to accommodate are the reference set in `SPEC.md`. |
| Saved layouts and path presets | Both: kept in the project, and in a library every project can take from. |
| Units | Centimetres and inches. |
| Channels between zones | Zones can be channel ends too. |
| Undo in the board editor | Yes, undo and redo. |
| The plan | "Start Stage 2" on the plan: a hex generator, a rectangle generator, hand-drawn polygons, free nodes and channels, saved layouts placed as movable, turnable pieces, and **Connect touching cells** (offered as an addition; kept, since it was not dropped). Lengths stored in millimetres; each project in cm or in; a snapping step of 0.5 cm or ⅛ in that can be changed. |

**What the reference set needs of a board** (recorded as shapes only; the games stay out of this repository): flat-top and pointy-top hex grids; square grids with orthogonal and diagonal moves; grids of rectangular spaces with gaps between them (cards and tiles laid out); point-to-point maps (nodes and channels with no cells); tiles placed next to each other into a map; and nodes on cell edges and corners. None needs a triangle grid. Hand-drawn polygons cover any other shape.

### The board

| Item | Choice |
| --- | --- |
| The table | Every zone lies on one table at its physical size (Caleb). Lengths are kept in millimetres; the project's unit only sets how they are shown and typed, so switching units loses nothing. A length can be typed in either unit: `2.5`, `25mm`, `1 1/8 in`, `3"`. |
| Zones | A named rectangle on the table: a board, a player area, a market. It holds its cells, its nodes and the channels that start in it. Moving a zone moves what it holds; resizing it does not. A cell or free node moved into another zone joins that zone. |
| Cells | Polygons of three or more corners. A cell's colour is its own, or else its centre node's type colour. |
| Nodes | A point at a cell's centre, the middle of one of its edges, one of its corners, or free (Caleb: cells optional). A node on a corner or edge that touching cells share sits on all of them in the logical layout. Deleting a cell hands its shared nodes to a cell that still has the spot. Optional name (a city's name, say). |
| Channels | Join two nodes, a node and a zone, or two zones (Caleb). Each is shown to players or not: whether it is drawn is part of the physical layout (SPEC: what the player sees is stored apart from the logical layout). |
| Types | Node types and channel types, each with a name, an ID and a colour. A channel type also has a direction (both ways or one way) and an angle (any, orthogonal or diagonal) (SPEC: direction, one-way, orthogonal versus diagonal). Which pieces and actions a type allows or blocks needs things (Stage 3) and actions (Stage 4); scripts on types come with the language (Stage 5). |
| IDs | `zone.main_board`; cells, nodes and channels numbered after their zone: `cell.main_board_12`, `node.main_board_3`. Types and saved layouts are named: `node_type.land`, `layout.quad`. Any ID can be renamed in its properties; every reference follows. |
| Physical and logical | Kept in separate files (SPEC): the logical file says which cells, nodes and channels there are, which cells each node sits on, and what each channel joins; the layout file says where everything is and how it looks. |

### Board files

| File | Holds |
| --- | --- |
| `boards/<zone>.json` | The logical layout: `id`, `name`, the cell IDs, the nodes (`id`, `name`, `type`, the `cells` they sit on) and the channels (`id`, `type`, `from`, `to`). |
| `boards/<zone>.layout.json` | The physical layout: the zone's `rect` (x, y, width, height in mm), each cell's `points` and `fill`, each node's place (`at`: `center`, `edge` or `vertex` with its `cell` and `index`, or `free` with its `pos`), and whether each channel is `shown`. |
| `types/node/<name>.json`, `types/channel/<name>.json` | One type each. |
| `boards/saved/<name>.json` | A saved layout: cells, nodes and channels with keys local to the layout, so it can be placed any number of times. |
| `manifest.json` | Format version 2 adds the project's `unit` (`cm` or `in`) and snapping step `snap` (in mm). A version 1 project opens in centimetres with a 0.5 cm step and is written as version 2 when next saved. |

Files are written the same way every time (fixed key order, short number lists on one line), and a file whose content did not change is not written, so git shows only real changes. A board file that cannot be read (broken JSON, a duplicate ID, a missing partner file) is listed in the tree under **Could not be read**, explained in the console, kept exactly as it is on every save, and its name stays taken. Channels whose ends are missing and unknown types are reported in the console when the project opens.

**The library** (Caleb: both) is a folder of the app's own: `~/Library/Application Support/com.croswellindustries.boardgamedesignsandbox/library`, with `layouts/<name>.json` (a saved layout and the types it uses) and `channel_types/<name>.json` (path presets). **Copy to the library** asks before replacing an item with the same file name. **Copy into this project** brings a layout's types along, except a type whose ID the project already has, which the layout then uses; a layout or preset whose ID is taken gets a new one.

### The editor

| Item | Choice |
| --- | --- |
| Tools | A toolbar at the top left of the canvas: Select (V), Zone (Z), Cell (C), Node (N), Channel (L), Generate a grid (G), the snapping switch, Undo and Redo, and the types new nodes and channels get. A line under it says how the current tool works. |
| Zone tool | Drag out a rectangle, then name it. The tool goes back to Select. |
| Cell tool | Click the corners; finish by clicking the first corner, pressing Return or double-clicking. Backspace takes back the last corner, Escape drops the cell. Dragging draws a rectangle cell. |
| Node tool | A click within 12 points of a cell's centre, edge middle or corner places a node there; anywhere else in a zone, a free node. A second node on the same spot is refused. |
| Channel tool | Drag from a node, or a zone, to another. Over a cell with a centre node, the end is that node. A channel from a node to itself, or a second channel between the same two ends, is refused. |
| Select tool | Click selects, Shift+click adds or removes; a click on a zone's empty space selects the zone. Dragging on empty space, inside a zone or not, selects what is wholly inside (a whole zone stands for what it holds). Dragging a selection moves it; a click on one of several selected things selects it alone. A selected zone has handles to resize it. Arrow keys nudge by the snapping step (Shift: ten steps); [ and ] turn by 15° (Shift: 5°); Cmd+D duplicates; Delete or Backspace deletes; Escape clears. |
| Snapping | On at first, to the project's step (set in the project's properties). While drawing, a point snaps to a nearby corner first, then to an edge, then to the grid; the snap is marked on the canvas. Option held turns it off for a moment. When the unit is changed, a step that is still the old unit's default (0.5 cm or ⅛ in) becomes the new unit's; a step set by hand stays. |
| The view | Two-finger scrolling pans; pinching or Cmd+scroll zooms (a mouse wheel's notch is capped at about 35%); Space+drag or the middle button pans. The zoom readout fits the whole table in view. Opening a project fits its board. Choosing a zone in the tree selects it and brings it into view when it is not. The dot grid's spacing reads well in the project's unit. |
| Grid generator | From the toolbar, a zone's properties or G, for the selected zone. Hexes (flat or pointy top, size across the flats, a hexagon of rings or rows and columns) or squares and rectangles (width, height, gap, columns, rows). Nodes on centres, edges and corners, and channels between neighbours (orthogonal and diagonal on rectangles) and along edges, each with its own type. Neighbour and along-edge channels run through the edge nodes on the way when there are some (centre, edge node, centre; across a gap, through both facing edge nodes). A live count and size, and a warning when the grid is bigger than the zone. The grid is placed in the middle of the zone, at most 2,500 cells at a time. |
| Undo and redo | Every board edit undoes with Cmd+Z and redoes with Shift+Cmd+Z (or Cmd+Y), or from the toolbar, up to 200 steps, from floating panels too. In a text field the keys stay the field's own. The Edit menu's Undo and Redo stay the Mac's own, for text fields; for the board, use the keys or the toolbar. |
| Saved layouts | Select cells, nodes or a zone and **Save as a layout**. **Place on the board** follows the pointer with an outline; [ and ] turn it; a click places it (Shift+click places another). |
| Project tree | Zones (with counts of cells, nodes and channels), Saved layouts, Node types and Channel types (with how many use each, and a + to add one), Could not be read; then Templates, Rules, Data tables and Assets, Other files, and the Library (every project) with its saved layouts and path presets. |
| Properties | Project: name, unit, snapping step. Zone: name, ID, size, position, what it holds, Generate, Duplicate, Connect touching cells, Save as a layout, Delete. Cell: ID, zone, shape, colour, the nodes on it, Add a centre node. Node: ID, name, type, place, cells, channels. Channel: ID, type, ends, shown to players, Reverse. Several things: their types and colours together. Types: name, ID, colour, and for channel types direction and angle, how many use it, Copy to the library. Saved layouts and library items: what they hold, Place, Copy, Delete. |
| Drawing | Zones are cream sheets with a navy name tab; cells are filled with their colour; channels are lines in their type's colour, dashed when hidden from players, with an arrowhead when one way; nodes are circles (squares when free), with names when zoomed in. Red marks the selection. New types take colours in a fixed order, red last, and node and channel types do not share one. |

### Builder's additions in Stage 2 (not named in the spec or by Caleb; easy to remove)

- **Connect touching cells:** channels between the centre nodes of cells that share an edge (offered with the plan, and kept).
- **Duplicate** (Cmd+D), **turning** ([ and ]) and **nudging** (arrow keys) of anything selected.
- **Area selection** by dragging on empty space.
- **Add a centre node** to cells that have none.
- **Reverse** a channel's ends.
- **A cell's own colour**, **node names**, and **type colours**.
- **Snapping to corners and edges** as well as the grid.
- The **Could not be read** group in the tree.

### Stage 2 checkpoint (Caleb's findings; held for Stage 3's release)

Caleb: "Hold for Stage 3". The fixes were not released on their own; they ship with Stage 3.


| Finding | Fix |
| --- | --- |
| A square grid with centre, edge and corner nodes looked like one fully linked lattice: neighbour channels ran straight over the edge nodes between squares without joining them. | Caleb: "Route through edge nodes". A neighbour channel is now centre → edge node → centre, two channels per pair, as along-edge channels already were; on hexes too. A test checks that no generated channel passes over a node it does not join. |
| Zones could be selected only in the tree, not on the canvas. | A click on a zone's empty space selects it (before, only its name tab and border did). A drag there still selects an area. |
| Caleb: turn the logo 120° so the red hexagon is at the top right instead of the bottom. | The app mark, the favicon and the Mac icon turned 120° counter-clockwise: the red hex is now at the top right, the outlined hexes at the top left and the bottom. |

Still as before: cell outlines are drawn through every corner and edge node, and the three kinds of node look alike. Diagonal neighbour channels pass over the corner node they cross, and **Connect touching cells** joins centres directly, over a shared edge node. Each is left as it is until Caleb says otherwise.

## Stage 3: Things

### Caleb's answers (Stage 3)

| Question | Answer |
| --- | --- |
| Thing kinds | Built-in kinds plus your own: card, piece, token, die and tile, with fitting editor defaults, and kinds Caleb names that work the same way. |
| Zone art | Zones can show art: an image or a designed component (a player mat, say) as the zone's board, at its physical size. Things on its nodes sit on top. |
| Starting setup | In the editor, in Stage 3: things and their copies are placed on nodes as the starting position. Rules can change it later. |
| How a node holds things | The node type sets it: stack, bag, hand or spread. |
| Player areas | Draw once, copy per seat: the game has a player count range; the editor shows a copy of a per-seat zone for each seat, and each copy's things belong to that seat. (This answers the per-seat question that was listed for Stage 4.) |
| Allow and block | Node and channel types can name kinds, specific components and tags. |
| Resources | Optional limits: a resource has a name, colour and icon; a node can set a lowest and highest count for it, or leave it open. |
| Release of the Stage 2 fixes | Hold for Stage 3. |
| Split | One stage (3a and 3b were offered). |

### The plan (approved: "One stage")

1. **Components and templates.** A template sets the kind, the physical size, the faces and the fields. Each component is a row in its template's table, with its own ID (`card.ocean_city`), name, tags, number of copies and field values. Built-in kinds come with defaults (a card has a front and a back; a die has six faces numbered 1 to 6); Caleb's own kinds work the same way. Faces are named, one shows at a time, and each can have its own art and data. Each component has a default visibility (owner, everyone or no one); a face-down card shows its back.
2. **Component editor:** a visual designer for each face of a template. Text, images and shapes, placed at real size in cm or in. Text and images can be fixed or filled from a field. Standard card sizes as presets, plus a custom size *(builder's choice)*.
3. **Data tables:** one row per component and one column per field; rows added and removed; CSV import. Saved as CSV in `tables/`.
4. **Assets:** PNG, JPG, SVG and font files imported into `assets/`, each with an ID. Templates refer to art by asset ID. Sound files are allowed but not used yet.
5. **Placeholder art:** a face with no art shows a coloured shape with the component's name.
6. **Resources:** name, ID, colour and icon. Nodes hold starting counts, with an optional lowest and highest count per node.
7. **Node and channel types:** a node type's holding style (stack, bag, hand or spread); allow and block lists of kinds, components and tags.
8. **Players:** a lowest and highest player count; seat names and colours, so pieces can show their player's colour *(builder's choice)*. A per-seat zone is drawn once and the editor shows a copy for each seat; each copy can be moved and turned on its own, changes to the original apply to every copy, and the things in a copy belong to that seat.
9. **Starting setup in the editor:** drag components onto nodes, set copies and starting resource counts; nodes show their things in their holding style. Saved per zone as `boards/<zone>.start.json`, apart from the logical and physical layouts.
10. **Zone art:** an image or a designed component, shown at physical size behind the zone's cells.
11. **Format version 3**, with older projects brought forward. Then tests, docs, version 0.3.0, and ask before merging.

**Not in Stage 3:** CSV export, print export, sounds on events, and rule behaviour beyond fixed properties.

### Things

| Item | Choice |
| --- | --- |
| Kinds | Card, piece, token, die and tile are built in (`kind.card` and so on) and cannot be renamed or deleted. A kind of one's own (`kind.ship`) has a name only and works the same way. A name that already starts other IDs (zone, node, template, asset and the rest) or is one of the language's words (player, seat, stage, rule) cannot be a kind. |
| Templates | `template.<name>`: a kind, a size, an outline (rectangle with a corner radius, ellipse or flat-top hexagon), a colour, who sees its face (everyone, at first), its fields and its faces. New templates take their kind's defaults: a card is 63 × 88 mm with a front and a back; a piece a 16 mm disc in its owner's colour; a token a 25 mm disc with two sides; a die a 16 mm square with faces 1 to 6, each showing `{face}`; a tile 50 × 50 mm with two sides; a kind of one's own 40 × 40 mm with a front. |
| Card sizes | Presets for cards: Poker 63 × 88, Bridge 56 × 87, Tarot 70 × 120, Mini 44 × 63, Mini Euro 44 × 67, Euro 59 × 92, Square 63.5 × 63.5 mm, plus any size typed in. Taken from the printers' size guides of PrintNinja, The Game Crafter and MakePlayingCards. |
| Components | IDs from the kind, not the template: `card.harbour`, so a deck's cards read as cards wherever they are named. Changing a template's kind, or renaming a kind of one's own, renames its components, and every reference follows. Each has a name, how many copies the game has, tags (lowercase words with underscores), who sees its face (the template's, or its own), and its field values. |
| Fields | Text, number or image (an image field holds an asset ID). Text elements show a field as `{key}`; built in are `{name}`, `{id}`, `{face}`, `{copies}`, `{tags}` and `{visibility}`. With no component chosen, the editor shows a field as `[Field name]`. Renaming a field's key updates the text that names it. A field can belong to one face, as a note for now. |
| Faces | Named; the first is the one up as usual. Each has a background: the template's colour, the owning seat's colour, or a colour of its own. A face with nothing on it shows a placeholder: its colour with the component's name (and the face's name, when there are several) (SPEC: placeholder art). Renaming or deleting a face updates the starting things that name it. |
| Data tables | One CSV per template: the columns `id`, `name`, `copies`, `tags`, `visibility`, then the fields. Columns the app does not know are kept as they are, with a note in the console. **Import CSV…** matches columns to fields by key or by name; a column that matches none becomes a new field (a number field when every value is a number); a row with an ID already in the table updates it, the rest are added. Separators `,`, `;` and tab are recognised. |
| Assets | Images (PNG, JPG, SVG), fonts (TTF, OTF, WOFF, WOFF2) and sounds (MP3, WAV, OGG, M4A, AAC, FLAC; kept for later, nothing plays them yet) imported into `assets/`, each with an ID from its file name (`asset.island`). The index `assets/assets.json` keeps each asset's ID, file and a fingerprint of its bytes, so a file renamed in Finder is found again; a file put in the folder by hand gets an ID when the project opens. Importing a file whose bytes are already there is skipped; a name already taken gets a number (`island 2.png`). |
| Resources | `resource.<name>`: a name, a colour and an icon (one of 20 built-in icons, or an image asset). A node starts with counts of them and can have a lowest and highest count, each optional (Caleb). A count outside a node's limits is refused. |
| Holding | A node type holds things as a stack (the top one shows), a bag (hidden, drawn at random), a hand (fanned out) or a spread (side by side) (Caleb). A node with no type is a stack. |
| Allow and block | Node and channel types list kinds, components and tags they allow and block (Caleb). A block always wins; an allow list that names anything lets in only what it names. A starting thing a node's type does not take is refused, with the reason in the console. |
| Players | A lowest and highest player count (2 to 4 at first, up to 12) and a seat for each player up to the highest, with a name and a colour. Kept in `manifest.json`, like the unit, so undo does not cover them. |
| Per-seat zones | A zone marked **per seat** is drawn once; each seat from 2 up gets a copy on the table, beside the one before it, 20 mm apart, until it is moved or turned (Caleb: draw once, copy per seat). The zone itself is seat 1's. What the zone holds is defined once, on the zone, and every copy shows the same, owned by its seat. |
| Starting things | A node's list of what it holds when the game starts, top first: a component with a number of copies, or every component of a template (each as many times as its copies). Each can be turned to another face (a deck face down shows its backs) and, in a shared zone, belong to a seat. Dropping the same component again adds to its copies. |
| Zone art | An image asset, fitted inside the zone; or a component (a board or a mat), drawn at its real size in the zone's middle, in the seat's colour on a per-seat zone (Caleb). Cells are drawn lighter over art. |

### Things files

| File | Holds |
| --- | --- |
| `types/kind/<name>.json` | A kind of one's own: `id`, `name`. |
| `types/resource/<name>.json` | A resource: `id`, `name`, `color`, `icon`. |
| `templates/<name>.json` | A template: `id`, `name`, `kind`, `size` (mm), `shape`, `corner`, `color`, `visibility`, `fields`, and `faces` with their `background` and `elements` (each with its `rect` in mm: x, y, width, height). |
| `tables/<name>.csv` | The template's components, a row each. A table is the template's only while `templates/<name>.json` exists; a CSV with no template is left alone, shown under Other files, and its name stays taken. |
| `assets/assets.json` and the asset files | The index (`id`, `file`, `hash`) and the files themselves. |
| `boards/<zone>.start.json` | What the zone's nodes hold when the game starts: `things` (a `component` with `copies`, or a `template`, each with `face` and `owner` when set) and `resources` counts, per node. Kept apart from the logical and physical layouts. Written only when some node holds something. |
| `boards/<zone>.json` | Gains `per_seat` and each node's `limits` (`[lowest, highest]` per resource, `null` for none), when set. |
| `boards/<zone>.layout.json` | Gains `art` and `seat_copies` (`[x, y, degrees]` for seats 2 and up), when set. |
| `types/node/*.json`, `types/channel/*.json` | Gain `holds` (when not a stack), `allow` and `block`, when set. |
| `manifest.json` | Format version 3 adds `players`: `min`, `max` and the `seats` with their `name` and `color`. A version 2 project opens with 2 to 4 players and is written as version 3 when next saved. |

Keys added in Stage 3 are written only when they are set, so the files of a Stage 2 project stay byte for byte the same until something new is added to them. A template, table, start file or asset index that cannot be read is listed under **Could not be read** and kept as it is, as board files are; a template and its table go together.

### The editor (Stage 3)

| Item | Choice |
| --- | --- |
| Bottom dock | The console and log, the component editor and the data table share the bottom dock as tabs. Any of them can be dragged out to float, in a window of its own on the Mac. **Component editor** and **Data table** in a template's properties bring their tab forward and make the dock tall enough to work in. |
| Component editor | A template's face at its real proportions on a light grid, filled with a chosen component's data (or the field names). Tabs for its faces, with + to add one. **Text**, **Image** and **Shape** add an element in the middle. A click selects (Shift adds); dragging moves, in steps of 0.5 mm (cm projects) or 1/32 in (inch projects), Option held for none; corner handles resize. With the editor focused: arrows nudge a step (Shift: ten), Cmd+D duplicates, Delete deletes, Escape clears; these keys then leave the board alone. Zoom with the buttons or Cmd+scroll; **Real size** shows it at 96 points to the inch. |
| Data table | The template's rows with a small picture of each, and cells that keep a change on Return or when left. Image fields are a choice of image assets; visibility a choice with the template's as the default. **Add a row**, **Import CSV…**, **Duplicate** and **Delete** for the selected row, and + **Field** to add a column. Counts of rows and copies. |
| Project tree | After the types: **Templates** (+ for a template of any kind; each opens to its components), **Kinds** (+ for a kind of one's own), **Resources** (+), **Assets** (+ imports files) and **Players**. The Templates, Data tables and Assets folders are no longer listed as folders; files in them that are not part of a template or the asset index show under Other files. |
| Properties | Template: name, ID, kind, size (with the card presets), outline, corner, colour, who sees it, faces (rename, order, background, delete), fields (name, key, type, face, order, delete), Component editor, Data table, Duplicate, Delete. Component: its faces, name, ID, copies, tags, who sees it, field values, where it starts. Kind, resource (colour and icon), asset (a preview, its file, size and uses), players (counts, seat names and colours). Elements: position, size, and their own settings (text, font, size, weight, alignment and colour; picture from a field or an asset, and fit; shape, fill, outline), order, Duplicate, Delete. Zone: per seat, art. Node: what it starts with (copies, face, owner, order) and its resources with limits. Node type: holding, allows, blocks. Channel type: allows, blocks. A seat's copy: its position and turn. |
| On the board | Things are drawn at their real size on their nodes (never under 12 points across, so they stay visible zoomed out): a stack shows its top one with edges beneath and a ×N count; a bag is a pouch with a count; a hand fans out up to 7; a spread lies in a row of up to 10, with +N for the rest. A node over things is drawn as an outline. Resource counts sit under a node as chips in the resource's colour. |
| Seat copies on the board | Drawn under the zones, with a dashed border; the tab names the zone and the seat, with the seat's colour (the zone's own tab names seat 1). A copy is selected and dragged by its tab or edge, turned with [ and ] (Shift: 5°) or **Turn left** and **Turn right** (90°), and nudged with the arrows. A node clicked on a copy selects the zone's own node. Channels to other zones are drawn from the zone only. |
| Dragging things | A component in the tree can be dragged onto a node, or onto what a node holds, to start the game there; the node is marked while it is over it. Dropped elsewhere, the console says to drop it on a node. In a floating panel window, use the node's **Add…** instead. |
| Deleting | Deleting a template, component, resource or asset that something uses asks first and says what is cleared. |

### Builder's additions in Stage 3 (not named in the spec or by Caleb; easy to remove)

- **Every component of a template** as one starting entry.
- **A seat as owner** of starting things in shared zones (pieces of each colour on a shared board).
- **A face up** chosen per starting entry.
- **Seat names and colours**, and the **seat colour** as a fill for faces and shapes.
- **Duplicate** for templates, components and elements, and **ordering** of elements, faces and fields.
- **Thumbnails** in the data table and **previews** in the properties panel.
- **A field that belongs to one face** (recorded only).
- **Resource icons** from a built-in set.

## Stage 4: Time and playtest

### Caleb's answers (Stage 4)

| Question | Answer |
| --- | --- |
| Moves in a playtest | Channels, plus free move: a moved thing follows a channel, its direction and the types' allow and block lists; a playtest switch lets the designer move anything anywhere. |
| One action | The player ends each action: the acting player's changes add up to one action until they press End action. |
| Response windows | A stage setting: a stage can say its actions open a window; before each action there resolves, the other seats in turn see it and may respond with changes of their own, or pass. |
| Views | Both, switchable: a view menu offers Everything and each seat; seat views use the pass-the-device screen, Everything skips it. |
| Shuffling | A node setting: a node, or its type, can be shuffled at the start, with the playtest's seed, recorded in the log. |
| Ownership | Seat zones claim it: moving a thing into a seat's copy of a zone makes that seat its owner; moving it into a shared zone keeps its owner. |
| Split | One stage ("One stage, everything is a go"; 4a and 4b were offered). |
| Seeing faces (asked while building) | Owners see their own: a seat always sees the front of things it owns, even face down; other seats see the face that is up if its visibility allows, else its back. A card drawn face down into a hand is readable by its holder only; flipping it face up shows it to all. |
| More outcomes (asked while building) | Both added: an outcome that ends the game with no winner (a draw), and a condition met when only one seat is left in play. |
| Stages inside stages (asked while building) | A fifth actor mode, the seat of the stage above: the default for a stage inside another; a stage at the top level cannot use it. |

### The plan (approved: "One stage, everything is a go")

1. **Stages:** a tree of stages, edited in a Stages group in the project tree, with each stage's settings in the properties panel. A stage has an ID (`stage.turn`), a name, its child stages in order, and how often it runs: once, a set number of times, or until the game ends. Saved in `stages.json` next to the manifest *(builder's choice)*.
2. **Who acts** (SPEC's four modes, as properties): fixed rotation (each seat in seat order); dynamic order (the first seat moves on by one each time the parent stage runs again, or the seats go in the order of their markers along a track of nodes the designer picks: the builder's reading of SPEC's "track"; other orders wait for scripts); simultaneous (every seat acts, one after another behind the pass screen; a setting keeps their changes secret until all are done, then reveals them); automatic (no one acts; in Stage 4 it is logged and play moves straight on, and Stage 5's rules give it something to do).
3. **Stage ends** (SPEC's list): after a set number of actions; when every seat has passed (play goes around again, skipping seats that passed); when the player presses End turn; when a node runs empty or a resource count reaches zero. A stage with stages inside ends when its last one ends.
4. **Response windows:** in a stage with windows on, an action stays pending, shown to everyone, after End action; each other seat in turn may respond with an action of its own or pass; responses resolve first, then the action. A change that no longer fits (its thing has gone) is skipped and logged *(builder's choice)*.
5. **Game end and victory** (from SPEC's examples), each checked after every action unless it names a stage to be checked at the end of. Conditions: a resource count reaches a value (on a node, or on each seat's copy of it); a node runs empty or holds a number of things; a stage has run a number of times; the same position comes up a number of times. Outcomes: the seat concerned wins; it loses and is out (turns skip it); everyone wins or loses together; the highest or lowest count of a resource wins. Ties share the win *(builder's choice)*.
6. **The engine:** TypeScript apart from the editor, so Stage 5's interpreter, the exported player and later online play use it. Every copy becomes its own object; every change is a log entry; every action announces a before and an after event; shuffles, draws and rolls use a seeded generator; each seat gets a filtered view.
7. **Playtest mode** in the main window: Playtest in the top bar asks for the number of seats (within the game's range) and a seed, then the board shows the live game. The design never changes; Stop ends it. Not saved (saved games are Stage 8).
   - By hand: drag a thing to another node (checked against channels, their direction, allow and block lists, holding and resource limits); flip to another face; roll; shuffle; draw; change a resource count; End action, Pass and End turn. Free move lifts the channel and type checks.
   - Only the seat or seats whose turn it is can act, and whoever is responding in a window *(builder's choice)*.
   - Views: Everything, or one seat; seat views show the pass screen when the device should change hands.
   - Inspect: clicking anything shows its full state in the properties panel.
   - The log in the Console and log panel, grouped by stage and action; step back and forward through it (Cmd+Z steps back one action); a change made while stepped back drops what came after, after asking.
   - Force a draw or roll: choose the card or face instead of a random one, marked as forced in the log.
8. **Shuffled at the start** on node types and nodes, with the seed; **ownership** passes to a seat when a thing enters that seat's copy.
9. **Format version 4**, with older projects brought forward. Then tests, docs, version 0.4.0, and ask before merging.

**Not in Stage 4:** scripts (Stage 5); the graph queries, boards changing during play, negotiation and bidding (Stage 7); bots and saved games (Stage 8).

### Time

| Item | Choice |
| --- | --- |
| Stages | `stage.<name>`, a name, who acts, how many times it runs, when a turn in it ends, response windows, and the stages inside it in order. A new stage at the top goes around the seats in fixed rotation until the game ends; a new stage inside another is the seat of the stage above, once. A stage's ID comes from its name when it is made and changes only by renaming the ID. |
| Who acts | Fixed rotation; dynamic order (the first seat moves on by one each time the stage runs again, or by track: the seats in the order of their markers along the track's nodes, first to last, a marker being a chosen component or template, or anything the seat owns); simultaneous (every seat acts, one after another; **Secret** keeps each seat's changes hidden from the others until all are done); automatic (no one: logged, and play moves on); the seat of the stage above (Caleb). A stage at the top cannot use the last. |
| A turn ends | After a number of actions; when the player ends the turn; when every seat has passed (with an optional most actions in one turn; play goes around again, skipping seats that passed); when a node runs out (no things, or a resource count at zero; on a per-seat zone, each seat's own copy). A stage with stages inside ends when its last one ends. |
| Runs | A number of times each time the stage above runs, or until the game ends. |
| Response windows | A stage setting (Caleb). After End action, the action is pending and shown to every seat; the other seats in turn may respond with an action of their own, or pass; responses resolve first, then the action. |
| Game end | `game_end.<name>`: what it looks for (a resource count reaches a value, a node holds a number of things, a stage has run a number of times, the same position comes up again, only one seat is left in play), when it is looked at (after every action, or each time a run of a chosen stage ends), and what follows (the seat concerned wins, or is out; everyone wins together, or loses together; no winner; the highest or lowest count of a resource on a per-seat node wins). |
| Shuffled at the start | A node type can be shuffled at the start; a node can follow its type, or say shuffled or in order for itself (Caleb: a node setting). |

### The playtest

| Item | Choice |
| --- | --- |
| The engine | `src/lib/engine/`: TypeScript with no editor in it, for Stage 5's interpreter, the exported player and later online play. Every copy of every component becomes a thing of its own; every change is an entry in the log; actions are announced before and after; shuffles, draws and rolls use a generator seeded from the playtest's seed (sfc32 seeded by xmur3). A game is its seats, its seed and its steps; what a seat sees is worked out from them each time. |
| Starting | **Playtest** in the top bar asks for the number of seats (within the game's range) and a seed (a new one each time, or typed). Nodes set to shuffle are shuffled with it, and the log says so. Nothing in a playtest is saved; **Stop** ends it and the design is as it was. |
| Acting by hand | Drag a thing to another node (checked against channels, their direction, allow and block lists, holding and resource limits, unless **Free move** is on); drag a resource chip to move 1; in the properties panel: turn a thing to another face or turn it over, roll it, move it, draw from a node, shuffle a node, change a count. The changes add up to one action until **End action** (Caleb); **Take back** drops them. **Pass** and **End turn** where the stage allows them. |
| Forcing | A draw or a roll can name the thing or the face instead of a random one; the log marks it as forced. |
| Ownership | A thing moved into a seat's copy of a per-seat zone becomes that seat's; moved into a shared zone, it keeps its owner (Caleb). |
| Seeing | Owners see their own: a seat sees the front of what it owns, even face down; other seats see the face that is up if its visibility allows, or else the back (Caleb). Face down means showing a face named Back. |
| Views | **View** in the top bar: Everything, or one seat (Caleb: both, switchable). A seat's view shows only what that seat may know, on the board, in the inspector and in the log. When play moves to another seat while a seat's view is shown, a cover asks to pass the device. |
| Inspect | Clicking a thing or a node shows its full state in the properties panel, with what can be done to it there. |
| The log | The **Log** tab of the Console and log panel opens when a playtest starts: each step with its stage, its action and its changes. **Step back** and **Step forward** (or Cmd+Z and Shift+Cmd+Z), or click a step, to see the game as it was then; acting from an earlier step asks before dropping the steps after it. |

### Time files

| File | Holds |
| --- | --- |
| `stages.json` | Next to the manifest: `stages`, each with `id`, `name`, `actors` (`rotation`, `dynamic`, `simultaneous`, `automatic` or `above`), `order` (`track` when not by rotation), `track`, `marker`, `secret`, `runs` (a number or `until_game_ends`), `end` (`by`: `actions` with `count`, `choice`, `passed` with an optional `count`, or `empty` with `node` and an optional `resource`), `responses` and the `stages` inside it; and `game_end`, each with `id`, `name`, `kind`, its `node`, `resource`, `compare` (`at_least` or `at_most`), `value` or `stage` as its kind needs, `check` (`after_every_action` or a stage's ID), `outcome`, and `score_node` and `score_resource` for the highest or lowest count. Written only when there is a stage or a condition. Settings at their defaults are left out; settings that do not apply at the moment (a track while the order is by rotation) are kept, so switching back finds them. A `stages.json` that cannot be read is listed under **Could not be read**, kept as it is, and the stages cannot be changed until it is mended. |
| `types/node/*.json` | Gain `shuffle: true` when the type is shuffled at the start. |
| `boards/<zone>.start.json` | A node gains `shuffle` (`true` or `false`) when it says so itself rather than following its type. |
| `manifest.json` | Format version 4. The manifest itself is the same; a version 3 project opens unchanged and is written as version 4 when next saved. |

### Builder's additions in Stage 4 (not named in the spec or by Caleb; easy to remove)

- **`stages.json` at the project's top level**, next to the manifest.
- **A channel between two per-seat zones** stays inside one seat: a seat's copy connects to the same seat's copy.
- **Things for seats that are not playing** (a per-seat zone's copies past the number of seats, or a shared zone's things owned by such a seat) are left out of the playtest, with a note in the console.
- **A pending action is shown before it resolves**, to every seat, while a response window is open.
- **Responses do not count** towards the responding seat's actions in a turn.
- **No response windows in secret simultaneous stages**, and **Secret** applies only to a stage with no stages inside it.
- **A simultaneous stage with stages inside** runs them for one seat after another.
- **Forced draws and rolls** take no number from the generator, so the rest of the game's randomness stays as it was.
- **A hidden thing** shows its template's back face, or a plain navy back with ? when the template has none.
- **Bags hide what they hold** from every seat; the Everything view sees it.
- **Conditions on a shared node** concern the seat that acted last; **ties share the win**.
- **End turn** is offered in stages that end by the player's choice or when every seat has passed, and always under Free move.
- **Counts with no lowest limit** may go below zero.
- **Cmd+Z during a playtest** drops the last change of the action being made, or else steps back; Shift+Cmd+Z steps forward.
- **When the stages go round 1,000 steps with no one acting**, the action that led there is refused with a note in the console (a guard against stages that never give anyone a turn); at the start, the playtest does not start.
- **The pass-the-device cover** shows only when play moves to another seat while a seat's view is shown; choosing a view by hand shows none.
- **A corner mark** on a thing whose front is shown while its back lies up: a face-down thing in its owner's view and in Everything.
- **In the Everything view** the person at the device acts as the seat whose turn it is; with no stages, **Act as** picks the seat.
- **The design is locked during a playtest**: edits and the players are refused with a note; the unit, snapping and the project's name can still change.
- **The properties panel becomes the playtest's inspector** while a playtest runs.

## Stage 5: The language

### Caleb's answers (Stage 5)

| Question | Answer |
| --- | --- |
| Test rules from the reference games | Same shape, made up: the repository holds only rules with made-up names and numbers that have the same structure as a reference rule; reference rules stay in Caleb's private testing. (This answers the question left open before Stage 5.) |
| How rules name things | Thing, plus one type per kind: `Thing` is any thing; `Card`, `Piece`, `Token`, `Die`, `Tile` and kinds of one's own (`Ship`) are kinds of Thing, so a rule can take any thing or only cards. |
| Rules on things | Yes, on templates too: a rule on a template applies to each of its components, a rule on a component to that one only; inside it the thing is `self`, and the rule's own `if` says where the thing must be for it to apply. |
| Players' actions | By hand, plus named actions: hand moves stay, rules react to them and can refuse them; a game can also name actions, each with a condition and an effect, offered as buttons when allowed. |
| Properties | Declared, with a type: each property is declared once (on a type, a template, a component, players, nodes or the game) with a type and a starting value, so the editor checks and completes it. Template fields stay read-only data. |
| Answering an ask | On the board and a list: the choices are marked on the board and listed in a panel; click either, with Done when several are to be chosen. |
| Split | One stage. |
| Keywords and plan | "Approve the plan". |
| Moves made by rules (asked while building) | No channel needed: a rule can move a thing between any two nodes. Node types' allow and block lists and resource limits still apply; moves by hand still follow channels. |

### The keywords (approved: "Approve the plan")

Each keyword has one meaning and no synonym (SPEC: STE vocabulary rules), and maps to one block in Stage 6. The list can grow when a rule proves hard to write (SPEC: Next steps).

| Keyword | Its one meaning |
| --- | --- |
| `on` | Starts a rule that runs as the event happens; its changes are part of the event. |
| `before` | Starts a rule that runs in the response window, before the event takes effect. |
| `after` | Starts a rule that runs once the event and its `on` rules are done. |
| `action` | Names something a player can do, offered as a button while its `if` holds. |
| `define` | Names a reusable piece of rules (a library function), called by its name. |
| `return` | Ends a `define` here, giving back the value that follows, if any. |
| `property` | Declares a property with its type and starting value. |
| `self` | The stage, type, template or component the rules are written on. |
| `if` | Do what follows only when the condition is true (also a rule's or an action's condition). |
| `else` | What to do when the `if` before it is false. |
| `for each` | Do the block once for every item of a list. |
| `repeat` | Do the block a number of times. |
| `while` | Do the block again for as long as the condition is true (capped). |
| `and`, `or`, `not` | Both are true; at least one is true; the opposite. |
| `yes`, `no` | The two values of a YesNo. |
| `nothing` | No value: no owner, or the top of an empty node. |
| `is` | Has this type (never "equals"; that is `==`). |
| `in` | Is one of the items of a list. |
| `where` | Keeps only the items of a list for which the condition is true. |
| `it` | Inside `where`, the item being looked at. |
| `of` | In a type, what a list holds (`List of Card`). |
| `move` | Puts things on top of another node. |
| `flip` | Changes which face is up: to the next face, or to the one named. |
| `roll` | Turns dice to faces picked by the seeded generator. |
| `shuffle` | Puts a node's things in an order picked by the seeded generator. |
| `add` | Raises a resource count on a node. |
| `remove` | Lowers a resource count on a node (things are moved, never removed). |
| `to` | Where a move, flip or add goes. |
| `from` | What a remove or a choose takes out of. |
| `note` | Writes a line in the log. |
| `ask` | Pauses the rules until a player answers. |
| `choose` | How many items the player picks, and from what. |
| `chosen` | What the last `ask` got: a list, or the one item when one is chosen. |
| `pass` | The acting player passes. |
| `end` | Ends the turn, a stage's run, or the game, now. |
| `win` | These players win, and the game ends. |
| `lose` | These players lose and are out; turns skip them. |
| `refuse` | In a `before` rule: the event does not happen, with the reason shown. |

**Symbols** carry the rest of the structure (SPEC): indentation and `:` for blocks, `#` for comments; `=`, `+=` and `-=` to set; `==`, `!=`, `<`, `<=`, `>` and `>=` to compare; `+`, `-`, `*` and `/`; `( )` for an event's or a function's details, `[ ]` for lists, `.` for paths.

**Built-in names** (the starter library, not keywords; a game can define its own):

- Types: `Thing`, with `Card`, `Piece`, `Token`, `Die`, `Tile` and kinds of one's own; `Node`, `Zone`, `Player`, `Stage` (SPEC); `Channel`, `Turn` and `Resource` *(builder's additions)*; `Number`, `Text`, `YesNo` and `List of …`.
- Values: `players` (the seats still in play), `actor` (the player taking the action being run), `turn` (the turn under way), `game` (game-wide properties).
- Events: `move`, `flip`, `roll`, `shuffle`, `add`, `remove`, `pass`, `win` and `lose`; `start` and `end` of a turn, a stage's run, or the game; every `action`, and every `define` that changes something, under its own name. A rule's details name the event's details in order; a detail given a type (`on move(c: Card)`) or written as `self` narrows when the rule runs *(builder's choice)*.
- Functions: `count`, `total`, `floor`, `max`, `min`, `top`, `random` (seeded) and `draw`, which is written in the language itself (SPEC).
- Paths: IDs are written as they are (`node.discard`, `stage.round`); `p.hand` is seat p's copy of a per-seat node; `n.coins` is a resource's count on a node; `t.cost` reads a template field.

Departures from SPEC's provisional example *(builder's choices)*: library computations are functions (`total(dice)` rather than `dice.total`, as `count(p.hand)` is); the item inside `where` is named `it` rather than left bare, so its properties cannot be mistaken for other names.

### The plan (approved: "Approve the plan")

1. **The keywords as approved**, with the built-in names written as a starter library.
2. **Files:** the game's rules in `rules/<name>.rules`, as many files as wanted; rules on a stage, a node or channel type, a template or a component in `rules/` at their ID's path (`rules/node_type/water.rules`, `rules/card/harbour.rules`), moved when the ID is renamed *(builder's choice)*.
3. **Parser and type checker:** types, names, IDs, declared properties, and the naming rule (SPEC), with each error's line and column.
4. **The interpreter, in the engine:** `before` rules, then the response window, the event, `on` rules and `after` rules. Rules run in the order written, files in the project tree's order *(builder's choice)*. Every change is logged, grouped under the rule that made it. An `ask`'s answer is recorded, so stepping and replaying give the same game. Randomness comes only from the seeded generator. A cap on the steps of one action stops a runaway loop, with the place in the console.
5. **Rules in play:** named actions as buttons (the game's own in the play bar; a thing's or a node's own in the inspector); declared properties; a stage's who acts set by rules (`self.order`); `end`, `win` and `lose` beside the game-end conditions; a rule's error refuses the action and shows the error.
6. **Answering in a playtest** (Caleb): the choices marked on the board and listed in the properties panel, with Done for several; the pass-the-device cover when another seat must answer; **Force the next random pick** for rolls, shuffles and draws made by rules (SPEC: force a draw or roll).
7. **The script editor:** a Rules tab in the bottom dock that floats like the others, built on CodeMirror 6 *(builder's choice)*: highlighting, live errors as one types, and completion of keywords, names, properties and IDs. Cmd+S saves it with the project.
8. **Project tree:** a Rules group for the game's files (+ for a new one); **Rules** in the properties of stages, types, templates and components; a mark on what has rules.
9. **Renames and deletes reach the rules**; a rule naming a deleted ID shows an error.
10. **Format version 5**, then tests with made-up games, docs, version 0.5.0, and ask before merging.

### Builder's additions in Stage 5

- **Rules are part of the design document**, with the same undo history as everything else. While one types in a rules file, the typing goes into one undo step per visit to the file; the editor keeps its own finer undo while it has the focus.
- **A word after a dot is always a name**, so IDs made from ordinary names work even when the name is a keyword: `stage.roll`, `stage.action`, `node.end`.
- **New kinds cannot take a word of the language** (a keyword, `players`, `actor`, `turn`, `game`, or a built-in type's name such as `number`): a kind called Move would make component IDs (`move.x`) that rules cannot write. A kind of such a name from an older project still opens.
- **Renames reach the rules everywhere they name something:** IDs written in full (even in a file with errors), kinds' type names (`Ship`), a seat's own node (`p.hand`), a resource count (`n.coins`), and a field (`t.cost`, when one template has that field). Text inside quotes and comments is left alone. A file written on something moves with its ID.
- **Deleting something deletes the rules written on it**, as part of the same undoable edit. A rule elsewhere that names it shows an error.
- **A rules file that is not text** is kept byte for byte, listed with the files that cannot be read, and left out of the editor.
- **A playtest with errors in the rules runs without them**, with a warning naming how many errors there are; the Rules tab shows where.
- **A rule's error refuses what the player did**, with the error and its place (file and line) in the console. So does a loop that runs past **10,000 steps** for one thing a player did.
- **The naming messages:** setting a keyword (`move = 2`) or a capitalized name (`Total = 1`) says why it cannot be a name, rather than a general syntax error.
- **An `ask` with no more choices than it asks for** takes them all without asking; with none, it takes nothing.
- **The answer comes before what the rule did after it** in the log: the question's answer is logged, then the rest of the rule as an entry of its own.
- **While a question waits,** the board shows the game as it stands at the question, and the log shows what led to it (the change by hand, the action, what the rules logged), under **Waiting for …'s answer**. A question during an action under way shows that action only to its seat, the seat asked and the Everything view, as an action under way is shown. **Take back** drops the question with what led to it.
- **A question for another seat** covers a seat's view until the device is passed (**The rules ask Player 2 something**), as a turn moving to another seat does.
- **Hidden things are not named in a question's choices**: a seat asked to choose among things it cannot see is shown "a harbour card (hidden)", with the choices marked on the board.
- **Forcing for the rules** is a queue kept with the game, used in order: its first entry waits until a pick it fits (a roll of a die with that face; a `random` pick, such as a draw from a bag, or a shuffle that includes that thing). A forced shuffle puts the thing on top. Entries are used up when what the player did is done, so taking back keeps them; a forced pick takes no number from the generator. Forcing a roll by hand (Stage 4) stays as it was, apart from the queue.
- **Named actions count as actions** towards the turn's number of actions. In a stage with response windows a named action waits for responses like one by hand, and a response can be a named action. **Named actions cannot be taken in a secret stage**, where the other seats could not be shown what was done.
- **Highlighting comes from the language's own tokenizer**, so the editor colours words exactly as the checker reads them; completion and the errors come from the checker. The Rules tab is read-only while a playtest runs.

**Not in Stage 5:** the block view (Stage 6); graph queries such as `adjacent to`, and boards changing during play (Stage 7); bots and saved games (Stage 8); the rulebook creator (planned).

## Questions for Caleb

- **Left as they are until Caleb says otherwise (from the Stage 2 checkpoint):** whether diagonal channels should run through the corner nodes they cross, and Connect touching cells through shared edge nodes; and clearer drawing (lighter cell outlines, a different shape for each kind of node).

## Testing (Stage 1)

`npm run typecheck`, `npm run build` and `npm test` pass. The 33 Playwright tests check: IDs (shape, making them from names, refusals, renames through declared references only, lists of IDs, duplicates); the manifest (saved form, refusals, newer versions); packing (round trip, same bytes twice, hidden files, Finder-style zips, unsafe paths); projects on the in-memory folders (new project, refusing a used folder, saving only what changed and deleting what went, folders without a manifest, unpacking to "Name 2"); and the workspace in a browser (Home, a new project's tree, unsaved marker and Cmd+S, asking before closing, a folder that is not a project, pack and unpack, save before packing, dragging a panel out and docking it, letting go inside the dock, resizing a dock and remembering it, panning and zooming the canvas).

The desktop-only parts cannot run in those tests. The builder checked them by building the Linux version of the desktop app (the same code; Linux's WebKit in place of the Mac's) and driving it through WebDriver (tauri-driver), all passing: New project suggests Documents; the project folder is written by the native side; the window title names the project and shows ● for unsaved changes; Ctrl+S writes the manifest to disk and clears the ●; floating the project tree opens a window of its own that gets the project from the main window; a click in that window reaches the main window's properties; the panel leaves its dock while it floats; Dock closes its window and puts it back. Not checked here: the Mac's own file pickers, the Mac menu bar, the first install and updates. `mac-build.yml` builds the Mac app on GitHub for every branch push; the first release is the first real test of installing, and the release after it the first test of updating.

## Testing (Stage 2)

`npm run typecheck`, `npm run build` and `npm test` pass: 61 Playwright tests. Besides Stage 1's (updated for the new tree and manifest), 14 check the board model on its own: typing and showing lengths; hex grids flat and pointy (cells, corners, edges and their channels); neighbours on hexagon and row-and-column hex grids; neighbour channels running through edge nodes (shared, across a gap, on hexes), and no channel of a 5 by 5 grid with every kind of node passing over a node it does not join; rectangle grids with orthogonal and diagonal neighbours, gaps and the size limit; a grid placed in the middle of its zone with numbered IDs; writing the files and reading them back, the same bytes each time; a broken file kept and its name kept taken; renames reaching every reference; deleting a cell handing on shared nodes; channels to zones; connecting touching cells; moving a cell into another zone; placing a saved layout turned, and the library's files; deleting a type. Ten work the editor in a browser: drawing a zone and typing its size; selecting zones by clicking their empty space, with Shift, while a drag there still selects an area; a drag whose release comes before the last move is drawn still ending where the pointer let go (WebKit on GitHub caught this); generating a hex grid, then undo and redo by keys and toolbar; Cmd+Z in a text field leaving the board alone; making node and channel types and giving them to a selection; drawing a cell corner by corner and channels node to node and node to zone, then reversing one; a project in inches and the snapping step following the unit; saving a layout, placing it turned, and taking it through the library into another project; a broken board file listed, reported and left untouched by saving.

Not checked by the tests: the Mac's trackpad gestures, the library's real folder, and Undo from floating panel windows (they need the desktop app). The Mac build runs on GitHub for the branch.

## Testing (Stage 3)

`npm run typecheck`, `npm run build` and `npm test` pass: 87 Playwright tests. Besides those of Stages 1 and 2 (updated for format version 3 and the new tree), 16 check things on their own: reading and writing CSV (quotes, line breaks, separators); a project with every kind of thing written, read back and written again byte for byte; a Stage 2 project's files left unchanged; a broken template kept with its table, and a stray CSV left alone with its name taken; a bad table row named in the error, and unknown columns kept; an asset found again after its file was renamed, and an import of the same bytes skipped; renames reaching every reference, kinds renaming their components; deletes clearing references; allow and block lists, and copies adding up; resource limits; CSV import; field and face renames; a template's kind changing; the die's and card's defaults; per-seat copies; the format 2 to 3 upgrade. Eight work the new parts in a browser: laying out a card in the component editor and filling its data table, then the saved template and CSV; importing a CSV with a new column; dragging a component from the tree onto a node, held as a spread, then clicking the card to select its node, and the saved start file; a node type blocking a kind; starting resources within limits; a per-seat zone's copy dragged, turned and saved, and a node clicked on a copy; players saved in the manifest; an image imported, previewed and used as a zone's art, and deleting it asking first.

Not checked by the tests: a component editor or data table in a window of its own (asking the main window for images and fonts), the Mac's file pickers for assets and CSV files, and fonts drawn from font files. The Mac build runs on GitHub for the branch.

## Testing (Stage 4)

`npm run typecheck`, `npm run build` and `npm test` pass: 105 Playwright tests. Besides those of Stages 1 to 3 (updated for format version 4), 13 check the engine on its own, on a made-up game: setting up a playtest from the starting setup (every copy its own thing, per-seat copies, counts, a seeded shuffle); moves along channels and their direction, free move, bags and stacks; a thing drawn into a seat's area becoming that seat's, its owner seeing its front and the others its back; turns going around, only the seat whose turn it is acting, a turn of two actions handing on; counts kept inside limits, and forced rolls and draws marked; the same seed and actions giving the same rolls, and stepping back then playing on dropping what came after; a response window, with a response that comes first making part of the action no longer fit; a secret simultaneous stage; stages inside a turn taking its seat, and a dynamic order moving the first seat on; a count reached winning, a seat out being skipped, the last seat left winning; a repeated position ending in a draw, and a round limit ending the game at its stage's end with the highest count winning; a stage that ends when every seat has passed, and stages that never let anyone act stopping; `stages.json` written and read back, renames and deletes reaching what the stages and conditions name. Five work the new parts in a browser: making stages and conditions in the project tree, setting them in properties, and the saved `stages.json`; shuffling set on a node type and on a node, and the saved files; a playtest played on the board (a drag along a channel, End action, a refused move with its reason, a resource chip dragged, turns passing, Cmd+Z taking back and stepping back, playing on after asking, edits refused while playing, Stop); seat views hiding the other seats' hands and the log's hidden entries, and the pass-the-device cover; places and things inspected in properties, a forced roll and a forced draw, and a condition ending the game.

Not checked by the tests: a dynamic order by track during play (only its saving is checked), a response window worked through the board rather than the engine, the playtest from a floating panel window, and the Mac's trackpad during a playtest. The Mac build runs on GitHub for the branch.

## Testing (Stage 5)

`npm run typecheck`, `npm run build` and `npm test` pass: 119 Playwright tests. Besides those of Stages 1 to 4 (updated for format version 5, the Rules group in the tree and the new wording for automatic stages), one checks that a version 4 project is brought forward unchanged. Ten check the language and the rules on their own, on a made-up game: rules files written and read back, a file that is not text kept as it is; the checker's problems with their lines and columns (a per-seat node named without its seat, `chosen` with no ask before it, a keyword and a capitalized name set, a field that does not exist, `refuse` outside a `before` rule, comparing text with a number, rules written on something that does not exist); renames reaching IDs, short names, fields and the files written on things, and a delete taking those files away; a game played with rules (dealt at the start, a move refused, a question answered, a named action, a property, a win); the same answers giving the same game, a question taken back with what led to it, and the waiting roll told in words; rules on a template (an action on each of its things, an `after` rule for the thing it is about, `end turn` by a rule); a runaway loop and a rule's error refusing what the player did, and forced rolls used in order; a turn's end refused, a question at the start of the game, and the order of seats set by rules; `on` rules waiting for a response window and for a secret stage's reveal, a named action responded to, and named actions refused in a secret stage; `lose`, and rules with errors left out of the playtest. Three work the new parts in a browser: the Rules tab (a new file, colours, indentation after a colon, completion after a dot, an error shown as one types, Cmd+Z taking back the visit in one step and redo bringing it back, the saved file); rules written on a stage from its properties, marked in the tree, and moving with the stage's ID; a playtest with rules (named actions in the play bar, the Rules tab read-only, a roll queued for the rules from the die's properties, the question waiting with its roll in the log, answered by clicking a card on the board, the property shown, and the cover when the rules ask another seat).

Not checked by the tests: the Rules tab in a window of its own, the Mac's keyboard (Cmd) in the editor, and long rules files' speed. The Mac build runs on GitHub for the branch.
