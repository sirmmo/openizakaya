# OpenIzakaya modules

A **module** is one venue: a folder with a manifest, `module.json`, and the data files it names. The engine
(`engine/`) plays any module; the web host (`web/`) shows it in a browser; other hosts (a tabletop VTT module,
the tests) can drive the same core. This file is the reference for every field the engine reads. The sample
module, `modules/nachtfalter/` (a coffee house open late: two nights, one regular), uses most of them in a few
hundred lines; read it beside this file.

Contents: [The folder](#the-folder) · [module.json](#modulejson) · [The venue](#the-venue) ·
[What is served](#what-is-served-menujson) · [The clock and the hand-written nights](#the-clock-and-the-hand-written-nights-nightsjson) ·
[The calendar and the economy](#the-calendar-and-the-economy-seasonjson) · [Upgrades](#upgrades-upgradesjson) ·
[People](#people-castjson-and-peopleidjson) · [Stories](#stories-arcs-beats-outcomes) · [Notes and joins](#notes-and-joins-notesjson) ·
[Scenes](#scenes-scenesidjson) · [Conditions](#conditions) · [Events](#night-events-eventsjson) · [Words](#words-uijson-glossaryjson-languages) ·
[The respect rules](#the-respect-rules) · [Hooks](#hooks) · [The web host](#the-web-host-web) · [Names kept from the first module](#names-kept-from-the-first-module) · [Checking a module](#checking-a-module)

## The folder

```text
my-venue/
  module.json            the manifest (below)
  index.html             the page, for the web host (copy the sample's)
  data/
    menu.json            stations, service options, items, the cover dish
    cast.json            the host, the narrator, walk-ins, topics, clashes
    notes.json           shared notes and subjects (each regular's are in their own file)
    nights.json          the clock; hand-written nights (a tutorial), if any
    season.json          the calendar (weeks of nights), event rules, the economy, walk-ins by day
    upgrades.json        what can be bought on market day, and its effects
    events.json          night events' words and intros, ambient conversations
    glossary.json        words the text marks [[like_this]]
    ui.json              the module's own interface words (the engine's lang/ui.json has the rest)
    scenes/index.json    every scene file, by id (the host loads what the index lists)
    scenes/<id>.json
    people/index.json    every regular's file, by id
    people/<id>.json     one regular: the person, their notes and joins, their arc, postcards, keepsake
  js/hooks.js            optional: the module's own code (see Hooks)
  data/gm.json           optional: the game master's layer, for the GM runner (docs/GM.md, The GM layer)
```

`files` in `module.json` can move any of these (`"files": { "menu": "data/drinks.json" }`). Every text field is an
object with one string per language: `{ "en": "…", "it": "…" }`.

## module.json

Every field has a default (`engine/content.js`, `MODULE_DEFAULTS`); a module writes what differs. Objects merge with
the defaults; arrays and plain values replace them.

| Field | What | Default |
|---|---|---|
| `format` | `"openizakaya/1"` | |
| `id` | the module's id: saves carry it, and a save file from another module is refused | `"module"` |
| `title`, `venueName` | the game's name; how the interface names the place ("the Nachtfalter") | |
| `sign` | a short word drawn on the title screen's lantern (optional) | none |
| `version` | the content version written into saves | `"1"` |
| `languages` | the module's languages, the first is the default | `["en"]` |
| `storage` | the prefix of the host's storage keys (`<storage>.saves`, `<storage>.settings`) | the id |
| `people` | `host` (the person behind the counter: the player), `narrator`, `letters` (who writes the weekly letter) | `host`, `narr` |
| `money` | `symbol`, `decimals`, `locales` (number format per language), `start` (money on night 1), `overdraft` (how far below zero the market day lets you buy) | `€`, 2, 1000, −400 |
| `time` | `from`: the clock's reading at minute 0 (`"21:00"`) | `"18:00"` |
| `venue` | the seats and who sits beside whom: [The venue](#the-venue) | 8 in a row |
| `listeners` | how many people listen and keep a notebook (one per player character) | 1 |
| `attention` | conversations each listener can follow per night | 3 |
| `timing` | minutes: `patienceMinutes` (per patience pip), `settle`, `coolAfter` (a hot plate goes cold), `overheardAfter`, `overheardFor`, `listenCost`, `fullLeaveAfter`, `counterSlots`, `smokeMinutes`, `leaving` | 15, 2, 8, 3, 25, 6, 12, 2, 6, 1.5 |
| `service` | `default` (the option poured when none was chosen), `guess` (what the simulated player picks), `hotFrom` (options from this index on are hot), `fallbackDrink`, `partnerDrink`, `walkinDrinks` | |
| `pantry` | `fallback` (a pantry dish served when the board runs dry), `firstWeek` (the dishes on offer before the first market day) | |
| `closing` | `item`: the dish that closes the night, offered late | none |
| `respect` | [The respect rules](#the-respect-rules) | |
| `stages` | the stages a regular goes through: [Stories](#stories-arcs-beats-outcomes) | 5 stages |
| `keepsake` | `afterBeat` (the beat after which a regular leaves something on the shelf), `shelf` (how many fit) | 3, 4 |
| `tutorial` | `joinsFrom` (the night from which the "Now:" line suggests joins and the closing dish), `returning` (hand-written conversations that come back if missed) | 3, [] |
| `scheduler` | `maxBeats` (story beats per night), `regularChance` (a regular comes on one of their days without a story), `start` (minute the night opens), `walkins` `{ base, min, max, crowd, repeat }`, and times (`billBy`, `walkinsUntil`, …) derived from the clock | 3, 0.55, 8 |
| `outcomes` | `drift { from, to, min }` (an arc with fewer than `min` of beats `from…to` played drifts away), `resolvedStages`, `settle` (`"lastBeatDue"` or `"end"`) | 2–5, 3 |
| `calendar` | `offNightsThisWeek`, `offNightsPerWeek` (nights the venue is open that the player doesn't see) | 1, 5 |
| `market` | `steps` (portion sizes), `peak` (price factor in season), `perStation` (board mix), `board` (dishes on the board), `stalls` and `stallDefault` (where the market's words say a dish comes from) | |
| `ending` | `scenes` (played in order after the last night), `choiceFlag` (the flag `choice:` conditions read), `lease` (the year's verdict), `keepsakeColours` | |
| `web` | the web host's settings: [The web host](#the-web-host-web) | |
| `room` | for a room another engine runs (hosts/layer.js, docs/ENGINE.md): `people` (the room's kind → a regular), `walkins` (the room's kind → walk-ins it may be), `items` (a module item → the room's word), `seasons`, `cold` (the cold seasons), `events` (`{ id: [week, night of the week] }`), `week` (nights a week), `phase` (the room's night), `arrive` (`[from, to]` minutes anyone is expected), `meet` (minutes between two who meet), `shelf` (the room's unit a keepsake needs), `neighbours` (`{ within, same }`) | none |

## The venue

```json
"venue": { "seats": 6, "neighbours": [[1, 2], [2, 3], [1, 3], [4, 5], [5, 6], [4, 6]], "quiet": [6], "draughty": [1] }
```

- `seats`: numbered from 1.
- `neighbours`: `"row"` (a counter: each seat beside the next) or a list of pairs. Two tables of three, a round
  table, a corner bench: any graph. People talk, clash and are overheard only between neighbours; the seat hints,
  the "Now:" line and the scheduled conversations all follow it.
- `quiet`: seats a person with the `quiet` trait likes a little. `draughty`: seats that cost mood on cold nights
  (rule `draught`), unless an upgrade with `noDraught` is bought.

## What is served: menu.json

```json
{
  "cover": { "price": 0, "cost": 0.05, "name": { "en": "a glass of water" } },
  "covers": [ { "id": "olives", "seasons": ["summer"], "cost": 0.4, "name": { "en": "olives" } } ],
  "stations": [ { "id": "machine", "slots": 1, "name": {…}, "sub": {…} } ],
  "counter": { "name": {…}, "sub": {…} },
  "options": [ { "id": "short", "station": "machine", "minutes": 2, "hot": true, "name": {…}, "deg": 60 } ],
  "items": [ … ],
  "glossary": { … }
}
```

- **The cover** (`cover`): what every guest gets on sitting down; its price goes on every bill. `covers`, if any,
  are the seasonal choices offered on market day (the cost changes, the price stays).
- **Stations**: where things are made, each with `slots` (how many at once). `counter` is always there (things
  served at once, `timing.counterSlots` at a time).
- **Service options** (`options`): the ways one drink can be served — a temperature, a pour from the cask or the
  bottle, a short or a long coffee. Each option has its own station and minutes, and `hot` (it can go cold on the
  pass). They are ordered: a guest who likes one option is pleased by it, a little less by its neighbours, and
  displeased by options two or more steps away. With `deg` on every option the order sheet shows a scale.
  A glossary word with the option's id gives it a written form and a gloss.
- **Items**: `id`, `kind` (`dish` or `drink`), `station`, `minutes`, `price`, `cost` (ingredients), `name`, `sub`, and:
  `tags` (what guests like and dislike: `warming`, `cooling` and `fish` are read by the rules too), `options`
  (`true`, or a list of option ids it can take), `alcohol`, `hot`, `seasons` (when it can be on the board), `shun`
  (seasons it is at its peak: cheaper and more pleasing), `board` (it can go on the board), `pantry` (always in the
  house, never counted), `fresh` (thrown away at the week's end), `portions` (counted, in the first week), `special`
  (served only by events and gestures), `needs` (an upgrade id), `offmenu`, `term` (its glossary word), `stall`.

## The clock and the hand-written nights: nights.json

```json
{ "clock": { "open": 0, "lastOrders": 150, "close": 180, "closingFrom": 90 },
  "nights": [ { "n": 1, "day": "fri", "weather": "snow", "deg": -2, "cold": true, "start": 8, "tutorial": true, "intro": "intro",
    "rules": { "patience": false },
    "arrivals": [
      { "who": "hedwig", "at": 12, "greet": "hedwig-1-door", "shime": "hedwig-buchteln", "billAt": 120,
        "rounds": [ { "scene": "hedwig-1-order", "eat": 6 }, { "choose": "food", "eat": 10 } ] },
      { "who": "tram", "after": "seated:hedwig", "delay": 4, "order": 0, "eat": 10 } ],
    "conversations": ["conv-hedwig-tram"], "next": "next.n1" } ] }
```

The night runs in minutes from `open` (0) to `close`; nobody new comes after `lastOrders`; the closing dish can be
offered from `closingFrom`. A hand-written night lists its arrivals: `at` a minute, or `after` a mark
(`greeted:<who>`, `seated:<who>`, `served:<who>:<round>`, `intro`) plus `delay`. Each arrival has `rounds`: a round
`wants` items, or plays a `scene` that sets them, or lets the host `choose` the food, then `served` (a scene once
served) and `eat` (minutes). `greet`, `bill`, `shime` (the closing dish's scene), `careScene` (played instead of the
order sheet at the drink past the care limit) are scenes; `order` picks a walk-in's line from their `orders`.
Nights the module doesn't write are built by the scheduler from the calendar. For a room another engine runs (the story layer), a hand-written night
needs no arrivals: `expect` (`[{ who, at, with }]`: whom to ask the room to bring), `conversations`, `intro` (a scene read
at a quiet moment) and `stories` (`[{ who, scenes }]`: scenes added to that person's visit).

## The calendar and the economy: season.json

```json
{ "seasons": { "winter": { "en": "winter" } }, "days": ["fri"], "coldBelow": 2,
  "weeks": [ { "w": 1, "season": "winter", "label": {…}, "span": 1, "letter": "letter-w1",
               "nights": [ { "day": "fri", "weather": "snow", "deg": -2, "event": "fog" } ] } ],
  "eventRules": { "fog": { "walkins": -2 } },
  "economy": { "weekly": { "rent": 160, "bills": 40 }, "offNightFactor": 0.7, "ingredientShare": 0.3, "overdraft": -200, "offNightFloor": 60 },
  "walkins": { "fri": 2, "rain": -1 } }
```

- **Weeks**: every week has the same number of played nights (`days`). After a week's last night comes the
  **market day**: the week's sums, the week's `letter` (a scene), the board, the market, the shop. `span` says how
  many real weeks a played week stands for: rent and the weekly costs are charged for each, and the nights you
  didn't see (`calendar.offNightsThisWeek` + `offNightsPerWeek` for each extra week) earn what yours did, times
  `offNightFactor`, less `ingredientShare`.
- **Weekly costs** (`economy.weekly`): any names; each has an interface line `sun.<name>`.
- **Event rules** change a night: `walkins` (±), `extra` (walk-ins who come), `start` (opening minute), `gift`
  `{ item, at }` (on the house for everyone seated), `stationsOff` (an upgrade with `keeps` keeps one going),
  `heat` (warming dishes please less), `stay` (walk-ins linger), `allRegulars`.
- **Walk-ins**: how many by day (`walkins[day]`), weather and events, more with a good name (the last 8 nights'
  mood) and with upgrades that add `walkins`.

## Upgrades: upgrades.json

```json
{ "upgrades": [ { "id": "second_group", "price": 120, "effects": { "slots": { "machine": 1 } }, "name": {…}, "effect": {…} } ] }
```

Effects: `slots` (more at a station), `shelf` (keepsakes that fit), `board` (dishes on the board), `walkins` (more
people pass by), `noDraught`, `coldWarming` (how much a warming dish pleases on a cold night; default 0.5),
`faster` `{ "<station>": 0.75, "min": 2 }`, `tagBonus` `{ "<tag>": 0.5 }`, `keeps` (stations it keeps working
when an event turns them off). An item with `"needs": "<upgrade>"` is served only once it is bought.

## People: cast.json and people/&lt;id&gt;.json

`cast.json` has `topics` (the ones people can share), `clashes` (`{ "a": "loud", "b": "quiet", "why": {…} }`: traits
that don't sit well side by side), and `people`: the host (`kind: "host"`), voices (`kind: "voice"`: the narrator,
a letter writer) and walk-ins (`kind: "walkin"`). A person:

| Field | What |
|---|---|
| `name`, `full`, `role`, `ref`, `refTo`, `refFrom` | how they are named (`ref`: in running text) |
| `topics`, `traits` | what they talk about; `loud`, `quiet`, `hurry` (and any trait a clash names) |
| `seat`, `patience` | their usual seat; patience pips |
| `likes` `{ items, tags, option }`, `dislikes` `{ items, tags }`, `likesText`, `dislikesText` | tastes, and how the order sheet says them |
| `drink` | a regular's usual drink |
| `orders`, `prefers` `{ drinks, tags }` | a walk-in's hand-written orders, and what they pick from on planned nights |
| `smokes` | steps outside after eating (never indoors) |
| `only`, `from`, `atRange`, `leaveBy` | walk-ins: only through events; from week n; when they come and go |
| `barks` | one-liners over the counter, lists by kind: `arrive`, `order`, `hello` (and `hello_<season>`), `good`, `ok`, `bad`, `dislike`, `temp` (their favourite option, again), `tempoff`, `cold`, `wait`, `left`, `clash`, `smoke`, `soldout`, `leave` |
| `remember` | `{ "firstOption": "<flag>", "is": "<option>", "line": {…} }`: the house remembers how they had it the first time (the flag), and the order sheet says the line when it was that option |
| `sprite`, `recolor`, `portrait`, `standin` | art: see [The web host](#the-web-host-web) |

A **regular** has their own file in `people/`: `{ id, person, subjects, notes, joins, glossary, arc, conversations,
postcards, bottle, partner }`. `partner` (`{ id, person }`) is someone who comes with them; `conversations` are
their ambient ones (`{ id, weeks, needs }`), heard on nights without a story; `postcards` (`resolved`, `open`,
`drifted`) are read on the ending's shelf; `bottle` `{ item, label }` is their keepsake (the item colours it).

## Stories: arcs, beats, outcomes

```json
"arc": { "days": ["fri"], "from": 1, "at": [14, 24],
  "beats": [
    { "n": 1, "id": "hedwig-1", "weeks": [1, 1], "authored": true, "main": "hedwig-1-order", "title": {…}, "summary": {…} },
    { "n": 2, "id": "hedwig-2", "weeks": [2, 2], "needs": ["join:misprint"], "visit": { "question": "misprint" }, "main": "hedwig-2-misprint", … } ],
  "resolved": ["beat:hedwig-2"] }
```

- A regular comes on their `days`, from week `from`, at a minute in `at`. A **beat** plays on a night they come, when
  its week window (`weeks`) is open and its `needs` hold; one beat per regular per night, in order;
  `scheduler.maxBeats` per night in all. A beat whose window closes unplayed is missed.
- `visit` says where its scenes play: `greet`, `order` (and `wants`), `served`, `served2`, `food: false`,
  `conversation` (an overheard one; `with` names the other regular, who then comes too), `question` and `gesture`
  (joins), `shime` (when the closing dish is offered), `bill`, `billAt`, `alone`, `partnerLate`. `events` makes a beat
  wait for an event night in its window. `authored` beats live in hand-written nights.
- `main`: the scene that makes the beat count as played.
- **Stages** (`module.stages`) are shown by name, never as numbers. Stages with `visits` come from visits alone; the
  first `keepsake` stage comes when the regular has left something on the shelf (after beat `keepsake.afterBeat`, if
  the shelf has room); a keepsake stage with `afterBeat` needs that beat too.
- **Outcomes**: *drifted* if fewer than `outcomes.drift.min` of the beats `from…to` were played (they stop coming);
  *resolved* if the arc's `resolved` conditions hold and their stage is one of `resolvedStages`; *open* otherwise.
  With `settle: "lastBeatDue"` the outcome is fixed when the last beat comes due (so the last beat's scenes can
  branch on `outcome:<who>=…`); with `"end"`, at the year's end.

## Notes and joins: notes.json

```json
{ "subjects": { "misprint": { "en": "the misprint" } },
  "notes": [ { "id": "t_misprint", "about": "tram", "subject": "misprint", "en": "…" } ],
  "joins": [ { "id": "misprint", "kind": "question", "who": "hedwig", "notes": ["h_misprint", "t_misprint"], "scene": "hedwig-2-misprint",
               "stage": "familiar", "en": "Ask Hedwig about the misprint.", "short": { "en": "Ask about the misprint" } } ] }
```

A scene line with `"note": "<id>"` writes the note into the listener's notebook. Notes that share a subject can be
**joined**: a `question` (asked when that person is seated, from `stage` on) or a `gesture` (an `item` served to
them, on the house; `"when": "cold"` for a cold night). A join that is a beat's `question` or `gesture` waits for
that beat's turn.

## Scenes: scenes/&lt;id&gt;.json

```json
{ "id": "hedwig-1-order", "beat": "hedwig-1", "budget": 6, "cast": ["hedwig"],
  "lines": [
    { "id": "h1o-01", "who": "narr", "en": "…" },
    { "id": "h1o-02", "who": "hedwig", "face": "happy", "note": "h_misprint", "if": "flag:x", "en": "…" },
    { "id": "h1o-03", "choice": [
      { "id": "h1o-c1", "en": "…", "tag": { "en": "what it does, in plain words" }, "set": { "wants": ["melange"], "option": "long", "flag": { "hedwig_x": true }, "mood": 1 }, "goto": "a" } ] },
    { "label": "a" }, { "goto": "end" } ] }
```

- Line ids are unique across the module. `who` is a person id; `style`: `thought`, `memory`, `letter`.
- An overheard conversation has `"overheard": true, "pair": [a, b], "teaser": {…}`: the pair must sit as neighbours.
- A choice option's `set`: `flag`, `mood`, `wants` (items replacing the order), `option` (a service option),
  `free` (items on the house), `log` (a line for the ledger's "What happened").
- `{ "label": "x" }`, `{ "goto": "x" }`, `{ "goto": "end" }`.

## Conditions

On lines and options (`if`), beats (`needs`), conversations (`needs`) and the arc's `resolved`; `!` negates, a list
means all: `flag:x` · `flag:x=v` · `note:id` · `join:id` · `used:id` (asked or made) · `heard:conv` · `present:who` ·
`night:>=n` · `week:>=n` · `beat:id` · `stage:who=id` · `stage:who>=id` · `season:id` · `outcome:who=resolved|open|drifted` ·
`upgrade:id` · `event:id` · `weather:id` · `cold` · `lease:<word>` (the year's verdict: `ending.lease`'s pass or fail
word) · `choice:x` (the value of the ending's choice flag).

## Night events: events.json

`events` `{ "<id>": { title, summary, intro } }` (the night card shows them; `intro` is a scene played at opening),
`conversations` (ambient ones not owned by a regular: `{ id, weeks, needs }`), `glossary`. What an event does is in
`season.json` → `eventRules`.

## Words: ui.json, glossary.json, languages

- **The interface**: the engine's `lang/ui.json` has every interface string in English and Italian, written for
  any venue; `{host}`, `{venue}`, `{cover}`, `{closing}`, `{cur}`, `{nights}` are filled in from the module. The
  module's `ui.json` overrides any key and must give its own: `day.<day>`, `stage.<stage>`, `topic.<topic>`,
  `tag.<tag>`, `weather.<weather>`, `season.<season>`, `sun.stall.<stall>`, `sun.<weekly cost>`, `goal.n<night>` and
  `next.n<night>` for hand-written nights, `end.lease.<verdict>`, `end.choice.<choice>`, `help.1…`, `cr.1…`,
  `title.sub`, `title.goal`, `title.year`. A module in another language adds that language to every text it has,
  and to the keys of `lang/ui.json` it uses (or a host supplies them).
- **The glossary**: `[[id]]` or `[[id|shown form]]` in any text marks a word; the entry is
  `{ "word": "…", "kana": "…" (optional: a second script), "en": "short gloss", "note": {…} }`. The web host glosses
  a word beside it the first time each night, and every marked word opens the glossary.
- **Text by keys**: `engine/i18n.js` `langFiles(raw)` turns all of a module's writing into one flat table per
  language with stable keys (`scene.<id>.<line>`, `person.<id>.name`, `note.<id>`, `ui.<key>` …), for hosts with
  their own translation system.

## The respect rules

```json
"respect": { "careAfter": 2, "careDrink": "tea", "smokingOutside": true, "drunkennessRewarded": false, "alcoholFreeEqual": true }
```

They are settings, and the engine checks them (`engine/lint.js`): getting someone drunk is never rewarded — past
`careAfter` alcoholic drinks the host thinks twice and can offer `careDrink` (alcohol-free, required on a menu with
alcohol), pouring anyway earns nothing, and `drunkennessRewarded` cannot be true; alcohol-free drinks score and count
like any other (`alcoholFreeEqual` cannot be false) and stand beside the others on the menu; whoever smokes steps
outside (`smokingOutside` must be true if anyone `smokes`). docs/WRITING.md has the writing side of the same rules.

## Hooks

A module may pass a little code (`js/hooks.js`, imported by its page and handed to `boot`, or to `loadModule` in a
test). The engine calls, if present: `migrateSave(game, fromVersion, content)` (a save in an older format: say what it
means now). Everything else is data.

## The web host: web

```json
"web": { "hook": "__myvenue", "pakMeta": "myvenue-pak-base", "pak": { "magic": "MYVENUE1", "key": "…" }, "music": { "winter": "slow" },
  "scene": { "cols": 10, "seats": [{ "x": 64, "y": 58 }], "tables": [{ "c": 2, "w": 3 }], "stools": "Chair",
             "stations": { "machine": 3, "counter": 5 }, "looks": { "machine": "machine" }, "wall": [ … ], "floor": { "row1": [ … ], "row2": [ … ] },
             "props": [ { "tile": "Vasepurple", "c": 9, "r": 1 }, { "anim": "Heater", "frames": 8, "c": 8, "r": 1, "upgrade": "heater" } ],
             "kitchenProps": [ … ], "upgrades": { "lantern": { "wall": 2, "tile": "Lanternwall", "mark": [[66, 6, 6, 9, "#c4432f"]] } },
             "cups": { "wine": { "tile": "Bottleandcup", "dx": 2 } }, "plates": { "stew": "#8e2a1f" }, "door": { "x": 4 } } }
```

- `hook`: a second name for the test hook (`window.__openizakaya` always exists).
- `pakMeta`, `pak`: where the module's packed art is (`<meta name="…" content="dist/">`, `?pak=…` overrides, `none`
  draws stand-ins) and the magic and key its own build tool scrambles it with (`web/pak.js`). The pak format keeps
  bought art from being served as plain files; nothing bought ever goes in a repository.
- `music`: season → music set (paks listed in the pak index).
- `scene`: the bar, in 32-pixel tiles, 4.5 rows. Without it: a row counter with a stool per seat. Seats are source
  pixel positions (`x`, `y`); `counter { from, to }` or `tables`; `stools` (a tile name or `false`); `stations` (the
  kitchen column of each, and of the counter); `looks` (how a station is drawn: `bath`, `grill`, `fryer`, `pot`,
  `machine`, `tap`, `box`); `wall`, `floor`, `props` (row 0 and 1), `kitchenProps`; `upgrades` (a wall tile or a
  drawn mark when bought); `cups` and `plates` (what is put in front of a guest); `windows` (where rain and snow
  show); `lights`; `door`; `hostCol`; `grillFish`. Tile names are keys in the module's art pak; a name the pak lacks
  is drawn as a stand-in, so a module with no art at all still has a room.
- A person's `sprite` and `recolor` (pairs of hex colours swapped on the sprite), `portrait`
  (`{ "kind": "image", "name": "portrait/<id>" }` or `{ "kind": "bust", "sprite": "…" }`) and `standin`
  (`{ skin, hair, coat, band }` colours for the drawn stand-in).
- The page: copy the sample's `index.html`; link `web/style.css`, then the module's own stylesheet if it has one.

## Names kept from the first module

The first module (Izakaya di mezzanotte) wrote its saves before the engine existed, and its saves must load. So the
state, the saves and the ledger keep its names, and the data reader accepts its older spellings:

| In state, saves, ledger, events | Means |
|---|---|
| `temp` (a ticket's, a served record's) | the service option chosen |
| `game.otoshi`, ledger `otoshi` | the week's cover dish, and its line on the bill |
| `game.shelf`, ledger `bottles` / `shelfFull`, `person.bottle` | keepsakes on the shelf |
| `phase: "sunday"`, `game.sundays`, ledger `saturday` | market day; the last night of a week |
| `game.lease` | the year's verdict (`ending.lease`'s pass or fail word) |
| `shime` (ticket), `shimeDone`, `arrival.shime`, action `offerShime` (also `offerClosing`), guide key `guide.shime`, tip `shime` | the closing dish |
| tip `otoshi`, tip `temperature` | the cover; the service options |

| In data files | Also read as |
|---|---|
| `menu.cover`, `menu.covers` | `menu.otoshi`, `menu.otoshis` |
| `menu.options`, item `options` | `menu.temps`, item `temps` |
| `clock.closingFrom` | `clock.shimeFrom` |
| `likes.option` | `likes.temp` |
| glossary `word` | glossary `romaji` |

## Checking a module

```sh
docker run --rm -v $PWD:/w -w /w node:22-bookworm node --test tests/*.test.mjs
```

`lintModule(content)` (`engine/lint.js`) lists what is wrong: seats and neighbours, stations, options, items,
upgrades, the respect rules, stages and keepsakes, the calendar, the ending's scenes. A module's own tests should
run it, play its year with the simulated player (`engine/autoplay.js` `playNight`, then `applyMarketDay` on market
days) and reach every outcome; `tests/sample.test.mjs` does this for the sample. `tests/play.mjs` plays the page in
a browser. docs/WRITING.md has a writer's checklist.
