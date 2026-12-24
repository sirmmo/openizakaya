# Running a tavern evening: the GM runner

The **GM runner** (`hosts/gm/`) lets a game master run an OpenIzakaya module live, at a tabletop. An AI can
also run it, as narrator, for a human GM, through MCP.

The runner is the room. It brings people in, seats them well, and knows who can overhear whom from where. It
keeps each player character's seat, attention, notebook and bill. Underneath it, the story layer
(`hosts/layer.js`) keeps the regulars' arcs, the overheard talk, the notes and the joins. The players'
interactions in the tavern sit on top of an underlying story, and the runner keeps the two apart.

Every result keeps three kinds of words apart:

| Part | Who it is for |
|---|---|
| **TABLE** | Anyone at the table may hear it. Read it out, or narrate it. |
| **FOR &lt;NAME&gt; ONLY** | Only that character's player: something they overheard, a note in their notebook. Tell it privately. |
| **GM ONLY** | What is true behind a rumour, what is coming tonight, secrets, hooks, levers, optional rules checks and the suggestion. Never tell the players. |

The module's GM layer (`data/gm.json`, [below](#the-gm-layer-datagmjson)) only ever goes to the GM. A test
checks this (`tests/gm-runner.test.mjs`).

Contents: [Quick start](#quick-start) · [An evening, step by step](#an-evening-step-by-step) ·
[With an AI narrator (MCP)](#with-an-ai-narrator-mcp) · [The JS API](#the-js-api) ·
[The next beat](#the-next-beat-the-smart-part) · [The GM layer](#the-gm-layer-datagmjson) ·
[Rules hints](#rules-hints-srd-521) · [Fitting the table's tools](#fitting-the-tables-tools-tabula-ofm-npcs-foundry) ·
[Tests](#tests)

## Quick start

The sample tavern is **The Crooked Milestone** (`modules/milestone/`). It is an inn built around an old
milestone at a crossroads, in any fantasy world, with five regulars and four evenings, in English and
Italian. It is CC BY 4.0.

**At a terminal:**

```sh
node hosts/gm/cli.mjs modules/milestone --party "Ada,Ben,Cai" --seed wendle-1 --lang en --system srd-5.2.1
gm> open
gm> seat ada hearth
gm> seat ben gallery
gm> next            # what to do now, and why (GM only)
gm> advance
gm> help
```

**As an MCP server**, for Claude Code, Claude Desktop or any other MCP client. First install it:

```sh
npm ci --prefix hosts/gm/mcp            # once: the MCP SDK and zod
```

Then add it to Claude Code:

```sh
claude mcp add openizakaya-gm -- node /path/to/openizakaya/hosts/gm/mcp/server.mjs
```

Or add it to a client's configuration file:

```json
{ "mcpServers": { "openizakaya-gm": { "command": "node", "args": ["/path/to/openizakaya/hosts/gm/mcp/server.mjs"] } } }
```

By default the server talks over **stdio**. To serve it over **Streamable HTTP** instead (POST, with SSE
streams for the replies) on `http://127.0.0.1:8931/mcp`:

```sh
node hosts/gm/mcp/server.mjs --http 8931
```

The HTTP mode has no authentication. Keep it on localhost (`OPENIZAKAYA_GM_HOST` changes the address), or
put it behind a proxy that has authentication. The server reads two more environment variables:

- `OPENIZAKAYA_MODULES`: where the modules are (default: the repository's `modules/`).
- `OPENIZAKAYA_GM_SAVES`: where `save` and `load` write and read (default `~/.openizakaya-gm/saves`).

You need Node 18 or later.

## An evening, step by step

1. **Open the tavern** with the party: one listener per player character.
   - The *seed* fixes the evening: the same seed and the same commands always give the same evening.
   - Each character starts standing. The opening result gives the table the evening's name and weather, and
     gives the GM what tonight holds and who is expected.
2. **Seat the characters** where their players want: a seat number or an area (in the Milestone: `hearth`,
   `table`, `counter`, `nook`, `snug`, `gallery`, `yard`).
   - Where a character sits decides whom they can overhear. That means the people beside them, plus the
     module's one-way *earshot*: from the gallery you hear the long table below, and from the counter's end
     stool you hear the Nook through its thin wall.
3. **Play the house's opening** (`story 1:intro`). The keeper's own moment opens each evening, and her small
   arc runs through these openings.
4. **Advance time.** People come in, and the keeper seats them well, beside whoever tonight's talk wants
   them beside.
   - Neighbours who have sat together a few minutes start talking.
   - Each player whose character is within earshot gets a private teaser: *“…a road that isn't on the
     stone…”*.
5. **Listen.** A character listens, which spends one of their attention (three an evening). The
   conversation is told to that player alone, and its notes go into their notebook.
   - Several characters within earshot can each listen to the same talk, once each.
   - If nobody can hear a conversation, the suggestion says which free seat could. The GM can offer that
     seat in the fiction: a draught, a free stool, a spilled cup.
6. **Play stories.** A regular whose story is ready brings it: their visit's scenes. The GM plays it when it
   suits the table, to the characters within earshot (or to those named in `with`).
   - Choices in a scene are the GM's.
   - At a table, the GM asks the players what their characters do, then picks the option that fits.
7. **Join and ask.** Two notes on one subject, in one notebook, can be joined. The player sees that they
   fit. The join becomes a question for a regular (asked from a seat near them), or a gesture (the right
   thing served to them: `serve <pc> hearthtea to=sefa`).
   - If one character heard half of it and another heard the other half, their players can share it in the
     fiction: `tell ben ada <note>`.
8. **Serve and bill.** Orders go on each character's bill, in the module's coins (10 cp = 1 sp,
   100 cp = 1 gp; in Italian, mr, ma, mo).
   - Some drinks come *warmed*, *from the cask* or *from the cellar*.
   - The respect rules hold. After a few drinks the keeper sets down an infusion, and nothing is ever
     gained by drinking: no secret, no favour, no bonus. Alcohol-free drinks count the same. Pipes are
     smoked in the yard.
9. **Decide.** When a regular offers a hook, record what the party chose: `decide guide taken`.
   - Later scenes can read the choice as a flag (`flag:hook_guide=taken`).
   - The suggestion follows up the hooks the party took, and closing the evening lists what to prepare for
     the next session.
10. **Close** the evening. The close counts the stories played, lets regulars leave keepsakes, and lists the
    follow-ups. Open the next evening when the table meets again. Save at any time; a save is the log.

## With an AI narrator (MCP)

The server exposes three kinds of things.

**Tools.** The core tools are:

| Tool | What it does |
|---|---|
| `open_tavern` | Opens a tavern: the module, the party, the seed, the language, an optional rules system. |
| `seat` | Seats a player character. |
| `advance` | Lets time pass. |
| `overhear` | Says what a character can hear from their seat now. |
| `listen` | A character listens to a conversation. |
| `ask` | A character asks the question a join gave them. |
| `serve` | Puts an order on a character's bill. |
| `next_beat` | Suggests what to do next, and why. |
| `scene` | Plays a regular's story, or picks an option in an open scene. |
| `decide` | Records what the party chose about a hook. |
| `notebook` | Shows a character's notebook. |
| `bill` | Shows a character's bill, or settles it. |
| `save`, `load` | Save the tavern as its log, and rebuild it from one. |

There are also `open_evening`, `move`, `join`, `tell`, `gm_view`, `room` and `close_evening`.

**Resources:**

- `tavern://room`: who sits where, as the table sees it.
- `tavern://gm`: the GM's view.
- `tavern://notebook/{pc}`: each character's notebook.
- `tavern://log`: the command log.

**Prompts:**

- `narrate_arrival`: narrate the room as the party walks in.
- `run_next_beat`: run the next beat.
- `summarise_evening`: two summaries of the evening, one for the players and one for the GM.

The server's instructions tell the narrator how to treat each part of a result:

- Narrate the TABLE parts.
- Give each FOR … ONLY part to that player privately. Each player's notebook is private to that player.
- Never reveal GM ONLY text, not even as a hint or a check result.
- Ask the human GM before anything that cannot be undone or changes the campaign: a choice that settles a
  regular's fate, a hook decided, closing the evening, loading a save.
- Leave room for the players after every story moment.

The tool descriptions repeat these rules where they matter.

A short evening, as tool calls and what came back (trimmed):

```text
>>> open_tavern {"party":["Ada","Ben"],"seed":"wendle-1","system":"srd-5.2.1"}
Tavern open: The Crooked Milestone (4 evenings). Party: Ada = ada, Ben = ben. Areas: hearth 1–3, table 4–9, …
[TABLE — the players may hear this]
  The Crooked Milestone: The eve of the market. 17:30, clear, 12°.
[GM ONLY — never read this out or tell it to the players]
  Tonight (GM): Every regular comes for the first time. Seed the names; let the players pick their seats. …
  Expected: Sefa 17:59 (sefa-1), Oduya 18:04 (oduya-1), Ama 18:30 (ama-1), Caravan factor 18:35, …

>>> seat {"pc":"ben","area":"gallery"}
[TABLE — the players may hear this]
  Ben sits: the gallery (17).
[FOR BEN ONLY — tell only Ben’s player, privately]
  The gallery: a balcony over the long table: you hear the table below without being part of it.

>>> advance {"to":"next"}
[TABLE — the players may hear this]
  18:04 — In comes a tall woman in a salt-white scarf, sixty or so, who counts her steps. Seat: the long table (4).
[GM ONLY — never read this out or tell it to the players]
  Oduya Fenn (regular, stranger): brings oduya-1.

>>> next_beat {}
[GM ONLY — never read this out or tell it to the players]
  Next: story {"story":"1:oduya"} (for ben)
  Why: Oduya has a story (oduya-1); Ben can hear it.

>>> scene {"story":"1:oduya"}
[FOR BEN ONLY — tell only Ben’s player, privately]
  Oduya: North Road, twelve leagues. Salt Road, nine. Mill Road, five. And this face, smooth as an egg.
  Oduya: It said something once. I drove the last wagons over the road it pointed to, the spring the Ninefold Bridge fell.
[GM ONLY — never read this out or tell it to the players]
  Optional check (SRD 5.2.1): DC 12 Wisdom (Insight) — She is not misremembering anything; she is afraid of that road, …
  Choice in oduya-1-served (the GM decides, or asks the players what they do; …):
    1. [cm-o1s-c1] “Tell me about that road.” — she says a little
    2. [cm-o1s-c2] “More tea?” — she keeps her quiet

>>> scene {"option":1}
[FOR BEN ONLY — tell only Ben’s player, privately]
  Oduya: The Low Road. Down the river to the coast towns, two days instead of four. Nobody walks it now.
  Into Ben’s notebook: Oduya drove the last wagons over the Ninefold Bridge on the Low Road, the spring it fell.
[GM ONLY — never read this out or tell it to the players]
  Beat oduya-1 played (Oduya).
  Note o_lastcaravan (Ben): true — She did drive the last wagons over; it was the morning before the ninth arch went.
```

## The JS API

```js
import { loadTavernDir } from './hosts/gm/node.js';            // Node; a browser or VTT reads the same files its own way
import { createTavern, replayTavern, lintGm } from './hosts/gm/runner.js';
import { resultText, gmText } from './hosts/gm/text.js';      // results and views as text

const { content, gm } = await loadTavernDir('modules/milestone');
const T = createTavern(content, gm, { seed: 'wendle-1', party: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }], lang: 'en', system: 'srd-5.2.1' });
const r = T.dispatch({ c: 'open', evening: 1 });  // → { ok, why?, table: [], private: { ada: [] }, gm: [], data: {} }
T.dispatch({ c: 'seat', pc: 'ada', area: 'hearth' });
T.dispatch({ c: 'advance', to: 'next' });         // or { minutes: 15 } or { to: 'end' }
const same = replayTavern(content, gm, T.save()); // the same tavern, byte for byte
```

**Commands** (`T.dispatch`) are plain JSON. Every one is kept in `T.log`:

| Command | What it does |
|---|---|
| `open {evening?}` | Opens an evening: the next one, or the one given. |
| `seat {pc, seat? / area?}` | A character sits, or moves. With `seat: null` they stand. |
| `move {who, seat? / area?}` | The GM moves someone in the room. |
| `advance {to: 'next' / 'end'}` or `{minutes}` | Time passes. |
| `listen {pc, conv}` | A character listens to a conversation. |
| `join {pc, join}` | A character puts two notes together. |
| `tell {pc, to, note}` | One character tells another what they heard. |
| `ask {pc, join}` | A character asks the question a join gave them. |
| `story {story, with?}` | Plays a waiting story. |
| `choose {option}` | Picks an option in the open scene, by id or number. |
| `serve {pc, item, option?, to?, free?}` | Puts an order on a character's bill, for them or for someone in the room. |
| `settle {pc}` | A character pays their bill. |
| `decide {hook, choice: 'taken' / 'refused' / 'later', note?}` | Records what the party chose about a hook. |
| `leave {who}` | Someone leaves. |
| `close {}` | The evening ends. |

**Queries** change nothing and are not logged:

| Query | What it gives |
|---|---|
| `T.room()` | Who sits where. |
| `T.overhear(pc)` | What that character can hear now. |
| `T.notebook(pc)` | That character's notebook. |
| `T.bill(pc)` | That character's bill. |
| `T.scene()` | The choice waiting, if any. |
| `T.gmView()` | The GM's view: the undercurrent, arcs, rumours with their truth, what is coming, the talk going on and who can hear it, stories, questions and gestures ready, hooks, levers, the party, the suggestion. |
| `T.nextBeat()` | The suggestion. |
| `T.summary()` | The evening's summary. |

**Determinism:** a tavern is `{ seed, party, lang, system, rules, commands }`. Everything random is seeded by
the seed and the evening (`engine/season.js` `rng`), so the same log gives the same game, the same bills and
the same words. A save is the log (`T.save()`), and `replayTavern` rebuilds the tavern from it.

**Rule switches** (`createTavern(…, { rules })`):

- `askNear` (default on): a question is asked from a seat near the person.
- `pace` (default 20 minutes): two story moments within this time and the suggestion is to wait.
- `lookAhead` (default 10 minutes): a conversation ending this soon, or a regular leaving, is urgent.

The story layer's own switches are in `STORY_RULES` (`hosts/layer.js`).

## The next beat: the smart part

`nextBeat()` (and the MCP `next_beat` tool) gives one thing to do, why, and a few alternatives. It works in
this order:

1. **A choice waiting** comes first.
2. **What would be lost if not done soon** scores highest:
   - a conversation about to end;
   - a story on its last evening, because a beat whose window closes unplayed is missed and the arc may
     drift;
   - a regular about to leave.
3. **The spotlight.** Among characters who could take it, it picks the one who has had least tonight
   (fewest story moments). If nobody can hear something, it suggests a free seat that could.
4. **Hooks the party took** come forward: that regular's stories score higher.
5. **Notes that join** go to that player privately, so they make the connection themselves.
6. **Don't flood the table.** After two story moments within `pace` minutes, if nothing would be lost, it
   says to let the table breathe: advance ten minutes and let the players play their characters.
7. **Otherwise**, it advances to the next arrival.

## The GM layer: data/gm.json

A module for the GM runner adds `data/gm.json` (or names another file in `module.json`, `files.gm`). Every
field is optional, and `tools/lint.mjs` checks it with `lintGm` (`hosts/gm/runner.js`).

**Fields the players may see:**

| Field | What |
|---|---|
| `areas` | Named places, each `[{ id, seats, name, about, quiet?, outside? }]`. Every seat is in one. Players see the names and the about. |
| `looks` | How each person looks to players who haven't met them. A regular is named once met. |
| `coins` | How a bill is written, largest coin first: `[{ id, cp, name }]`. The last coin is the module's money unit. |

**Fields for the GM only** (never in anything the players get):

| Field | What |
|---|---|
| `earshot` | One-way listening beyond the venue's neighbours: `{ "<listener seat>": [seats heard] }`. |
| `groups` | Walk-ins who come together. |
| `stay` | How long walk-ins and regulars stay, in minutes. |
| `staff` | The keeper and the servers. |
| `undercurrent` | The story under all the stories. |
| `offstage` | People who are talked about and never come in. |
| `regulars` | For each regular, `{ npc, secret, wants }`. `npc` is a link to an NPC service, below. |
| `rumours` | For every note, `{ truth: "true" / "half" / "false", behind? }`. The lint wants one for every note. |
| `hooks` | `[{ id, who, beat, title, pitch, gm }]`: what a regular offers, after which beat, what it leads to. |
| `levers` | `[{ id, kind: room / job / contact / favour, price?, title, text, if? }]`: what the tavern can offer the party, each a GM suggestion. `if` is a story condition. |
| `evenings` | `[{ n, title, coming }]`: what each evening holds. |
| `placement` | How to put the tavern in a campaign or on a map. |
| `rules` | Optional rules hints, by system: `{ "<system>": { name, attribution, about, checks: [{ id, at: { line } / { note }, check, dc, reveals }], creatures, levers } }`. |

**The respect rules on the GM's side** (the lint checks them): a gesture is never an alcoholic drink, and no
lever turns on getting anyone drunk.

## Rules hints (SRD 5.2.1)

Rules hints are off unless the tavern is opened with a system (`system: "srd-5.2.1"`). With it, a line or a
note that has a check gives the GM, and only the GM, an optional prompt such as *Optional check (SRD 5.2.1):
DC 12 Wisdom (Insight) — …*. The check is the GM's to call or skip. The story never waits on a roll.

A module that uses SRD terms includes the SRD's own attribution, word for word. The Milestone's is in its
`CREDITS.md` and in `data/gm.json`. Use only SRD 5.2.1 terms, and no product names.

## Fitting the table's tools: Tabula, ofm-npcs, Foundry

Nothing here is built yet. What is ready, and what each link would take:

**A Tabula party log** (`/srv/ofm/table-protocol`). The runner's log has the same shape as a holding
engine's: a seed and plain-JSON commands. The OpenBastion pattern fits it:

- a holding with `engine: "openizakaya/1"`, attached by `holding.attach`, with
  `init: { seed, params: { module, party, lang, system } }`;
- each command as a `holding.order`, with `order: { op: "<c>", …args }`;
- after each evening, a `holding.report` with a fingerprint, for example a hash of `JSON.stringify(T.L.game)`;
- the evening bracketed by `session.start` and `session.end`, with the summary (`T.summary()`) in the end;
- table-facing moments (a regular met, a hook offered) as `event.raise` entries with the order in `causes`.

Two things need care:

- A tavern holding type would be an addition to the rules model, not to the protocol.
- Notes, private views and the GM layer never go in a `to: "table"` entry. A character's notebook can go to
  `seat:<id>`.

**ofm-npcs** (`/srv/ofm/vtt/services/npcs`). A regular maps to an NPC with `data/gm.json`,
`regulars.<who>.npc = { world, id, bbox }`. The service generates people per frame, so the bbox lets a host
fetch them again. A host can then show the NPC's look and stats beside the regular's story. Curated NPCs
(`<world>-<id>`) are the stable choice.

**A Foundry module** (`openizakaya-foundry`, planned). It would follow the conventions of the existing OFM
and Tabula modules: compatibility 12–13, `game.modules.get(id).api`, world settings, flags, and a recommends
link to `tabula-foundry` and `ofm-npcs`. In it:

- the scene's tokens on seat tiles give `seat` and `move`;
- the GM's actor list gives the party;
- `T.dispatch` runs on the GM's client, and the log is kept in a world setting;
- TABLE lines go to chat, FOR … ONLY lines to whispers or journal pages owned by that player, and GM ONLY
  lines to the GM's journal;
- the runner's results are already partitioned that way, so nothing has to be filtered.

## Tests

```sh
npm ci --prefix hosts/gm/mcp      # for the MCP test
docker run --rm -v $PWD:/w -w /w node:22-bookworm node --test tests/*.test.mjs
node tools/lint.mjs modules/milestone
```

`tests/gm-runner.test.mjs` covers:

- seats and areas;
- overhearing from a seat, and attention and notebooks per character;
- telling, questions asked from near, and a gesture;
- coins and the care rule;
- pacing;
- four evenings replayed from the log;
- no GM-only text ever in what the players get.

`tests/gm-mcp.test.mjs` spawns the MCP server over stdio and runs a short evening through tool calls.

`tests/milestone.test.mjs` checks the module's writing and plays its evenings in the web host's engine.
