// The sample module (Café Nachtfalter) plays: two nights with a market day between them, one
// regular whose arc resolves with a keepsake, tables instead of a row, coffee short or long.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadContent, loadRaw } from './load.mjs';
import { newGame, checkSave, DEFAULT_RULES, startNight, tick, act, seatHints, stageOf } from '../engine/rules.js';
import { nightFor, applyMarketDay, autoMarketDay, endingSummary, outcomeOf, nightsIn, leaseOutcome } from '../engine/season.js';
import { playNight } from '../engine/autoplay.js';
import { lintModule } from '../engine/lint.js';
import { langFiles } from '../engine/i18n.js';

const C = await loadContent();

function year(opts = {}) {
  let g = newGame(C, opts.seed ?? 99);
  const nights = [];
  while (g.phase !== 'ending') {
    if (g.phase === 'sunday') { g = applyMarketDay(C, g, autoMarketDay(C, g)).game; continue; }
    const r = playNight(C, g, opts.rules || DEFAULT_RULES, { ...opts, night: nightFor(C, g) });
    nights.push(r); g = r.game;
    assert.ok(checkSave(g, C).ok);
  }
  return { g, nights };
}

test('the sample module passes the lint', () => {
  assert.deepEqual(lintModule(C), []);
});

test('two nights, a market day between them, then the ending', () => {
  assert.equal(nightsIn(C), 2);
  const { g, nights } = year();
  assert.equal(nights.length, 2);
  assert.equal(g.sundays.length, 1, 'one market day');
  assert.equal(g.board.length, 4, 'the board holds four dishes');
  const [n1, n2] = nights;
  assert.ok(n1.log.scenes.includes('intro') && n1.log.scenes.includes('hedwig-1-order'));
  assert.ok(n1.log.scenes.includes('conv-hedwig-tram'), 'the table talks and is overheard');
  assert.ok(n1.log.scenes.includes('hedwig-buchteln'), 'the closing dish');
  assert.ok(g.joins.includes('misprint'), 'two notes joined into a question');
  assert.ok(n2.log.scenes.includes('hedwig-2-misprint'), 'the question asked on the second Friday');
  assert.deepEqual(g.shelf.map((b) => b.who), ['hedwig'], 'her cup on the shelf after her second beat');
  assert.equal(stageOf(C, g, 'hedwig'), 'stammgast');
  assert.equal(outcomeOf(C, g, 'hedwig'), 'resolved');
  assert.equal(leaseOutcome(C, g), null, 'no lease in this module');
  assert.equal(endingSummary(C, g).arcs[0].outcome, 'resolved');
  for (const r of nights) assert.deepEqual(r.log.actions.filter((a) => !a.endsWith(':ok')), []);
});

test('a player who never listens: the arc drifts', () => {
  const { g } = year({ listen: false, join: false });
  assert.equal(outcomeOf(C, g, 'hedwig'), 'drifted');
  assert.equal(g.shelf.length, 0);
});

test('tables, not a row: seats at one table are neighbours, across tables they are not', () => {
  assert.ok(C.venue.beside(1, 3) && C.venue.beside(4, 6));
  assert.ok(!C.venue.beside(3, 4), 'seat 3 and seat 4 are at different tables');
  assert.deepEqual(C.venue.near[2], [1, 3]);
  const g = newGame(C, 5);
  const N = startNight(C, g, DEFAULT_RULES, nightFor(C, g));
  for (let i = 0; i < 200 && !N.order.length; i++) tick(N, C, 1);
  const h = N.custs[N.order[0]];
  act(N, C, { type: 'greet', id: h.id });
  act(N, C, { type: 'seat', id: h.id, seat: 3 });
  for (let i = 0; i < 200 && N.order.length < 2; i++) tick(N, C, 1);
  const tr = N.custs[N.order[1]];
  act(N, C, { type: 'greet', id: tr.id });
  const hints = Object.fromEntries(seatHints(N, C, tr.id).map((x) => [x.seat, x]));
  assert.ok(hints[1].notes.some((n) => n.kind === 'talk'), 'at her table: a conversation');
  assert.ok(!hints[4].notes.some((n) => n.kind === 'talk'), 'at the other table: none');
});

test('coffee short, normal or long: the option decides the station and the minutes, and she likes it long', () => {
  const g = newGame(C, 5);
  const N = startNight(C, g, DEFAULT_RULES, nightFor(C, g));
  for (let i = 0; i < 200 && !N.order.length; i++) tick(N, C, 1);
  const h = N.custs[N.order[0]];
  act(N, C, { type: 'greet', id: h.id }); act(N, C, { type: 'seat', id: h.id, seat: 3 });
  tick(N, C, 3);
  act(N, C, { type: 'takeOrder', id: h.id });
  act(N, C, { type: 'sceneDone', scene: 'hedwig-1-order', cust: h.id, effects: [{ wants: ['melange'], option: 'lang' }] });
  act(N, C, { type: 'takeOrder', id: h.id });
  assert.equal(act(N, C, { type: 'placeOrder', id: h.id }).ok, true);
  const k = N.tickets[0];
  assert.equal(k.temp, 'lang'); assert.equal(k.station, 'machine'); assert.equal(k.minutes, 3);
  tick(N, C, 3);
  act(N, C, { type: 'serve', id: h.id });
  assert.ok(h.mood >= 2, 'the long Melange she wanted');
  assert.equal(N.game.flags.hedwig_first, 'lang', 'the house remembers how she had it the first time');
  // the water is the cover, and it is free
  assert.equal(C.menu.cover.price, 0);
});

test('the respect rules are checked: drunkenness can never be rewarded, smokers step outside, there is always an alcohol-free drink to offer', async () => {
  const raw = await loadRaw();
  const bad = JSON.parse(JSON.stringify(raw));
  bad.module.respect = { ...bad.module.respect, drunkennessRewarded: true, smokingOutside: false, careDrink: 'achterl' };
  const { makeContent } = await import('../engine/content.js');
  const problems = lintModule(makeContent(bad)).join('\n');
  assert.match(problems, /drunkennessRewarded/);
  assert.match(problems, /smokingOutside/);
  assert.match(problems, /careDrink: must be alcohol-free/);
});

test('every piece of the writing has a key for a host’s own translation system', async () => {
  const raw = await loadRaw();
  const L = langFiles(raw);
  assert.deepEqual(Object.keys(L).sort(), ['en', 'it']);
  assert.equal(L.en['scene.hedwig-1-order.nf-h1o-02'], 'A Melange. Long, please: I read slowly.');
  assert.ok(L.it['person.hedwig.full'] && L.en['note.h_misprint'] && L.en['join.misprint'] && L.en['item.melange.name'] && L.en['beat.hedwig-2.title']);
  assert.equal(Object.keys(L.en).length, Object.keys(L.it).length, 'both languages complete');
});
