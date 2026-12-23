// The engine's own pieces: module defaults, venues, the clock, settings, saves, paks, and that the
// core stays headless.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import zlib from 'node:zlib';
import { ROOT, loadContent } from './load.mjs';
import { moduleOf, venueOf, merge, MODULE_DEFAULTS } from '../engine/content.js';
import { clockLabel, checkSave, newGame, stageFor } from '../engine/rules.js';
import { settingsFor } from '../engine/settings.js';
import { savesFor } from '../engine/save.js';
import { packRaw, pakFrom, unpak, isPak } from '../web/pak.js';

const C = await loadContent();
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test('a module overrides the defaults; arrays replace, objects merge', () => {
  const M = moduleOf({ id: 'x', venue: { seats: 4 }, market: { steps: [1, 2, 3] } });
  assert.equal(M.venue.seats, 4);
  assert.equal(M.venue.neighbours, 'row', 'a default kept beside an override');
  assert.deepEqual(M.market.steps, [1, 2, 3]);
  assert.equal(M.storage, 'x');
  assert.deepEqual(merge({ a: { b: 1, c: 2 } }, { a: { c: 3 } }), { a: { b: 1, c: 3 } });
  assert.equal(MODULE_DEFAULTS.respect.drunkennessRewarded, false);
});

test('venues: a row by default, any graph of pairs otherwise', () => {
  const row = venueOf({ seats: 8, neighbours: 'row', quiet: [], draughty: [] });
  assert.deepEqual(row.pairs[0], [1, 2]); assert.equal(row.pairs.length, 7);
  assert.deepEqual(row.near[1], [2]); assert.deepEqual(row.near[5], [4, 6]);
  assert.equal(row.center, 4.5);
  const ring = venueOf({ seats: 4, neighbours: [[1, 2], [2, 3], [3, 4], [4, 1]] });
  assert.deepEqual(ring.near[1], [2, 4]);
  assert.ok(ring.beside(4, 1));
});

test('the clock reads from the module’s opening time; stages from the module', () => {
  assert.equal(clockLabel(0, C), '21:00');
  assert.equal(clockLabel(180, C), '00:00');
  assert.equal(stageFor(0, C), 'stranger');
  assert.equal(stageFor(3, C), 'familiar', 'the keepsake stage is never reached by visits alone');
});

test('settings: the module’s languages; saves: its own storage key and file name', () => {
  const S = settingsFor(C);
  assert.deepEqual(S.SETTINGS.find((s) => s.key === 'lang').choices, ['en', 'it']);
  assert.equal(S.defaults({ lang: 'it-IT' }).lang, 'it');
  assert.equal(S.defaults({ lang: 'de-AT' }).lang, 'it', 'another language: the second');
  assert.equal(S.defaults().lang, 'en');
  const V = savesFor(C), st = mem();
  const g = newGame(C, 3); g.night = 2;
  V.put(st, '1', g);
  assert.equal(V.SAVES_KEY, 'nachtfalter.saves');
  assert.equal(V.load(st, '1').game.night, 2);
  assert.equal(V.importText(V.exportText(g)).ok, true);
  assert.equal(V.importText(JSON.stringify({ game: 'another-game', save: g })).why, 'notASave');
  assert.equal(checkSave({ ...g, night: 4 }, C).why, 'damaged', 'past the last night');
});

test('a pak with the module’s own magic and key', async () => {
  const files = [{ name: 'tile/a', type: 'image/png', bytes: Buffer.from([1, 2, 3, 4]) }];
  const raw = packRaw(files);
  const pak = pakFrom(zlib.deflateSync(raw), raw.length, 'a key', 'TESTPAK1');
  assert.ok(isPak(pak.buffer, 'TESTPAK1'));
  assert.ok(!isPak(pak.buffer));
  const out = await unpak(pak.buffer.slice(0), (b) => zlib.inflateSync(Buffer.from(b)), 'a key', 'TESTPAK1');
  assert.deepEqual([...out.get('tile/a').bytes], [1, 2, 3, 4]);
  await assert.rejects(unpak(pak.buffer.slice(0), (b) => zlib.inflateSync(Buffer.from(b))));
});

test('the core is headless: no DOM, no window, no storage, no fetch in engine/ (nor in the story layer and its OpenInn host)', () => {
  for (const dir of ['engine', 'hosts', 'hosts/openinn']) {
    for (const f of readdirSync(join(ROOT, dir)).filter((x) => x.endsWith('.js'))) {
      const code = readFileSync(join(ROOT, dir, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const word of ['document', 'window', 'localStorage', 'sessionStorage', 'fetch(', 'navigator', 'location', 'Date.now', 'Math.random', 'setTimeout', 'requestAnimationFrame']) {
        assert.ok(!code.includes(word), `${dir}/${f} uses ${word}`);
      }
    }
  }
});
