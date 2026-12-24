// The venue as a Foundry scene (hosts/gm/scene.js, tools/scene.mjs): an ofm-scene/1 description
// of The Crooked Milestone, every seat a named spot inside the room, nothing of the GM layer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTavernDir } from '../hosts/gm/node.js';
import { venueScene } from '../hosts/gm/scene.js';
import { sceneCode, readSceneCode, sceneSummary } from '../hosts/gm/ofm-scene.js';

const { content, gm, plan } = await loadTavernDir(new URL('../modules/milestone', import.meta.url).pathname);
const inside = ([x, y], poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };

test('The Crooked Milestone as an ofm-scene/1 description', async () => {
  const d = venueScene({ content, gm, plan, lang: 'en' });
  assert.equal(d.format, 'ofm-scene/1');
  assert.equal(d.source, 'openizakaya');
  assert.equal(d.title, 'The Crooked Milestone');
  assert.deepEqual(d.size, [18, 12]);
  assert.equal(d.spots.length, content.venue.seats);
  for (const s of d.spots) {
    assert.ok(s.x > 0 && s.y > 0 && s.x < d.size[0] && s.y < d.size[1], `seat ${s.seat} inside the scene`);
    assert.ok(d.floors.some((f) => inside([s.x, s.y], f.poly)), `seat ${s.seat} on a floor`);
    assert.equal(s.area, gm.areas.find((a) => a.seats.includes(s.seat)).id);
    assert.match(s.name, new RegExp(`${s.seat}$`));
  }
  assert.ok(new Set(d.spots.map((s) => `${s.x},${s.y}`)).size === d.spots.length, 'no two seats in one place');
  const sum = sceneSummary(d);
  assert.ok(sum.walls >= 8 && sum.doors === 2 && sum.lights >= 4);
  assert.ok(d.props.some((p) => p.kind === 'hearth') && d.props.some((p) => p.kind === 'table'));
  assert.deepEqual(d.notes.map((n) => n.text).sort(), gm.areas.map((a) => a.name.en).sort());
  // Italian names
  assert.ok(venueScene({ content, gm, plan, lang: 'it' }).notes.some((n) => /panca|tavolo|banco/i.test(n.text)));
  // nothing of the GM layer: only the areas' names (and about) may come from it
  const text = JSON.stringify(d);
  const { looks, areas, coins, ...gmOnly } = gm;
  const secrets = [];
  const walk = (o) => { if (typeof o === 'string') { if (o.length > 24) secrets.push(o); } else if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') Object.values(o).forEach(walk); };
  walk(gmOnly);
  for (const s of secrets) assert.ok(!text.includes(s), s.slice(0, 40));
  // a share code that reads back
  const code = await sceneCode(d);
  assert.match(code, /^ofm1\./);
  assert.deepEqual(await readSceneCode(code), JSON.parse(JSON.stringify(d)));
});

test('a seat without a place in the plan is an error', () => {
  const bad = { ...plan, seats: { ...plan.seats } };
  delete bad.seats['7'];
  assert.throws(() => venueScene({ content, gm, plan: bad }), /seat 7/);
});
