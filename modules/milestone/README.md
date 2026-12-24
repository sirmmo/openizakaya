# The Crooked Milestone · Il Miliario Storto

An inn built around an old milestone at a crossroads, in a market town of any fantasy world. Three of the
stone's faces give the distances to the North Road, the Salt Road and the Mill Road. The fourth face has been
worn smooth, or so everyone says. Five regulars come in over four evenings. Each brings a small story of
their own, and every one of those stories runs over the same thing, which nobody in town says aloud.

The module is written for a **tabletop evening**. A game master, or an AI helping one, runs it with the GM
runner (`hosts/gm/`, docs/GM.md). Each player character is a listener, with a seat, an attention of their
own and a private notebook. It also plays in the web host, with Wenna the keeper as the player.

- **Languages:** English and Italian.
- **Licence:** CC BY 4.0 (`LICENSE`). The optional rules hints use the SRD 5.2.1 (`CREDITS.md`).
- **Setting-neutral:** to put it in any campaign, rename the town (Wendle Cross), the river (the Wendle) and
  the coast towns. `data/gm.json`, `placement`, says how to put it on an OpenFantasyMap world.

## The room

| Seats | Place | What it is |
|---|---|---|
| 1–3 | the hearth bench | Warm, beside the milestone. Seat 3 sits at the end of the long table. |
| 4–9 | the long table | Three places facing three. |
| 10–12 | the counter | The end stool, 12, backs onto the Nook's thin wall and hears it. |
| 13–14 | the Nook | A quiet booth for two. |
| 15–16 | the Snug | A quiet booth by the yard door, with a draught. |
| 17–18 | the gallery | A balcony over the long table: from it you hear the table below. |
| 19–20 | the yard | Outside, by the stable. Pipes are smoked here and nowhere else. |

**The people of the house:**

- Wenna Tarrow keeps the inn. Her own small arc is about the lease on its ground, and comes out in each
  evening's opening scene.
- Kit runs the plates and the errands.
- Joss cooks and keeps the cellar.

## Food and drink

Prices are in copper (10 cp = 1 sp, 100 cp = 1 gp):

- **Drinks:** small beer 2 cp, ale 4, cider 4, mead 1 sp, and apple must 3 cp, which has no alcohol. Ale,
  cider, mead and the must come *warmed*, *from the cask* or *from the cellar*.
- **Kettle drinks:** hearth tea and a mint-and-nettle infusion, 2 cp each.
- **Food:** the stew of the day 8 cp, bread and cheese 5, a mutton pie 12, the house's milestone loaf 15,
  and honey oatcakes (4 cp) late in the evening.
- **For the GM:** a room, stabling, jobs and contacts are in `data/gm.json`, `levers`.

## The regulars and their hooks

| Regular | Who | Their four beats | The hook |
|---|---|---|---|
| **Oduya Fenn** | A retired caravan guard who counts everything | She reads the milestone. She tells Pell what the line on his map is. Asked about the Low Road, she tells what she saw at the ninth pier thirty years ago. | She will guide the party down the Low Road. |
| **Pell Quillan** | A scribe copying the roads survey for the reeve | The clerk wants one road left off the copy. Sefa recognises her brother's hand on his sheet. Asked about the reeve, he shows the margin note. | A true copy of the map, to carry where it will be believed. |
| **Ama Sorrel** | A herbalist nursing an old woman at the toll-house | Greyroot grows only on old wet stone. She tells Brannoc that the widow wants a witness. Told about the drowned arches, she repeats what the widow says in her fever. | Greyroot from the drowned bridge, and a witness at the widow's bedside. |
| **Brannoc Hale** | The toll-house's debt collector, who pays debts himself | He brings the lease letter. On the storm night he shows an old ledger page. Asked about the ninth, he says where the rest of that ledger is. | The strongbox ledger, and on Charter Night two toll-house men who want him in the yard: the fight that may happen. |
| **Sefa Ilun** | A glassmaker from the coast who orders two cups | She waits in the Nook. She reads her brother's last letter. A cup of smoked tea set for the empty seat (a gesture) makes her say where he meant to stop. | Go with her down the Low Road to find Teodor. |

**Walk-ins:** a caravan factor, a courier caught by the storm, two road wardens, two pilgrims, a minstrel at
the fair, a drover and a tinker. Their talk carries rumours, some true, some half-true, some false. Only
`data/gm.json`, `rumours`, says which.

## The four evenings

1. **The eve of the market.** Everyone comes for the first time.
2. **The storm.** Three conversations happen at once, the road patrol and a courier shelter from the rain,
   and nobody hears everything.
3. **The Lantern Fair.** Notes that fit together turn into questions, and a cup is set for an empty seat.
4. **Charter Night.** Each regular offers a hook, Brannoc brings the lease with two men behind him, and Wenna
   decides whether to sign.

The undercurrent, what is true, what each regular hides and what each evening holds are all in
`data/gm.json`. Players should not read it.

## Writer's note: extending it

- **A fifth evening and beyond.** Add a week to `data/season.json` (one night, `"day": "eve"`, an event if you
  like). Add a fifth beat to any regular, with `"weeks": [5, 6]`, and widen `outcomes.drift.to`. Beats that
  follow a hook can read the GM's decision as a flag: `"if": "flag:hook_guide=taken"`.
- **A new regular.** Add a file in `data/people/` (copy one). Give it four beats: a visit, a conversation
  with someone already there (`with`), a question or a gesture from two notes, then a visit that offers a
  hook. Add their notes to `data/gm.json`, `rumours` (every note needs a truth). Add how they look to
  `looks`, their secret to `regulars`, and their hook to `hooks`.
- **New walk-ins.** Add them to `data/cast.json`. Add their pairs to `module.json`, `room.walkins`, and to
  `data/gm.json`, `groups` if they come together. Give them a conversation in `data/events.json` with a week
  window.
- **Other rules.** Add a key beside `"srd-5.2.1"` in `data/gm.json`, `rules`, with checks at line or note
  ids. Keep rules out of the scenes themselves.
- **Check your work.** Run `node tools/lint.mjs modules/milestone` and
  `node --test tests/milestone.test.mjs tests/gm-runner.test.mjs`.

The respect rules hold here as in every OpenIzakaya module:

- Drunkenness is never rewarded. The runner lets the GM know when someone has had a few, and no secret,
  favour or bonus ever comes of it.
- Alcohol-free drinks stand beside the others.
- Pipes are smoked in the yard, never indoors.

## Files

- `module.json`: the venue, the menu's rules, the respect rules, and `room` (for the story layer).
- `data/`: the menu, the cast, the calendar, the events, the notes, the regulars (`people/`) and the scenes.
- `data/gm.json`: the game master's layer: areas and earshot, coins, how newcomers look, the undercurrent,
  rumours' truth, hooks, levers, evenings, and rules hints.
