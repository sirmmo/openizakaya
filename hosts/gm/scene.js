// A tavern module's venue as a Foundry VTT scene description (ofm-scene/1, hosts/gm/ofm-scene.js;
// ofm-map-canvas's docs/ofm-scene.md): the rooms as floors, the walls, doors and windows, the
// hearth, tables, counter and casks as props, light at the fire, the lanterns and the candles,
// the areas' names and seat numbers as notes, and every seat as a named spot (`spots`), which
// the Foundry modules read from the description: a character's token put on a spot is that
// character taking that seat (table-protocol integrations/openizakaya.md, "Foundry").
//
// The venue plan is the module's own (data/scene.json: stand-in geometry, one grid space five
// feet). Only what every player may see goes in: the room, the areas' names and what they are
// about, the seats. Nothing of the GM layer's earshot, regulars or rumours.
//
//   const desc = venueScene({ content, gm, plan, lang: 'en' });   // pure
//   await sceneCode(desc);                                         // "ofm1.…" (ofm-scene.js)
import { SCENE_FORMAT, mergeWalls, r3 } from './ofm-scene.js';

const LIGHT = {
  fire: { bright_m: 4.5, dim_m: 9, color: '#ff8a30' },
  lantern: { bright_m: 4.5, dim_m: 9, color: '#ffd08a' },
  candle: { bright_m: 1.5, dim_m: 3, color: '#ffc870' },
  torch: { bright_m: 6, dim_m: 12, color: '#ff9b40' },
};
const tx = (o, lang, langs) => (o && typeof o === 'object' ? o[lang] || o[langs?.[0]] || o.en || '' : o || '');

/** The venue of a module as an ofm-scene/1 description (null when the module has no plan). */
export function venueScene({ content, gm = {}, plan, lang = null, link = 'https://github.com/sirmmo/openizakaya' }) {
  if (!plan) return null;
  const M = content.M;
  const L = lang || M.languages[0];
  const areas = gm.areas || [];
  const areaOf = (s) => areas.find((a) => a.seats.includes(s)) || null;
  const seats = Object.entries(plan.seats || {}).map(([k, [x, y]]) => ({ seat: Number(k), x, y })).sort((a, b) => a.seat - b.seat);
  const n = content.venue?.seats || seats.length;
  for (let s = 1; s <= n; s++) if (!seats.some((x) => x.seat === s)) throw new Error(`the venue plan has no place for seat ${s}`);
  const spots = seats.map(({ seat, x, y }) => {
    const a = areaOf(seat);
    return { id: `seat-${seat}`, kind: 'seat', seat, area: a?.id || null, name: `${a ? tx(a.name, L, M.languages) : ''}${a ? ', ' : ''}${seat}`, x: r3(x), y: r3(y), r: 0.5 };
  });
  // the areas' names, at the middle of their seats
  const notes = areas.map((a) => {
    const at = seats.filter((s) => a.seats.includes(s.seat));
    if (!at.length) return null;
    const x = at.reduce((v, s) => v + s.x, 0) / at.length, y = Math.min(...at.map((s) => s.y)) - 0.6;
    return { x: r3(x), y: r3(Math.max(0.3, y)), text: tx(a.name, L, M.languages) };
  }).filter(Boolean);
  return {
    format: SCENE_FORMAT,
    source: 'openizakaya',
    title: tx(M.title, L, M.languages),
    ref: `${M.id}@${M.version}`,
    link,
    grid: { type: 'square', distance: plan.grid?.distance ?? 5, units: plan.grid?.units || 'ft' },
    size: plan.size,
    ground: plan.ground || 'cobbles',
    floors: (plan.rooms || []).map((r) => ({ role: r.role || 'wood', poly: r.poly, ...(r.color ? { color: r.color } : {}) })),
    lines: [],
    walls: mergeWalls((plan.walls || []).map(([x1, y1, x2, y2, kind]) => ({ c: [x1, y1, x2, y2], kind: kind || 'wall' }))),
    lights: (plan.lights || []).map((l) => ({ x: l.x, y: l.y, kind: l.kind, ...(LIGHT[l.kind] || LIGHT.lantern) })),
    props: (plan.props || []).map((p) => ({ x: p.x, y: p.y, w: p.w ?? 1, h: p.h ?? 1, rot: p.rot || 0, kind: p.kind })),
    notes,
    spots,
  };
}
