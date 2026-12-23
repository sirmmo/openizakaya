# How OpenIzakaya works

OpenIzakaya is a narrative engine for a room where people sit side by side: a counter, a few tables, a bar.
The player (or each player) serves, seats and listens; whom they put beside whom, what they serve and what they
overhear turn strangers into regulars with stories. A **module** is one venue (docs/FORMAT.md); the engine is
the same for all of them.

```text
engine/   the headless core: rules, scheduler, state, saves, settings, sessions. Pure ES modules, no DOM.
web/      the web host: the page, the canvas scene, art and sound paks, the market day and ending screens.
lang/     the interface's default words (en, it).
docs/     FORMAT.md (the module reference), ENGINE.md (this), WRITING.md (the writers' guide).
modules/  nachtfalter: the sample module.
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

**A virtual-tabletop host** (planned, not written): a module for a VTT where a game master runs an evening at an
inn and the players' characters are its listeners. What it would need, and what is ready:

- *Ready in the engine:* the headless core; the session log (sync it to the players over the VTT's sockets, store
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
