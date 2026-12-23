// The story layer on a room another engine runs (hosts/layer.js), and its OpenInn host
// (hosts/openinn/adapter.js): who sits beside whom from the seats' anchors, a regular expected for
// their story, a conversation overheard between neighbours, notes and a join, a question asked, a
// gesture served on the house, the night's close, and the whole layer rebuilt from its log.
// The room here is a stand-in for OpenInn: the events, snapshots and seating it would answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from './load.mjs';
import { createStoryLayer, replayStory, visitScenes, kindOf } from '../hosts/layer.js';
import { openinnStories, neighbourPairs, neighbourRule, seatAnchors, calendarFor } from '../hosts/openinn/adapter.js';
import { Runner } from '../engine/story.js';

/** The sample module as a story layer on a room: Hedwig is a kind of guest of her own, a tram
 *  driver is one of the room's "driver" guests. Her first beat is a visit (not a hand-written night). */
async function roomContent() {
  const C = await loadContent();
  C.M.room = { people: { hedwig: 'hedwig' }, walkins: { driver: ['tram'], learner: ['student'] }, week: 1, seasons: { inverno: 'winter' }, cold: ['winter'], arrive: [5, 120] };
  const b1 = C.arcs.hedwig.beats[0];
  delete b1.authored; b1.visit = { greet: 'hedwig-1-door', order: 'hedwig-1-order', shime: 'hedwig-buchteln' };
  C.beats.set(b1.id, { ...b1, who: 'hedwig' });
  // the first night's conversation, heard on any night here
  C.nights = [];
  C.ambient.push({ id: 'conv-hedwig-tram', owner: 'hedwig' });
  return C;
}

/** Plays a scene to its end, taking the first choice each time: its notes and effects. */
function play(C, id) {
  const r = new Runner(C.scenes.get(id), { flags: {}, notes: [], joins: [], used: [], heard: [] });
  for (;;) { const s = r.next(); if (s.kind === 'end') break; if (s.kind === 'choice') r.choose(s.options[0]); }
  return { scene: id, notes: r.notes, effects: r.effects };
}

const look = {
  'seats-stool': '-0.22:-0.34:0:0.36 0.22:-0.34:0:0.36',
  'seats-table': '-0.2:-0.38:0:0.24 0.2:-0.38:0:0.24 -0.2:0.38:180:0.24 0.2:0.38:180:0.24',
  'story-neighbours': 'within:0.6 same:table',
};

test('neighbours: stools in a row beside the next, everyone at one table', () => {
  const units = [{ x: 2, y: 1, z: 0, unit: 'stool', rot: 0 }, { x: 3, y: 1, z: 0, unit: 'stool', rot: 0 }, { x: 5, y: 3, z: 0, unit: 'table', rot: 0 }];
  const seating = [
    { guest: 1, unit: 'stool', x: 2, y: 1, z: 0, slot: 0 }, { guest: 2, unit: 'stool', x: 2, y: 1, z: 0, slot: 1 },
    { guest: 3, unit: 'stool', x: 3, y: 1, z: 0, slot: 0 }, { guest: 4, unit: 'stool', x: 3, y: 1, z: 0, slot: 1 },
    { guest: 5, unit: 'table', x: 5, y: 3, z: 0, slot: 0 }, { guest: 6, unit: 'table', x: 5, y: 3, z: 0, slot: 3 },
  ];
  const rule = neighbourRule(look);
  assert.deepEqual(rule, { within: 0.6, same: ['table'] });
  assert.equal(seatAnchors(look).stool.length, 2);
  // 1-2 share a cell, 2-3 are the stools either side of the cells' edge, 3-4 share a cell; 1-3 and 2-4 are a stool apart
  assert.deepEqual(neighbourPairs(seating, units, look, rule), [[1, 2], [2, 3], [3, 4], [5, 6]]);
  // the same counter turned half round: the row is still a row
  const turned = units.map((u) => ({ ...u, rot: 2 }));
  assert.deepEqual(neighbourPairs(seating, turned, look, rule), [[1, 2], [1, 4], [3, 4], [5, 6]]);
  assert.deepEqual(calendarFor({ M: { room: { week: 7 } }, calendar: { days: ['wed', 'thu', 'fri', 'sat', 'sun', 'mon', 'tue'] } }, 9), { n: 9, week: 2, day: 'thu', nightOfWeek: 2 });
});

test('a night on a room: expected, overheard, a story, a note, a close; the log rebuilds it', async () => {
  const C = await roomContent();
  assert.equal(kindOf(C, 'tram'), 'driver');
  assert.deepEqual(visitScenes(C, C.beats.get('hedwig-1')), ['hedwig-1-door', 'hedwig-1-order', 'hedwig-buchteln']);
  const H = openinnStories(C, { seed: 'snow-1', look });
  const day = { phase: 'day', phase_tick: 0, units: [], shop: { season: 'inverno' } };
  const nightView = (t) => ({ phase: 'night', phase_tick: t, units: [{ x: 2, y: 1, z: 0, unit: 'stool', rot: 0 }], shop: { season: 'inverno' } });
  // the doors open: Hedwig's story is ready, so she is expected
  const cmds = H.observe([{ type: 'phase', phase: 'night', day: 1 }], nightView(0), []);
  assert.equal(cmds.length, 1);
  assert.equal(cmds[0].do, 'expect');
  assert.equal(cmds[0].guest, 'hedwig');
  assert.ok(cmds[0].at >= 5 && cmds[0].at <= 120);
  assert.equal(H.layer.N.cold, true);
  // she comes (as expected), a driver comes; they sit side by side at the counter
  H.observe([{ type: 'arrive', guest: 4, kind: 'hedwig', expected: true }, { type: 'arrive', guest: 5, kind: 'driver' }], nightView(14), []);
  assert.equal(H.layer.whoIs(4), 'hedwig');
  assert.equal(H.layer.whoIs(5), 'tram', 'the driver tonight is the one with a conversation for Hedwig');
  assert.equal(H.layer.stories().length, 1, 'Hedwig brought her story');
  const seats = [{ guest: 4, kind: 'hedwig', unit: 'stool', x: 2, y: 1, z: 0, slot: 0 }, { guest: 5, kind: 'driver', unit: 'stool', x: 2, y: 1, z: 0, slot: 1 }];
  H.observe([], nightView(15), seats);
  assert.equal(H.layer.overheard().length, 0, 'not at once');
  assert.ok(H.layer.wake() <= 15 + C.M.timing.overheardAfter);
  H.observe([], nightView(15 + C.M.timing.overheardAfter), seats);
  const [o] = H.layer.overheard();
  assert.equal(o.conv, 'conv-hedwig-tram');
  assert.deepEqual([o.a, o.b], [5, 4], 'in the order the scene names them');
  assert.equal(H.layer.hint().key, 'listen');
  // listening costs attention; the scene's notes go into the notebook
  const before = H.layer.attention();
  const r = H.act({ type: 'listen', conv: o.conv });
  assert.equal(r.ok, true);
  assert.equal(H.layer.attention(), before - 1);
  H.act({ type: 'sceneDone', ...play(C, r.scene) });
  assert.ok(H.layer.game.notes.includes('t_misprint'));
  // the visit's story: the scenes of her visit, then her beat counts
  const s = H.layer.stories()[0];
  const opened = H.act({ type: 'open', story: s.id });
  assert.deepEqual(opened.scenes, ['hedwig-1-door', 'hedwig-1-order', 'hedwig-buchteln']);
  for (const id of opened.scenes) H.act({ type: 'sceneDone', guest: 4, ...play(C, id) });
  assert.equal(H.layer.game.beats['hedwig-1'], 1);
  assert.equal(H.layer.stories().length, 0);
  assert.ok(H.layer.game.notes.includes('h_misprint'));
  // the notes join: a question for her (asked another night: its beat's week has not come)
  assert.deepEqual(H.layer.joinable().map((j) => j.id), ['misprint']);
  assert.equal(H.act({ type: 'join', join: 'misprint' }).ok, true);
  // she leaves; the doors close
  H.observe([{ type: 'leave', guest: 4 }, { type: 'leave', guest: 5 }, { type: 'phase', phase: 'day', day: 2 }], day, []);
  assert.equal(H.layer.N, null);
  assert.deepEqual(H.layer.last.present, ['hedwig']);
  assert.equal(H.layer.game.regulars.hedwig.visits, 1);
  assert.deepEqual(H.layer.last.heard, ['conv-hedwig-tram']);
  // the log alone rebuilds the layer (as a save would carry it)
  const again = replayStory(C, JSON.parse(JSON.stringify(H.layer.log)));
  assert.equal(JSON.stringify(again.game), JSON.stringify(H.layer.game));
  // a host made from the log goes on from there
  const H2 = openinnStories(C, { log: JSON.parse(JSON.stringify(H.layer.log)), look });
  assert.equal(JSON.stringify(H2.layer.game), JSON.stringify(H.layer.game));
});

test('a question asked when its beat is due; a gesture is a treat the room serves', async () => {
  const C = await roomContent();
  // a gesture for the test: buchteln for Hedwig, joined from the same notes
  C.joins.push({ id: 'buns', kind: 'gesture', who: 'hedwig', item: 'buchteln', notes: ['h_misprint'], scene: 'hedwig-buchteln' });
  C.M.room.items = { buchteln: 'buns_room' };
  const L = createStoryLayer(C, { seed: 3 });
  L.game.notes.push('h_misprint', 't_misprint');
  L.game.joins.push('misprint');
  L.game.beats['hedwig-1'] = 1;
  L.game.regulars.hedwig.visits = 2;
  const H = openinnStories(C, { log: L.log });
  H.layer = L;
  L.dispatch({ c: 'night', n: 2, week: 2, day: 'fri', season: 'winter' });
  assert.ok(L.N.expect.some((x) => x.who === 'hedwig'), 'her question beat is ready: she is expected');
  L.dispatch({ c: 'step', t: 20, arrive: [{ guest: 9, kind: 'hedwig', expected: true }] });
  assert.equal(L.questions().length, 0, 'not before she sits');
  L.dispatch({ c: 'step', t: 21, seat: [{ guest: 9, unit: 'stool', x: 2, y: 1, z: 0, slot: 0 }] });
  assert.deepEqual(L.questions().map((q) => q.join), ['misprint']);
  const q = H.act({ type: 'ask', join: 'misprint' });
  assert.equal(q.scene, 'hedwig-2-misprint');
  H.act({ type: 'sceneDone', guest: 9, ...play(C, q.scene) });
  assert.equal(L.game.beats['hedwig-2'], 2);
  // the gesture
  assert.equal(H.act({ type: 'join', join: 'buns' }).ok, true);
  const g = H.act({ type: 'gesture', join: 'buns' });
  assert.deepEqual(g.openinn, [{ do: 'treat', guest: 9, service: 'buns_room' }]);
  assert.equal(L.gestures().length, 0, 'once asked for, not again');
  L.feed.length = 0;
  L.dispatch({ c: 'step', t: 40, served: [{ guest: 9, item: 'buns_room', free: true }] });
  assert.ok(L.feed.some((e) => e.type === 'scene' && e.scene === 'hedwig-buchteln' && e.gesture === 'buns'));
  assert.ok(L.game.used.includes('buns'));
  const ledger = L.dispatch({ c: 'close', t: 180, shelf: false });
  assert.deepEqual(ledger.beats, ['hedwig-2']);
});

test('with every rule off the layer asks for nothing and hears nothing', async () => {
  const C = await roomContent();
  const H = openinnStories(C, { seed: 1, look, rules: { expect: false, overheard: false, visits: false } });
  const v = (t) => ({ phase: 'night', phase_tick: t, units: [], shop: {} });
  assert.deepEqual(H.observe([{ type: 'phase', phase: 'night', day: 1 }], v(0), []), []);
  H.observe([{ type: 'arrive', guest: 1, kind: 'hedwig' }, { type: 'arrive', guest: 2, kind: 'driver' }], v(10), [
    { guest: 1, unit: 'stool', x: 2, y: 1, z: 0, slot: 0 }, { guest: 2, unit: 'stool', x: 2, y: 1, z: 0, slot: 1 }]);
  H.observe([], v(60), [{ guest: 1, unit: 'stool', x: 2, y: 1, z: 0, slot: 0 }, { guest: 2, unit: 'stool', x: 2, y: 1, z: 0, slot: 1 }]);
  assert.equal(H.layer.overheard().length, 0);
  assert.equal(H.layer.stories().length, 0);
  assert.equal(H.layer.wake(), Infinity);
});
