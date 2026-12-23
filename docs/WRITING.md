# Writing for an OpenIzakaya module

This is the general part of a module's writers' guide: how the engine plays what you write, the style that suits
a dialogue box at a counter, the respect rules every module keeps, and how to check your work. A module adds its own
guide for its setting, its cast and its calendar (the first module's is its `data/WRITING.md`). The data formats are
in docs/FORMAT.md; the examples here come from the sample module, `modules/nachtfalter/`.

## How a regular's story is played (write to it)

Each regular has an **arc** of a few **beats**. A beat is a fixed node: it plays on a night the regular comes in, when
its **week window** is open and its **needs** hold at the start of the night. One beat per regular per night, in order.
A beat whose window closes without it playing is **missed**, and the arc may drift. Beats are *braided, not
branching*: a choice has at most three options, each with a short reaction (two to four lines), then the scene
rejoins. **A beat carries forward at most two flags**, which change a few later lines and the outcome.

A beat's **visit** says where its scenes play (all optional, at least one):

- `greet`: at the door, when the host welcomes them;
- `order`: when the host takes their first order (choices may set what they want: `"set": {"wants": ["tea"]}`, or how
  it is served: `"option": "long"`);
- `served`: once that first order is served; `served2`: once their food is;
- `conversation`: an **overheard** conversation with another regular (`with`) or a walk-in. The two must sit as
  neighbours; a listener spends attention to hear it; the host doesn't speak unless a choice lets them step in;
- `question`: a **join** — two notes on one subject become a question the host can ask (the join's scene);
- `gesture`: a join that is a dish served to them at the right moment (the join's `item`, maybe `"when": "cold"`);
- `shime`: when the host offers the closing dish late in the night — the last confidence of the evening;
- `bill`: when they pay and leave.

`main` names the one scene that makes the beat count. If it doesn't happen (they weren't seated side by side, the
question wasn't asked), the beat comes back on a later visit while its window is open.

**Outcomes**: *drifted* if too few of the middle beats were played (they stop coming; their *drifted* postcard
arrives at the end); *resolved* if the arc's `resolved` conditions hold *and* they reached a keepsake stage; otherwise
*open*. When the outcome is fixed as the last beat comes due, write that beat's scenes in two complete branches,
`"if": "outcome:<who>=resolved"` and `"if": "outcome:<who>=open"`, with shared lines around them. Drifted has no last
scene: only the postcard.

**Stages** are shown by name, never as a number: the module names them (a stranger, a familiar face, a regular, one
who keeps something on the shelf, a friend).

**Notes and joins.** A line with `"note": "<id>"` goes into the listener's notebook. Two notes with the same
`subject` join into a question ("Ask Hedwig about the misprint") or a gesture ("Serve her the strudel on a cold
night"). Notes can come from any scene: a beat, an overheard conversation, a letter, a walk-in's talk. Write the
noted line so it reads well on its own in the notebook.

**Ambient life.** On nights without a beat, regulars still come on their days: a `hello` bark at the door, their
usual drink, a dish from the board, and maybe an **ambient conversation** (in their file, `conversations`, each
with a week window and needs). These keep listening alive and give notes. Walk-ins come every night.

## Style

- **Short lines for a dialogue box**: usually 40–110 characters, never over 170. Typographic quotes and
  apostrophes (’ “ ” « » …).
- **Every language natural**, not a word-for-word translation of the other; the same `[[glossary words]]` and the
  same `{placeholders}` in each.
- Show, don't explain. Leave silences. One concrete, physical detail per scene (steam, a cup, rain on the window, a
  clock).
- Narration (`who: "narr"`) in the present tense, sparse. The host's thoughts: `"style": "thought"`; remembered
  words: `"style": "memory"`; letters: `"style": "letter"`.
- The host is warm and practical, never preachy. People are allowed to be wrong and stay wrong.
- Choices: at most three options; each has a `tag` saying its **effect** in plain words ("she keeps her cup here"),
  never its kind; each leads to a short reaction, then rejoins (`goto` a label). No right answer that punishes the
  others: the outcome comes from engagement across the year, not one pick.
- Expressions (`"face": "happy" | "sad" | "surprised" | "worried" | "neutral"`), sparingly.
- **Budgets**: a beat is about 20–36 lines in all; one scene at most 40; set `"budget"` on each scene to its line
  count or a little above (lines with text and choice options count). Overheard conversations 10–22 lines; ambient
  ones 8–14.
- **Barks** are one-liners over the counter, in the person's own voice: a few per kind, ids unique.

## Respect rules (every module)

- **Drunkenness is never rewarded** and never unlocks a secret. Past a few drinks the host thinks twice and can offer
  something without alcohol; cutting someone off, or calling them a taxi, is right and the game says so. Never set a
  flag that rewards one more drink. The engine enforces its side (docs/FORMAT.md, The respect rules); the writing
  keeps it too.
- **Alcohol-free drinks are equal choices**, on the menu beside the others, liked by people who like them.
- **Smoking happens outside**; scenes can happen there.
- **No stereotypes** of any people or place. Characters from another culture speak fluent, natural lines; learners
  make realistic mistakes; no comic accents, no costume. Words from another language are glossed (`[[id]]`) and,
  before a release, checked by a native speaker.
- **Real places** only as the module's guide allows; **hospitals, companies, clubs, bands, restaurants and sports
  teams stay unnamed**; no real brands.
- **Original work only**: nothing taken from other games, series or books — no borrowed characters, places, settings
  or signature scenes, and no game system's names.

## Files you write

- A scene: `data/scenes/<id>.json` (FORMAT.md, Scenes). Give its lines ids with a scene-specific prefix
  (`h2m-01`); `cast` lists the people whose portraits show.
- A regular: `data/people/<id>.json`: the person (topics, traits, seat, tastes, barks), subjects, notes and joins,
  the arc and its beats, ambient conversations, postcards (*resolved*, *open*, *drifted*: two to four sentences each,
  in their voice), and their keepsake's label.
- Walk-ins, the host and the voices: `data/cast.json`. Notes not owned by a regular: `data/notes.json`.
- New words: `data/glossary.json` (or the regular's own `glossary`). A flag's name starts with the regular's id
  (`hedwig_cup`).
- After adding files, update the indexes (`scenes/index.json`, `people/index.json`).

## A writer's checklist for a new module

1. **The venue** (`module.json`): seats and who sits beside whom; the quiet and draughty seats; the host; the
   currency and the opening time; the languages.
2. **What is served** (`menu.json`): stations and their slots; the service options of the house drink (and which
   station makes each); items with tags, seasons, prices and costs; the cover; the closing dish; a pantry fallback;
   alcohol-free drinks beside every alcoholic one, and the care drink.
3. **The clock and the calendar** (`nights.json`, `season.json`): opening, last orders, close, the closing dish's
   hour; the played weeks and their nights, weather and events; the weekly costs; walk-ins by day.
4. **The first night(s)** written by hand, teaching one thing each: greet and seat, serve, listen, join, close.
5. **People**: the host; three or more kinds of walk-in with barks and orders; topics that make neighbours talk;
   one clash at most.
6. **Each regular**: a person, an arc whose beats have windows that fit the calendar, notes that join, postcards,
   a keepsake; `stages` and `keepsake.afterBeat` that fit the arc's length; `outcomes` (drift, resolved, settle).
7. **Conversations**: the beats' overheard ones, ambient ones with week windows.
8. **Market day**: the board size, portion steps, stalls' words; upgrades and their effects; the weekly letter, if any.
9. **The ending**: its scenes; the verdict (`ending.lease`), if the year has one; the keepsake colours.
10. **Words**: `ui.json` with the module's own keys (days, stages, topics, tags, weather, seasons, stalls, goals and
    next lines for hand-written nights, help and credits lines); the glossary.
11. **Respect**: the rules above, in the data and in the writing.
12. **Check**: the lint and the module's tests (below), then a play-through in a browser, phone and desktop, in every
    language, and a first-time player's read of the screenshots.

## Checking your work

```sh
docker run --rm -v $PWD:/w -w /w node:22-bookworm node --test tests/*.test.mjs
```

A module's tests should run `lintModule`, check every line in every language, every referenced id, every path
through every scene, and play the year with the simulated player until every regular can end resolved, open and
drifted. The first module's `tests/content.test.mjs` is a complete example of the writing lint.

When you report back: your files; your line count; the flags you set and what reads them; the notes and joins;
cross-references to other people's notes and beats; anything you need that the engine doesn't do; and anything a
native-speaker reviewer should check.
