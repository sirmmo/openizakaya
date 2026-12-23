// The game as { seed, commands }: a year played through a session replays to the same game, byte
// for byte; several listeners each keep their own attention and notebook.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from './load.mjs';
import { createSession, replay } from '../engine/session.js';
import { playNight } from '../engine/autoplay.js';
import { act, tick, attentionOf, book, availableQuestions, listenersOf } from '../engine/rules.js';

const C = await loadContent();

test('a year recorded as commands replays to the same game', () => {
  const S = createSession(C, { seed: 31 });
  while (S.game.phase !== 'ending') {
    if (S.game.phase === 'sunday') { S.dispatch({ c: 'market', now: 2 }); continue; }
    S.dispatch({ c: 'startNight' });
    playNight(C, S.N.game, S.N.rules, { N: S.N, ops: S.ops, keepOpen: true });
    S.dispatch({ c: 'closeNight', now: 1 });
  }
  S.dispatch({ c: 'ending' });
  assert.ok(S.log.commands.length > 50, `${S.log.commands.length} commands`);
  const log = JSON.parse(JSON.stringify(S.log)); // as it would travel over a socket
  const R = replay(C, log);
  assert.equal(JSON.stringify(R.game), JSON.stringify(S.game));
  assert.equal(R.game.outcomes.hedwig, 'resolved');
});

test('a game master can advance an evening nobody plays', () => {
  const S = createSession(C, { seed: 8 });
  const L = S.dispatch({ c: 'autoNight', now: 1 });
  assert.equal(L.quietRun, true);
  assert.equal(S.game.phase, 'sunday');
  S.dispatch({ c: 'market' });
  S.dispatch({ c: 'autoNight' });
  assert.equal(S.game.phase, 'ending');
  assert.equal(JSON.stringify(replay(C, S.log).game), JSON.stringify(S.game));
});

test('several listeners: one attention and one notebook each', () => {
  const S = createSession(C, { seed: 3, listeners: ['ada', 'ben'] });
  assert.deepEqual(S.game.party, ['ada', 'ben']);
  S.dispatch({ c: 'startNight', rules: { patience: false } });
  const N = S.N;
  assert.deepEqual(listenersOf(N), ['ada', 'ben']);
  // play the night until the overheard bubble opens
  const seat = (who, s) => { const c = N.order.map((id) => N.custs[id]).find((x) => x.who === who); S.dispatch({ c: 'act', a: { type: 'greet', id: c.id } }); S.dispatch({ c: 'act', a: { type: 'seat', id: c.id, seat: s } }); return c; };
  while (!N.order.length) S.dispatch({ c: 'tick', dt: 1 });
  for (const e of N.feed.splice(0)) if (e.type === 'scene') S.dispatch({ c: 'act', a: { type: 'sceneDone', scene: e.scene } });
  seat('hedwig', 3);
  while (N.order.length < 2) S.dispatch({ c: 'tick', dt: 1 });
  seat('tram', 2);
  for (let i = 0; i < 20 && !N.overheard.some((o) => o.state === 'open'); i++) S.dispatch({ c: 'tick', dt: 1 });
  const o = N.overheard.find((x) => x.state === 'open');
  assert.ok(o, 'a conversation at the table');
  assert.equal(S.dispatch({ c: 'act', a: { type: 'listen', conv: o.conv, by: 'ben' } }).ok, true);
  assert.equal(attentionOf(N, 'ben'), C.M.attention - 1, 'ben spent one');
  assert.equal(attentionOf(N, 'ada'), C.M.attention, 'ada kept hers');
  S.dispatch({ c: 'act', a: { type: 'sceneDone', scene: o.conv, by: 'ben', notes: ['t_misprint', 'h_misprint'] } });
  assert.deepEqual([...book(N.game, 'ben').notes].sort(), ['h_misprint', 't_misprint'], 'in ben’s notebook');
  assert.deepEqual(book(N.game, 'ada').notes, [], 'not in ada’s');
  assert.equal(S.dispatch({ c: 'act', a: { type: 'join', join: 'misprint', by: 'ada' } }).why, 'missingNotes');
  assert.equal(S.dispatch({ c: 'act', a: { type: 'join', join: 'misprint', by: 'ben' } }).ok, true);
  assert.equal(availableQuestions(N, C, 'ada').length, 0);
  S.dispatch({ c: 'closeNight' });
  const R = replay(C, JSON.parse(JSON.stringify(S.log)));
  assert.equal(JSON.stringify(R.game), JSON.stringify(S.game));
  assert.deepEqual(R.game.notebooks.ben.joins, ['misprint']);
  void act; void tick;
});
