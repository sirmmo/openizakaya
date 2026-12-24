// The GM runner (hosts/gm/runner.js) on The Crooked Milestone (modules/milestone): seats and areas,
// what each character can overhear from where they sit, one attention and one notebook per
// character, telling, questions asked from near, a gesture served, the bill in coins and the care
// rule, the smart suggestion's pacing, four evenings replayed identically from the log, and the GM's
// layer (data/gm.json) never in what the players are given.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ROOT } from './load.mjs';
import { loadTavernDir } from '../hosts/gm/node.js';
import { createTavern, replayTavern, lintGm, hears, coins, suggest } from '../hosts/gm/runner.js';
import { roomText, overhearText, notebookText, billText, resultText } from '../hosts/gm/text.js';
import { lintModule } from '../engine/lint.js';

const { content: C, gm: G } = await loadTavernDir(join(ROOT, 'modules/milestone'));
const PARTY = [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }, { id: 'cai', name: 'Cai' }];
const tavern = (o = {}) => createTavern(C, G, { seed: 'test-1', party: PARTY, ...o });

/** Plays an evening the way the suggestion says (first option in every choice). */
function playEvening(T, outs = []) {
  const D = (cmd) => { const r = T.dispatch(cmd); outs.push(r); return r; };
  D({ c: 'open' });
  D({ c: 'seat', pc: 'ada', area: 'hearth' }); D({ c: 'seat', pc: 'ben', area: 'counter' }); D({ c: 'seat', pc: 'cai', area: 'gallery' });
  for (let i = 0; i < 200 && T.E; i++) {
    const s = T.nextBeat();
    let cmd;
    if (s.do === 'choose') cmd = { c: 'choose', option: 1 };
    else if (s.do === 'advance' && T.E.t >= C.clock.close) cmd = { c: 'close' };
    else cmd = { c: s.do, ...s.args };
    const r = D(cmd);
    if (!r.ok && cmd.c !== 'advance') D({ c: 'advance', minutes: 5 });
  }
  if (T.E) D({ c: 'close' });
  return outs;
}

test('the module and its GM layer pass their lints', () => {
  assert.deepEqual(lintModule(C), []);
  assert.deepEqual(lintGm(C, G), []);
  assert.equal(Object.keys(C.arcs).length, 5);
  for (const a of Object.values(C.arcs)) assert.equal(a.beats.length, 4, `${a.who}: four beats`);
  assert.equal(C.calendar.nights, 4, 'four evenings');
});

test('the GM lint catches a rumour with no truth, a check at no line, a gesture of drink', () => {
  const bad = JSON.parse(JSON.stringify(G));
  bad.rumours.c_beast.truth = 'maybe';
  bad.rules['srd-5.2.1'].checks.push({ id: 'x', at: { line: 'nope' }, check: 'Wisdom (Insight)', dc: 10, reveals: {} });
  const C2 = { ...C, joins: [...C.joins, { id: 'mead-for-oduya', kind: 'gesture', who: 'oduya', item: 'mead', notes: [] }] };
  const p = lintGm(C2, bad).join('\n');
  assert.match(p, /c_beast: truth/); assert.match(p, /at no line nope/); assert.match(p, /never an alcoholic drink/);
});

test('seats and areas: a character sits by seat or area, a taken seat is refused', () => {
  const T = tavern();
  T.dispatch({ c: 'open' });
  assert.equal(T.dispatch({ c: 'seat', pc: 'ada', area: 'nook' }).data.seat, 13);
  assert.equal(T.dispatch({ c: 'seat', pc: 'ben', seat: 13 }).why, 'seatTaken');
  assert.equal(T.dispatch({ c: 'seat', pc: 'ben', area: 'nook' }).data.seat, 14);
  assert.equal(T.dispatch({ c: 'seat', pc: 'cai', area: 'nook' }).why, 'areaFull');
  assert.equal(T.dispatch({ c: 'seat', pc: 'zed', seat: 1 }).why, 'noSuchCharacter');
  // the counter's end stool hears the Nook through its thin wall; the gallery hears the table below
  assert.ok(hears(T, 12, 13) && !hears(T, 13, 12) && hears(T, 17, 5) && !hears(T, 5, 17) && !hears(T, 1, 13));
  assert.match(roomText(T), /\[Ada\]/);
});

test('overhearing is per character: from their seat, with their own attention', () => {
  const T = tavern();
  // evening 2 opens with three conversations to come (the storm)
  playEvening(T);
  T.dispatch({ c: 'open' });
  T.dispatch({ c: 'seat', pc: 'cai', area: 'yard' });
  T.dispatch({ c: 'seat', pc: 'ada', seat: 20 });
  for (let i = 0; i < 40 && !T.L.overheard().length; i++) T.dispatch({ c: 'advance', to: 'next' });
  const [o] = T.L.overheard();
  assert.ok(o, 'a conversation starts');
  const sa = T.E.guests[o.a].seat;
  const near = [...Array(20).keys()].map((i) => i + 1).find((s) => s !== sa && hears(T, s, sa) && !Object.values(T.E.guests).some((x) => x.left === null && x.seat === s));
  T.dispatch({ c: 'seat', pc: 'ben', seat: near });
  assert.ok(T.overhear('ben').some((x) => x.conv === o.conv), 'Ben, near, hears it');
  assert.equal(T.overhear('ada').length, 0, 'Ada, in the yard, hears nothing');
  assert.equal(T.dispatch({ c: 'listen', pc: 'ada', conv: o.conv }).why, 'outOfEarshot');
  const r = T.dispatch({ c: 'listen', pc: 'ben', conv: o.conv });
  assert.equal(r.ok, true);
  assert.equal(T.L.attention('ben'), C.M.attention - 1, 'Ben spent one');
  assert.equal(T.L.attention('ada'), C.M.attention, 'Ada kept hers');
  assert.ok(r.private.ben?.length && !r.private.ada && !r.table.some((l) => l.includes(':') && l.includes(T.content.scenes.get(o.conv).lines[0].en)), 'the talk is for Ben alone');
  assert.equal(T.dispatch({ c: 'listen', pc: 'ben', conv: o.conv }).why, 'alreadyHeard');
  // the notes are Ben's, not Ada's; Ben can tell Ada in the fiction
  const nb = T.notebook('ben').notes.map((n) => n.id), na = T.notebook('ada').notes.map((n) => n.id);
  const fresh = nb.find((id) => !na.includes(id));
  assert.ok(fresh, 'a note only Ben has');
  assert.equal(T.dispatch({ c: 'tell', pc: 'ben', to: 'ada', note: fresh }).ok, true);
  assert.ok(T.notebook('ada').notes.some((n) => n.id === fresh));
  assert.equal(T.dispatch({ c: 'tell', pc: 'cai', to: 'ada', note: 'no_such' }).why, 'unknownNote');
  // a second character within earshot may listen to the same talk, once
  T.dispatch({ c: 'seat', pc: 'cai', seat: [...Array(20).keys()].map((i) => i + 1).find((s) => hears(T, s, sa) && !Object.values(T.E.guests).some((x) => x.left === null && x.seat === s) && s !== near) });
  if (T.overhear('cai').some((x) => x.conv === o.conv)) assert.equal(T.dispatch({ c: 'listen', pc: 'cai', conv: o.conv }).ok, true);
});

test('a question is asked from near; a gesture is the right cup to the right person', () => {
  const T = tavern();
  playEvening(T); playEvening(T);
  T.dispatch({ c: 'open' }); // the Lantern Fair
  // give Ada the two notes the lowroad join needs, as if she had heard them
  for (const n of ['o_lastcaravan', 'p_fourth_road', 's_twocups', 'c_ford_station']) if (!T.notebook('ada').notes.some((x) => x.id === n)) T.L.dispatch({ c: 'act', a: { type: 'sceneDone', scene: null, notes: [n], by: ['ada'] } });
  T.dispatch({ c: 'seat', pc: 'ada', area: 'yard' });
  for (let i = 0; i < 40 && (T.E.t < 200); i++) T.dispatch({ c: 'advance', to: 'next' });
  for (const s of T.L.stories()) { T.dispatch({ c: 'story', story: s.id }); while (T.scene()) T.dispatch({ c: 'choose', option: 1 }); }
  if (!T.notebook('ada').joined.some((j) => j.join === 'lowroad')) assert.equal(T.dispatch({ c: 'join', pc: 'ada', join: 'lowroad' }).ok, true);
  if (T.L.questions('ada').some((q) => q.join === 'lowroad')) {
    assert.equal(T.dispatch({ c: 'ask', pc: 'ada', join: 'lowroad' }).why, 'notNear', 'from the yard she cannot ask');
    const ws = T.E.guests[T.L.questions('ada')[0].guest].seat;
    const near = [...Array(18).keys()].map((i) => i + 1).find((s) => hears(T, s, ws) && !Object.values(T.E.guests).some((x) => x.left === null && x.seat === s) && !Object.values(T.E.pcs).some((p) => p.seat === s));
    T.dispatch({ c: 'seat', pc: 'ada', seat: near });
    const r = T.dispatch({ c: 'ask', pc: 'ada', join: 'lowroad' });
    assert.equal(r.ok, true);
    while (T.scene()) T.dispatch({ c: 'choose', option: 1 });
    assert.ok(T.L.game.beats['oduya-3'] !== undefined, 'Oduya’s third beat played');
  }
  // the gesture: smoked tea for Sefa’s empty seat
  T.dispatch({ c: 'join', pc: 'ada', join: 'teodor' });
  const gs = T.L.gestures('ada').find((x) => x.join === 'teodor');
  if (gs) {
    const r = T.dispatch({ c: 'serve', pc: 'ada', item: 'hearthtea', to: 'sefa' });
    while (T.scene()) T.dispatch({ c: 'choose', option: 1 });
    assert.ok(T.L.game.beats['sefa-3'] !== undefined, 'the cup opened Sefa’s story');
    assert.ok(resultText(T, r).includes('Sefa'));
  }
});

test('the bill is in coins; past a few drinks the house sets down an infusion, and nothing is gained', () => {
  const T = tavern({ lang: 'it' });
  T.dispatch({ c: 'open' });
  T.dispatch({ c: 'seat', pc: 'ada', seat: 10 });
  T.dispatch({ c: 'serve', pc: 'ada', item: 'ale', option: 'cellar' });
  T.dispatch({ c: 'serve', pc: 'ada', item: 'mead' });
  assert.equal(T.dispatch({ c: 'serve', pc: 'ada', item: 'ale', option: 'lukewarm' }).why, 'noSuchOption');
  const third = T.dispatch({ c: 'serve', pc: 'ada', item: 'cider' });
  assert.ok(third.table.some((l) => /infuso/.test(l)), 'the care drink, set beside it');
  assert.ok(third.gm.some((l) => /never rewarded/.test(l)));
  T.dispatch({ c: 'serve', pc: 'ada', item: 'must', option: 'warmed' });
  const b = T.bill('ada');
  assert.equal(b.total, 4 + 10 + 4 + 3);
  assert.equal(b.coins, '2 ma 1 mr');
  assert.equal(coins(T, 123), '1 mo 2 ma 3 mr');
  assert.match(billText(T, 'ada'), /Totale|Total/);
  assert.equal(T.dispatch({ c: 'settle', pc: 'ada' }).data.paid, 21);
  assert.equal(T.bill('ada').total, 0);
});

test('the suggestion keeps the evening alive without flooding it', () => {
  const T = tavern();
  T.dispatch({ c: 'open' });
  assert.equal(T.nextBeat().do, 'story', 'the house’s own moment to open the evening');
  T.dispatch({ c: 'seat', pc: 'ada', area: 'hearth' });
  T.dispatch({ c: 'story', story: '1:intro' });
  // two story moments a minute apart: unless something would be lost, the table breathes
  T.E.moments.push({ t: T.E.t, who: ['ada'], kind: 'story', scene: 'x', story: 'y' });
  const s = suggest(T);
  if (s.do === 'advance') assert.match(s.why, /breathe|Nothing to hear|Quiet/);
  // the character who has had least tonight gets the next thing
  T.E.pcs.ada.moments = 5;
  for (let i = 0; i < 20 && !T.L.stories().some((x) => x.who); i++) T.dispatch({ c: 'advance', to: 'next' });
  T.E.moments = [];
  const n = T.nextBeat();
  if (n.for) assert.notEqual(n.for, 'ada');
});

test('the board and the questions a character can ask: what a player may see', () => {
  const T = tavern();
  T.dispatch({ c: 'open', evening: 1 });
  const b = T.board();
  assert.equal(b.title, 'The Crooked Milestone');
  assert.ok(b.menu.length >= 8 && b.menu.every((x) => x.id && x.name && x.coins && typeof x.price === 'number'));
  assert.ok(b.menu.some((x) => x.options.length && x.options.every((o) => o.id && o.name)));
  assert.ok(b.menu.some((x) => !x.alcohol), 'alcohol-free drinks on the board');
  assert.deepEqual(b.areas.map((a) => a.id), G.areas.map((a) => a.id));
  assert.deepEqual(b.party.map((p) => p.id), ['ada', 'ben', 'cai']);
  assert.deepEqual(T.asks('ada'), []);
  assert.deepEqual(T.asks('nobody'), []);
});

test('four evenings replay identically from the log, and the GM layer never reaches the players', () => {
  const T = tavern({ system: 'srd-5.2.1' });
  const outs = [];
  for (let n = 0; n < 4; n++) playEvening(T, outs);
  T.dispatch({ c: 'decide', hook: 'guide', choice: 'taken', note: 'they leave at dawn' });
  assert.equal(T.evenings.length, 4);
  assert.ok(Object.values(T.L.game.beats).length >= 15, `${Object.values(T.L.game.beats).length} beats played`);
  // replayed from JSON (as a save travels), the same game and the same words
  const R = replayTavern(C, G, JSON.parse(JSON.stringify(T.save())));
  assert.equal(JSON.stringify(R.L.game), JSON.stringify(T.L.game));
  assert.equal(JSON.stringify(R.tabs), JSON.stringify(T.tabs));
  assert.deepEqual(R.hooks, T.hooks);
  assert.equal(T.L.game.flags.hook_guide, 'taken');
  // every GM-only string of the GM layer (everything but how people look, the areas and the coins)
  const secret = [];
  const walk = (o) => { if (typeof o === 'string') { if (o.length > 24) secret.push(o); } else if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') Object.values(o).forEach(walk); };
  const { looks, areas, coins: _c, ...gmOnly } = G;
  walk(gmOnly);
  const player = [];
  for (const r of outs) { player.push(...r.table); for (const v of Object.values(r.private)) player.push(...v); }
  for (const pc of ['ada', 'ben', 'cai']) player.push(overhearText(T, pc), notebookText(T, pc), billText(T, pc), JSON.stringify(T.asks(pc)));
  player.push(roomText(T), JSON.stringify(T.board()));
  const all = player.join('\n');
  for (const s of secret) assert.ok(!all.includes(s), `GM-only text reached the players: ${s.slice(0, 60)}…`);
  assert.ok(!/\b(true|half|false) — /.test(all), 'no truth tags for the players');
  assert.ok(!/DC \d+/.test(all), 'no rules hints for the players');
  // but the GM got them
  const gmAll = outs.flatMap((r) => r.gm).join('\n');
  assert.match(gmAll, /Optional check \(SRD 5\.2\.1\): DC \d+ /);
  assert.match(gmAll, /: (true|half|false) — /);
});
