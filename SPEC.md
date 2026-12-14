# Board Game Design Sandbox — Design Doc

Dec 11, 2026 · @Caleb Croswell

## Overview

The sandbox is a freeform tool for designing strategy board games end to end, then testing, playing and exporting them as digital games. It works like a game-dev IDE, but visual and built for board games.

The engine is general. It must handle games as different as a fixed hex board (Terraforming Mars style) and a card-based grid (The Seventh Continent style) without being built around either.

Core goals:

- Define every part of a game: board, components, rules, phases and processes
- Run what is defined: playtest in the app, play it, export it as a digital game
- Write rules in a custom scripting language, with a block view of the same code

## Scope

The sandbox targets strategy games. Engine decisions are checked against a reference set of 21 games plus bidding, so the engine is not shaped around only two titles.

**Out of scope:** party games, real-time play, dexterity games, and anything that depends on physical skill.

**Reference set:**

| Game | What it tests |
| --- | --- |
| Terraforming Mars | Hex placement, tableau, global parameters, drafting (variant) |
| The Seventh Continent | Card map revealed by exploration, save state |
| Clank | Connected rooms, deckbuilding, drawing from a bag |
| Clank in Space | Modular board, version of an existing game |
| Settlers of Catan | Pieces on hex corners and edges, trading between players |
| Catan Seafarers | Expansion on a base game, land and sea connections |
| Dinosaur Island | Simultaneous worker assignment, multi-phase rounds, dice |
| Pandemic | City network, co-op, deck reshuffle events |
| Forbidden Island | Grid that loses tiles |
| Forbidden Desert | Grid whose tiles move |
| Forbidden Sky | Board built during play, circuit connectivity |
| Wingspan | Tableau engine building |
| Dominion | Deckbuilding with no board |
| Journeys in Middle-earth | App-run game, co-op campaign |
| Scythe | Hex map, asymmetric factions, secret-then-reveal combat, solo bot |
| Scythe: Rise of Fenris | Resettable campaign with persistent elements |
| Expeditions | Card-driven engine building, worker placement |
| Munchkin | Out-of-turn interrupts, cards that change rules |
| Munchkin Loot Letter | Hidden hands, deduction, player elimination |
| Risk | Territory network, dice combat |
| Chess | Perfect information, no randomness, history-based rules |

**Bidding** is a required mechanic with no specific reference game. It shares a structure with bartering: a player makes an offer and others respond.

## Board model

A board is a web of nodes that things are placed on and travel between. The model works like a network: nodes are hosts, channels are links, types are permission rules, and zones are subnets.

**Structure**

- **Zones** are the top-level areas: the main board, a player area, a played-cards area, a shared market. Zones can be connected to each other.
- **Every zone contains nodes.** Things never sit directly in a zone. A player area, for example, has nodes for its draw pile, discard pile and each resource track on the player mat.
- **Nodes** hold things: pieces, cards, resource counts.
- **Channels** connect nodes, and connect zones. Movement of cards, resources and pieces runs along channels.

**Cells first**

- Cells are polygons of any shape. They are laid out first.
- Nodes are then placed on the cells: at centers (Scythe, Terraforming Mars), or on edges and vertices (Catan).
- A cell layout with its nodes can be saved as a reusable configuration.

**Types and rules**

- Nodes and channels have types.
- A type sets fixed properties: which pieces and actions it allows or blocks, and its direction (for example one-way, or orthogonal versus diagonal).
- A script can be attached to a type for conditional rules.
- Path types can be saved as presets for reuse.

**Changing boards:** scripts can add, remove and move cells, nodes and channels during play.

**Physical and logical layout:** what the player sees is stored separately from the logical layout the engine works with. Rules only read the logical layout.

**Built-in graph queries** (proposed): pathfinding, reachability, longest path and neighbor lookups, so rules like Pandemic movement, Forbidden Sky's circuit or Catan's longest road do not each need custom search code.

## Things: pieces, cards and resources

Cards and pieces are individual objects. Resources are numbers.

- **One base object.** Pieces, cards, tokens and dice share a single base object, and its kind and properties set what it is. This keeps the code simplest: moving a card from deck to hand and moving a piece between spaces use the same operation, and ownership and visibility work the same way for everything. (Chosen for simplicity of code; open to revisit.)
- **Individual objects:** every card and game piece is a distinct object with its own identity, as in Dominion or Scythe.
- **Resources as numbers:** resources are counts held by a node, as in Terraforming Mars money or a resource track on a player mat. They are not separate objects.
- **Templates and presets:** a template defines a layout and fields once (for example, one project-card layout), and each card fills in its own data. Templates and presets are a planned feature.
- **Faces:** a thing has a list of named faces with one active at a time (card front and back, six die faces, a dry or flooded tile). Each face can carry its own art and data. Other state is plain properties. A face-down card shows its back to everyone, tying faces to visibility.

## Rules and scripting

Rules are written in a custom scripting language built for this sandbox, with text as the source of truth and blocks as a visual view of the same code.

- **Own language:** chosen for ownership. It runs on an interpreter written for the project, likely in JavaScript or TypeScript.
- **Text is the source of truth.** The block view is a visual equivalent, like block coding, toggled with the text view.
- **One-to-one mapping:** every language construct has a matching block, so text and blocks always convert both ways. The syntax and the blocks are designed together.
- **Scripts fill the gaps:** the engine provides general building blocks, and the language covers any mechanic they do not, without fighting the engine.
- **Properties plus scripts:** simple rules are fixed properties on a type; conditional rules are attached scripts.
- **Rule-shaped top level:** scripts are rules made of a trigger, a condition and an effect, with step-by-step code inside effects. Rules hook directly into the event system.
- **Syntax style:** code structure with STE vocabulary rules. Symbols, brackets or indentation, and operators carry the structure; keywords come from a fixed approved list, each with exactly one meaning and no synonyms. Each approved keyword maps to one block.
- **Built-in game types:** Card, Node, Zone, Player and Stage are language types. The editor checks types and flags errors as you type.
- **Player choices pause scripts:** a built-in ask-the-player command suspends a script until the player answers, then resumes it.
- **Safety:** runaway loops are capped so a script cannot freeze the game.
- **Seeded randomness:** all shuffles and dice go through the engine's seeded generator, so the history log replays exactly.

**Rulebook creator (planned):** a tool that translates scripted rules into plain English for a printable rulebook. Because each keyword has exactly one meaning, each one can map to one fixed phrase.

**Syntax decisions**

- **Blocks by indentation,** Python and GDScript style.
- **Rule anatomy:** a rule opens with a trigger keyword, takes an optional inline `if` condition, and its indented body is the effect. Three trigger keywords: `on` (when the event happens), `before` (in the response window, before it resolves) and `after` (once it has resolved).
- **References:** dot paths for direct access (`p.hand`, `board.node("Sahara").pieces`) plus a small query syntax for searching (`nodes adjacent to x where type == forest`).
- **Keywords versus library:** a small, fixed keyword set covers control flow, core actions, player input and triggers. Everything else, such as `draw`, is a library function built from keywords and can be defined per game.
- **Naming:** types are capitalized (`Card`, `Node`); everything else is lowercase with underscores (`draw_pile`). The editor enforces it.

Example, Catan's robber discard (keywords provisional):

```
on roll(dice) if dice.total == 7:
    for each p in players:
        if count(p.hand) > 7:
            ask p choose floor(count(p.hand) / 2) from p.hand
            move chosen to discard
```

## Platform and play

The sandbox is a Tauri desktop app. Games play hotseat first, with the engine built for online play from the start.

**Platform**

- Web apps are preferred for fast testing and iteration, but the tool may need a more robust base.
- Godot is ruled out because it is built for games, not general applications.
- Chosen: Tauri, a desktop app with a web interface and a native Rust core. It keeps web-style iteration and adds proper file saving and installers, and the player runtime can export as a desktop app and as a web build.

**Play**

- Required: test, play and export games as digital games.
- Play modes: hotseat first. Online multiplayer comes later, but the engine is built for it now, with a server holding the true game state and players exchanging history log entries.
- Hidden information: every thing has a visibility setting (owner, everyone, no one), and the engine produces a filtered view per player. Hotseat uses a pass-the-device screen; online, the server never sends hidden data.
- AI opponents: scripted bots written in the game's own language, like Scythe's Automa. General search AI is a possible later feature.
- Exported games: a player runtime, meaning the engine without the editor, bundled with one game's data, exported as a desktop app or a web build.
- Play screen: generated automatically from zones, nodes and templates, with optional themes and layouts so exported games look like games, not the editor.

## Turn and phase structure

Time is built from nestable stages that each declare who acts and when they end, driven by an event system and recorded in a full history log.

- **Nestable stages:** one stage block that can contain other stages, so each game builds only the levels it needs (round, phase, turn, action). It mirrors zones containing nodes, applied to time.
- **Who acts:** every stage declares an actor mode, with a script override: fixed rotation (chess, Catan), dynamic order (Dinosaur Island's track, Terraforming Mars's rotating first player), simultaneous (Dinosaur Island workers, Scythe combat reveal), or automatic with no actor (Terraforming Mars production, Pandemic infection).
- **Stage end:** a property or script: a fixed action count (Pandemic's four), all players passed (Terraforming Mars), the player chooses to stop (Risk attacks), or a resource runs out (all workers placed).
- **Event system:** every action announces itself, and rules or players can respond before or after it resolves.
- **Response windows:** before an action takes effect, other players get a chance to react (Munchkin interrupts, Dominion reactions, Scythe combat mid-move). Built into the core.
- **Game end and victory:** win and loss checks cover multiple loss conditions (Pandemic), shared co-op outcomes, and history-based results (chess repetition). Each condition sets its own timing, defaulting to after every action: Pandemic's eighth outbreak ends the game at once, while Terraforming Mars checks at the end of a generation.
- **History log:** every change is recorded as a log entry. This gives undo in playtesting, replays, history-based rules, save states (The Seventh Continent), and later, online sync by sending entries instead of whole game states.
- **Negotiation:** structured offers. A player proposes a give-and-get bundle; the other player accepts, declines or counters, and the engine checks legality and swaps both sides at once. It shares an offer-and-response block with bidding, and game rules can limit what is tradeable.

## Editors and tooling

The board is the main view, filling the screen behind scalable editor windows, similar to Godot. One game per project.

- **Workspace:** the board canvas sits in the back as the main window. Editor windows are docked and scaled around it by default, and any window can be dragged out to float: a project tree (zones, types, templates, rules), a properties panel for the selection, and a console and log.
- **Board editor:** draw cells, place nodes on them, draw channels, assign types. Includes hex and square grid generators and snapping.
- **Component editor:** a visual designer for cards, tiles, pieces and player mats. Templates define layouts, with fields bound to data.
- **Data tables:** a spreadsheet view for editing many components at once. Each row is a component and each column a template field. Supports CSV import.
- **Script editor:** text and blocks are a toggleable view of the same script, not side by side. Live error checking and autocomplete from the approved keyword list.
- **Playtest and debug:** run the game in the editor, inspect any node or thing, step backward and forward through the history log, set the random seed, force a specific draw or roll, and play every seat (hotseat).
- **Outputs:** the rulebook creator (planned), digital export (see Platform and play), and print export of card sheets and boards for physical playtests (later version).
- **Projects and expansions:** an expansion is its own project that references a base project. It layers on the base like a mod: it adds definitions and changes or removes base ones by ID, base updates carry through, and the editor shows exactly what the expansion changes.

## Project files and assets

A project is a folder of plain-text files that works with git, and the editor can pack it into a single file for sharing.

**Project files**

- **Working format:** a folder with a manifest file, then folders for boards, types and templates (data files), rules (script files), data tables (CSV) and assets.
- **Sharing format:** the editor packs the folder into one file and unpacks it again.
- **Data files:** JSON, read natively by TypeScript.
- **IDs:** human-readable and stable, such as `card.ocean_city`. The editor keeps them unique and updates every reference on rename, so expansions can target base definitions reliably.

**Assets**

- **Formats:** PNG and JPG for images, SVG for vector art that prints sharply, and font files for card text.
- **References:** templates point to art by asset ID, not file path, so renaming or moving a file breaks nothing.
- **Placeholder art:** the editor generates simple placeholders, such as a colored shape with the component's name, so games can be playtested before art exists.
- **Audio:** sound files are allowed in the assets folder now. Hooking sounds to events comes later.
- **Print quality:** once print export exists, the editor warns when an image is too low-resolution to print well.

**Reference games:** recreating published games such as Catan or Terraforming Mars is for private engine testing only. Exported or shared builds use original games, since published designs and art belong to their publishers.

## Next steps

**Build approach:** built iteratively with Claude Code, with no fixed build order or milestone plan.

All earlier open design questions are resolved, and their decisions are recorded in the sections above.

**Next up**

1. Hand this doc to Claude Code to start the build.
2. Settle the exact keyword list during the build, within the principles under Rules and scripting. Use rules from the reference games as test cases, starting with the Catan robber example; a rule that is hard to write points to a missing keyword or library function.
