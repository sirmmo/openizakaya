# OpenIzakaya

A narrative engine for a room where people sit side by side — a counter, a few tables, a bar at night. You greet,
seat, serve and listen; whom you put beside whom, what you serve and what you overhear turn strangers into regulars
with stories. A venue is a **module**: its seats and who sits beside whom, what it serves and how, its calendar and
its economy, its people and their arcs, its words. The engine plays any of them.

- **Site:** https://ingmmo.com/openizakaya/ — the documentation, and the sample module to play
  ([play/](https://ingmmo.com/openizakaya/play/))
- **Source:** https://github.com/sirmmo/openizakaya
- **First module:** [Izakaya di mezzanotte](https://github.com/sirmmo/izakaya-di-mezzanotte), an eight-seat izakaya
  after midnight, which this engine was extracted from; it vendors the engine (its `tools/vendor-openizakaya.sh`).
- **Sample module:** `modules/nachtfalter/` — Café Nachtfalter, a coffee house that stays open late: six seats at two
  marble tables, coffee short, normal or long, two nights with a market day between them, one regular.
- **A tavern for the tabletop:** `modules/milestone/` — The Crooked Milestone, an inn built around an old milestone at
  a crossroads in any fantasy world: five regulars, four evenings, rumours true, half-true or false, optional SRD 5.2.1
  check hints; English and Italian, CC BY 4.0. Run it with the GM runner (below).

Not to be confused with OpenInn (the management engine behind Nagori): this one is the narrative counter.

## What the engine does

Seating and seat hints; neighbours who talk, clash or are overheard; listening with limited attention; notes, and
joins that become questions and gestures; regulars' arcs scheduled across the year (week windows, needs, partners,
event nights) with resolved, open and drifted outcomes; stages up to a keepsake on the shelf; the kitchen's
stations with slots and timing, service options, plates going cold; patience; the cover dish and the bill; the
closing dish; the care rule (drunkenness is never rewarded); walk-ins by day, weather, events and reputation; the
market day (the week's sums, the board, the market, upgrades); the year's verdict and the ending's shelf; saves,
every rule switchable, Normal and Relaxed presets; a simulated host who plays quiet nights; the game as
`{ seed, commands }`; several listeners, each with their own notebook.

## Run a tavern evening at the table: the GM runner

`hosts/gm/` runs a module live at a tabletop, for a game master or an AI narrator. Each player character is a
listener, with a seat, their own attention and a private notebook. Where they sit decides whom they overhear. Every
result keeps three kinds of words apart: **TABLE** (the players may hear it), **FOR <name> ONLY** (one player,
privately) and **GM ONLY** (the truth behind the rumours, what is coming, the hooks; never for the players). A
suggestion says what to do next and why, so every character gets something, the hooks the party took are followed
up, and the table isn't flooded. The evening is a `{ seed, party, commands }` log that replays byte for byte.

```sh
node hosts/gm/cli.mjs modules/milestone --party "Ada,Ben,Cai" --system srd-5.2.1    # at a terminal; type help
npm ci --prefix hosts/gm/mcp && node hosts/gm/mcp/server.mjs                         # as an MCP server (stdio; --http 8931)
```

The MCP server's tools are `open_tavern`, `seat`, `advance`, `overhear`, `listen`, `ask`, `serve`, `next_beat`,
`scene`, `decide`, `notebook`, `bill`, `save`, `load` and a few more. Its resources are the room, each character's
notebook and the GM's view. Its prompts are *narrate the room as the party walks in*, *run the next beat* and
*summarise the evening*. **docs/GM.md** has the details.

**At a Tabula table.** A tavern can also live in a Tabula party's log. AOTM's live table has a
Tavern panel for the master and a notebook on each player's sheet. With `--tabula`, the MCP
server joins the same log as a device of the master's, so an AI narrator and AOTM run one
evening together. `node tools/scene.mjs modules/milestone` exports the venue as a Foundry scene
(`ofm-scene/1`), with every seat a named spot. See docs/GM.md and the protocol's
`integrations/openizakaya.md`.

## Run the sample

It is a static page with no build step (vanilla ES modules).

```sh
python3 -m http.server 8797 --bind 127.0.0.1
# open http://127.0.0.1:8797/modules/nachtfalter/index.html
```

## Read

- **docs/FORMAT.md** — the module format, field by field.
- **docs/ENGINE.md** — how it is put together: the headless core, a night, sessions and listeners, hosts (the web
  host, and what a virtual-tabletop host would need).
- **docs/WRITING.md** — the writers' guide every module shares, and a checklist for a new module.
- **docs/GM.md** — running a tavern evening with the GM runner (a human GM, or an AI over MCP), the GM layer
  (`data/gm.json`), rules hints, and how it would link to Tabula, ofm-npcs and Foundry.

## Layout

| Path | What |
|---|---|
| `engine/` | the headless core: no DOM, no window, no storage, no fetch (the host passes files, storage and time in) |
| `hosts/` | the story layer for a room another engine runs (`layer.js`: regulars, overheard talk, the notebooks, joins, visits' scenes on top of someone else's seating), its OpenInn host (`openinn/adapter.js`), and the GM runner (`gm/`: the JS API, the CLI, the MCP server in `gm/mcp/`): docs/ENGINE.md, Hosts; docs/GM.md |
| `web/` | the web host: page, canvas scene, art and sound paks, market day and ending screens, default style |
| `lang/ui.json` | the interface's own words in English and Italian, for whatever a module leaves out |
| `modules/nachtfalter/` | the sample module |
| `modules/milestone/` | The Crooked Milestone, a tavern for the GM runner (and the web host) |
| `tests/` | `node --test tests/*.test.mjs`; `tests/play.mjs` plays a module in the Playwright image |
| `site/`, `tools/site.sh`, `tools/md.py` | the site: `sh tools/site.sh` builds `_site/` (the overview, docs/*.md as pages, the sample in `play/`); `.github/workflows/pages.yml` tests and publishes it |

## Tests

```sh
npm ci --prefix hosts/gm/mcp        # the MCP server's dependencies, for its test
docker run --rm -v $PWD:/w -w /w node:22-bookworm node --test tests/*.test.mjs
docker run --rm --network host -v $PWD:/w -v <node_modules with playwright 1.49.1>:/w/node_modules -w /w \
  mcr.microsoft.com/playwright:v1.49.1-noble node tests/play.mjs 'http://127.0.0.1:8797/modules/nachtfalter/index.html?clock=0.2' phone en shots --storage=nachtfalter
```

## Licence

- **Code** (`engine/`, `hosts/`, `web/`, `tests/`, `tools/`): GPL-3.0-or-later (`LICENSE`).
- **The sample module** (`modules/nachtfalter/`) and **the interface words** (`lang/ui.json`): CC0-1.0, so a module
  can start from them freely (`modules/nachtfalter/LICENSE`).
- **The Crooked Milestone** (`modules/milestone/`): CC BY 4.0 (`modules/milestone/LICENSE`); its optional rules hints
  use the SRD 5.2.1, CC BY 4.0, attributed in `modules/milestone/CREDITS.md`.
- No bought art or sound is in this repository; a module packs its own (docs/FORMAT.md, The web host).
