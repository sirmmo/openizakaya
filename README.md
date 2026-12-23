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

## Layout

| Path | What |
|---|---|
| `engine/` | the headless core: no DOM, no window, no storage, no fetch (the host passes files, storage and time in) |
| `hosts/` | the story layer for a room another engine runs (`layer.js`: regulars, overheard talk, the notebook, joins, visits' scenes on top of someone else's seating), and its OpenInn host (`openinn/adapter.js`): docs/ENGINE.md, Hosts |
| `web/` | the web host: page, canvas scene, art and sound paks, market day and ending screens, default style |
| `lang/ui.json` | the interface's own words in English and Italian, for whatever a module leaves out |
| `modules/nachtfalter/` | the sample module |
| `tests/` | `node --test tests/*.test.mjs`; `tests/play.mjs` plays a module in the Playwright image |
| `site/`, `tools/site.sh`, `tools/md.py` | the site: `sh tools/site.sh` builds `_site/` (the overview, docs/*.md as pages, the sample in `play/`); `.github/workflows/pages.yml` tests and publishes it |

## Tests

```sh
docker run --rm -v $PWD:/w -w /w node:22-bookworm node --test tests/*.test.mjs
docker run --rm --network host -v $PWD:/w -v <node_modules with playwright 1.49.1>:/w/node_modules -w /w \
  mcr.microsoft.com/playwright:v1.49.1-noble node tests/play.mjs 'http://127.0.0.1:8797/modules/nachtfalter/index.html?clock=0.2' phone en shots --storage=nachtfalter
```

## Licence

- **Code** (`engine/`, `hosts/`, `web/`, `tests/`, `tools/`): GPL-3.0-or-later (`LICENSE`).
- **The sample module** (`modules/nachtfalter/`) and **the interface words** (`lang/ui.json`): CC0-1.0, so a module
  can start from them freely (`modules/nachtfalter/LICENSE`).
- No bought art or sound is in this repository; a module packs its own (docs/FORMAT.md, The web host).
