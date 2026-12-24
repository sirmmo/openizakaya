# How OpenIzakaya works

OpenIzakaya is a narrative engine for a room where people sit side by side: a counter, a few tables, a bar.
The player (or each player) serves, seats and listens; whom they put beside whom, what they serve and what they
overhear turn strangers into regulars with stories. A **module** is one venue (docs/FORMAT.md); the engine is
the same for all of them.

```text
engine/   the headless core: rules, scheduler, state, saves, settings, sessions. Pure ES modules, no DOM.
hosts/    the story layer for a room another engine runs (layer.js), its OpenInn host (openinn/), the GM runner (gm/).
web/      the web host: the page, the canvas scene, art and sound paks, the market day and ending screens.
lang/     the interface's default words (en, it).
docs/     FORMAT.md (the module reference), ENGINE.md (this), WRITING.md (the writers' guide), GM.md (the GM runner).
modules/  nachtfalter: the sample module; milestone: a tavern for the GM runner.
tests/    node --test, and play.mjs (a browser play-through in the Playwright image).
```

## The core is headless

Nothing in `engine/` touches a page, a window, storage, the network, the real clock or `Math.random`
(`tests/core.test.mjs` checks it). A host brings all of that in:

- **files**: `loadModule(readJSON, hooks)` takes the host's reader (fetch in a browser, fs in Node, a VTT's loader);
- **storage**: `savesFor(content)` and `settingsFor(content)` take an object with `getItem`/`setItem`/`removeItem`;
- **time**: a night advances only by `tick(N, content, minutes)`; timestamps (`now`) are passed in;
- **randomness**: seeded by the game's `seed` and the night, so a replayed night rolls the same.

| File | What |
|---|---|
| `content.js` | `MODULE_DEFAULTS`, `loadModule`, `makeContent`: the module's files, indexed; the venue graph; the calendar |
| `rules.js` | a night: arrivals, seating and hints, patience, the kitchen's stations and timing, the board and stock, listening and attention, notes and joins, questions and gestures, the closing dish, care, upgrades' effects, stages and keepsakes, the "Now:" line (`guide`), the ledger |
| `season.js` | the year: the calendar, who comes and whose beat is ready, walk-ins, conversations, outcomes, reputation, the market day, the verdict, the ending summary |
| `story.js` | conditions (`cond`) and the scene runner |
| `autoplay.js` | a player who follows the "Now:" line: the tests' simulated players, a quiet night run on its own, an evening a game master advances |
| `session.js` | the game as `{ seed, commands }` |
| `save.js`, `settings.js` | versioned saves (checked and migrated by `rules.checkSave`); every rule switchable, the Normal and Relaxed presets |
| `i18n.js` | text by keys: `langFiles`, `makeT` |
| `lint.js` | a module's checks, the respect rules among them |

## A night

```js
const N = startNight(content, game, rules, nightFor(content, game));
tick(N, content, 1);                                 // a minute passes
act(N, content, { type: 'greet', id });              // the player does something
while (N.feed.length) show(N.feed.shift());          // what the host must show: scenes, tips, barks, sounds
const { ledger, game: next } = closeNight(N, content, now);
```

- **State.** `N` holds the customers (`custs`, `order`), the seats, the kitchen `tickets`, what is `overheard`, the
  listeners' `attention`, and `N.game`, a copy of the game that `closeNight` hands back as the new save.
- **Actions** (`act`): `greet`, `seat`, `takeOrder`, `placeOrder` (with `temp`, the service option; `dish`;
  `swapToTea`, the care drink), `dropSoldOut`, `serve`, `settle`, `listen`, `ask`, `join`, `gesture`,
  `offerShime` / `offerClosing`, `sceneDone` (the host finished a scene: its effects and the notes it showed),
  `close`. Each returns `{ ok, why?, scene?, sheet? }`. `a.by` names the listener when there are several.
- **The feed** (`N.feed`): keyed events the host turns into words and pictures: `scene`, `tip`, `bark`, `served`,
  `ready`, `cold`, `arrive`, `seated`, `bill`, `paid`, `leave`, `gone`, `overheard`, `missed`, `note`, `joined`,
  `beat`, `gift`, `clash`, `moved`, `lastOrders`. A scene event carries `cust` and, with several listeners, `by`.
- **The "Now:" line** (`guide(N, content, by)`): `{ key, p, target }` — always something to do, and what to
  highlight. `quiet` and `waitAhead` skip time when nothing needs anyone.

## Between nights

`nightFor(content, game)` gives a hand-written night or builds one (`planNight`): which regulars come and whose beat
is ready, who walks in, which conversations can be overheard. On a market day, `marketAccount` is the week's sums
and `applyMarketDay(content, game, plan)` applies the board, the cover, the purchases and the upgrades
(`autoMarketDay` is the host's own plan). After the last night, `endingSummary` and `leaseOutcome` (the verdict).

## State, commands and many players

`session.js` keeps the game as a seed and a log of commands, every one plain JSON:

```js
const S = createSession(content, { seed: 12345, listeners: ['ada', 'ben'] });
S.dispatch({ c: 'startNight' });
S.dispatch({ c: 'act', a: { type: 'listen', conv: 'conv-x', by: 'ben' } });
S.dispatch({ c: 'closeNight', now: 1 });
const same = replay(content, S.log);                 // same.game is S.game, byte for byte
```

Commands: `startNight`, `tick`, `wait`, `act`, `closeNight`, `autoNight` (a game master advances an evening nobody
plays), `market`, `ending`. Everything that changes the state goes through one, so a host that shares a table keeps
the log, sends commands to the other players and records them, and anyone can rebuild the state from it.
`autoplay.playNight` takes `opts.ops` (a session's `S.ops`) to record its own moves as commands.

**Listeners.** `module.listeners` (or `createSession(…, { listeners })`) sets how many people at the room listen,
one per player character. Each has their own attention and their own notebook: notes, joins and the questions and
gestures they made (`book(game, by)`; the first listener's notebook is the game's own, the others are in
`game.notebooks`). What was heard (`game.heard`), the stories (`game.beats`) and the money are shared. With one
listener nothing of this shows and the state is exactly a single-player game's.

**Money and time** are the module's: the currency symbol and format (`money`), the opening time (`time.from`), the
clock's length (`nights.json` `clock`), the calendar (`season.json`).

**Words by keys**: the core emits keys and ids, never sentences; `i18n.langFiles` turns a module's writing into
flat language files (docs/FORMAT.md, Words).

## Hosts

**The web host** (`web/host.js`): `start({ base, hooks })` loads the module at `base`, the engine's `lang/ui.json`,
the art paks, and plays. It stores saves and settings in `localStorage` under the module's `storage` prefix. Its
test hook is `window.__openizakaya` (`state()`, `wait()`, `skip(min)`, `G`).

**A room another engine runs: the story layer** (`hosts/layer.js`). When something else seats the people (a
management game, a virtual tabletop), the engine's own night (kitchen, bill, clock) is not wanted, only the stories. The
layer reads the same module and keeps the same game state (`game.notes`, `game.beats`, `game.regulars`, the shelf, the
outcomes), and the room tells it what happens, as plain-JSON commands kept in `L.log`:

```js
const L = createStoryLayer(content, { seed: 'pratello-4242' });
const plan = L.dispatch({ c: 'night', n: 2, week: 1, day: 'thu', season: 'autumn' }); // plan.expect: whom the room should bring
L.dispatch({ c: 'step', t: 12, arrive: [{ guest: 7, kind: 'midori', expected: true }] });
L.dispatch({ c: 'step', t: 13, seat: [{ guest: 7, unit: 'stool', x: 3, y: 1, z: 0, slot: 1 }], beside: [[7, 9]] });
L.overheard();                      // talk between neighbours who have sat together a while: [{ conv, a, b, until }]
L.dispatch({ c: 'act', a: { type: 'listen', conv } });            // → { scene }; the host plays it, then:
L.dispatch({ c: 'act', a: { type: 'sceneDone', scene, notes, effects } });
L.dispatch({ c: 'close', t: 210, shelf: true });                   // the night's story ledger
replayStory(content, L.log);                                       // the same layer
```

- `night` plans whose beat is ready (their window, their day, their needs; the soonest-closing first, `scheduler.maxBeats`
  a night) and returns **whom to expect**, with times (`arc.at`) and pairs who must meet (a beat's `with`, or a hand-written
  night's `expect` in `nights.json`); a missed first-nights' conversation between two regulars asks the other one along.
- `step` gives arrivals (a room's kind is a regular or one of the walk-ins it may be, `room.people` / `room.walkins`: the
  walk-in chosen is one tonight's talk wants), held seats, who sits beside whom, what was served, who left. Neighbours who
  have sat together `timing.overheardAfter` minutes start a conversation the night has for them; it ends after
  `timing.overheardFor` or when one leaves. `L.wake()` says when the host must send a step even if nothing happened.
- A regular whose beat is a **visit** brings its scenes (`greet`, `order`, `served`, `served2`, `shime`, `bill`, and a
  hand-written night's `stories`) as a story waiting on them (`L.stories()`): the host reads it when it chooses (`open`).
  A conversation beat is overheard; a question beat is asked (`L.questions()`: joined, seated, its turn); a gesture beat is
  made (`L.gestures()` → `{ treat: { guest, item, roomItem } }`: the room serves it on the house, and when its `served`
  comes back the gesture's scene plays).
- `close` counts the visits, puts keepsakes on the shelf (`shelf: false`: the room has none, and the ledger says who would
  have left one), fixes stages; stories left unread can still be read until the next night.
- `L.hint()` is the one story thing worth pointing at now; `L.notebook()` the notebook; `L.env()` what a scene's
  conditions read. Every switch is in `STORY_RULES` (`overheard`, `attentionLimit`, `visits`, `questions`, `gestures`,
  `expect`, `keepsakes`, `returning`); `module.room` (docs/FORMAT.md) says how the module reads the room.

**The OpenInn host** (`hosts/openinn/adapter.js`): the layer on an [OpenInn](https://github.com/sirmmo/openinn) game.
`openinnStories(content, { seed, look, rules, log, turnOf })` gives `H`; after every OpenInn apply (asked with
`seating: true`) the page calls `H.observe(events, view, seating)` and sends the OpenInn commands it returns. It turns:

| OpenInn | The layer |
|---|---|
| `phase` into the room's night phase (`room.phase`) | `night` (the day's week of `room.week` nights, the module's day name, the season by `room.seasons`, an event by `room.events`); the plan's expected guests come back as `{do: "expect", guest: kind, at, with}` |
| `arrive` (`expected`) | `step.arrive` |
| `seating` (who holds which seat of a unit that `hold`s seats) | `step.seat`, and `step.beside` from the look's seat anchors and its `story-neighbours within:0.6 same:table2,table4` line (or `room.neighbours`) |
| `serve` (`free`) | `step.served` (`room.items` maps names) |
| `leave` | `step.leave` |
| `phase` out of the night | `close` (`shelf`: the unit `room.shelf` stands) |
| a gesture | `{do: "treat", guest, service}` |

The economy stays OpenInn's: an expected guest pays and reviews like anyone, a treat comes from the inn's stock and kitchen.
The layer's log goes into the game's save beside OpenInn's commands; OpenInn's fingerprint does not change (seats are a
query, not the snapshot). OpenInn's side is in its docs/ENGINE.md ("Expected guests, treats and seats, for a layer on top").
Nagori (sirmmo/nagori) is the first game on it; its module is made from Izakaya di mezzanotte's people and arcs.

**The GM runner** (`hosts/gm/`, docs/GM.md): the story layer with a room of its own, for a tabletop. A game master
(at a terminal, `cli.mjs`) or an AI narrator (over MCP, `mcp/server.mjs`) opens an evening, seats the party's
characters, advances time, listens, asks, serves, plays the regulars' stories and records decisions; the runner brings
people in and seats them, knows who can overhear whom from where (the venue's neighbours and the module's one-way
earshot), keeps a bill in coins and one attention and one notebook per character (the layer's `listeners`), and
suggests the next beat. Its results keep the table's words, each player's and the GM's apart; the module's GM layer
(`data/gm.json`: rumours' truth, hooks, levers, rules hints) only ever reaches the GM. It is all one
`{ seed, party, commands }` log.

**A virtual-tabletop host** (planned, not written): a module for a VTT where a game master runs an evening at an
inn and the players' characters are its listeners. The GM runner is most of it (docs/GM.md, Fitting the table's
tools). What it would need, and what is ready:

- *Ready in the engine:* the story layer (`hosts/layer.js`: the GM's scene is the room; tokens at a table give `seat`
  and `beside`, the GM's actor list gives `arrive`); the headless core; the session log (sync it to the players over the VTT's sockets, store
  it in the world, append each evening to a party log); several listeners with their own attention and notebooks
  (`by` on actions and events); `autoNight` for evenings nobody plays; module money and time; keyed text for the
  VTT's own translations; the venue graph for any table layout.
- *To write in the host:* a scene or journal view of the room (seats as tokens or a simple sheet), actors mapped to
  listeners, the overheard bubbles as rumours and the notebook's joins as clues in each player's journal, regulars
  as NPCs (their arcs as quests), the bill in the game's own currency, and the game master's controls: advance time,
  open and close the night, run the market day. Writing for it: original content only, never another game's names.

## The first module

Izakaya di mezzanotte (an izakaya on a street in Bologna) was written before the engine and is its first module: it
vendors the engine and keeps its content as the module. Its simulated years give the same ledgers, saves and endings
on the engine as they did before (its `tools/golden.sh`), and its players' saves load. The state's field names are
its (docs/FORMAT.md, Names kept from the first module).

## Tests

```sh
docker run --rm -v $PWD:/w -w /w node:22-bookworm node --test tests/*.test.mjs
python3 -m http.server 8797 --bind 127.0.0.1 &
docker run --rm --network host -v $PWD:/w -v <node_modules with playwright 1.49.1>:/w/node_modules -w /w \
  mcr.microsoft.com/playwright:v1.49.1-noble node tests/play.mjs 'http://127.0.0.1:8797/modules/nachtfalter/index.html?clock=0.2' desktop en shots --storage=nachtfalter
```

- `core.test.mjs`: module defaults, venues, the clock, settings, saves, paks, and that the core stays headless.
- `sample.test.mjs`: the sample's two nights and market day; tables, not a row; coffee short or long; the respect
  lint refusing a module that would reward drunkenness; keys for all of the writing.
- `session.test.mjs`: a year as commands replays to the same game; a game master's evening; two listeners.
- `ui.test.mjs`: every interface key the host uses has default words in both languages.
- `gm-runner.test.mjs`, `gm-mcp.test.mjs`, `milestone.test.mjs`: the GM runner (seats, overhearing and attention
  per character, the bill, pacing, replay, nothing of the GM's to the players), its MCP server over stdio, and The
  Crooked Milestone's writing and evenings.
- `openinn-host.test.mjs`: the story layer on a stand-in OpenInn: neighbours from seat anchors, an expected regular, a
  conversation overheard, a visit's story, a join, a question, a gesture as a treat, the close, the log replayed.
