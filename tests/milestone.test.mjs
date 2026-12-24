// The Crooked Milestone's writing (modules/milestone): every text in English and Italian, short
// enough for a dialogue box, with typographic quotes; unique line ids; every scene and note referenced
// exists; every path through every scene plays; keys for a host's translation system; and its four
// evenings play in the web host's engine too (the keeper as the player).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { ROOT, loadRaw, loadContent } from './load.mjs';
import { paths } from '../engine/story.js';
import { langFiles } from '../engine/i18n.js';
import { newGame, DEFAULT_RULES, checkSave } from '../engine/rules.js';
import { nightFor, applyMarketDay, autoMarketDay, outcomeOf } from '../engine/season.js';
import { playNight } from '../engine/autoplay.js';

const DIR = join(ROOT, 'modules/milestone');
const raw = await loadRaw(DIR);
const C = await loadContent(DIR);

test('every text in both languages, short, with typographic quotes', () => {
  const bad = [];
  const walk = (o, path) => {
    if (Array.isArray(o)) { o.forEach((x, i) => walk(x, `${path}[${i}]`)); return; }
    if (!o || typeof o !== 'object') return;
    if (typeof o.en === 'string' || typeof o.it === 'string') {
      if (typeof o.en !== 'string' || typeof o.it !== 'string') bad.push(`${path}: one language only`);
      for (const l of ['en', 'it']) {
        const s = o[l] || '';
        if (/['"]/.test(s)) bad.push(`${path}.${l}: straight quotes`);
        if (s.length > 230) bad.push(`${path}.${l}: ${s.length} characters`);
      }
    }
    for (const [k, v] of Object.entries(o)) if (k !== '_about') walk(v, `${path}.${k}`);
  };
  walk(raw, 'module');
  // the GM layer too (its texts may be longer: a GM reads them, not a dialogue box)
  const before = bad.length;
  walk(JSON.parse(readFileSync(join(DIR, 'data/gm.json'), 'utf8')), 'gm');
  bad.splice(before, bad.length - before, ...bad.slice(before).filter((x) => !/characters$/.test(x)));
  assert.deepEqual(bad, []);
});

test('scene lines are dialogue-box length; ids unique; references resolve; every path plays', () => {
  const ids = new Set(), bad = [];
  for (const s of C.scenes.values()) {
    for (const l of s.lines) {
      for (const x of [l, ...(l.choice || [])]) {
        if (!x.id) continue;
        if (ids.has(x.id)) bad.push(`duplicate id ${x.id}`); ids.add(x.id);
        for (const lang of ['en', 'it']) if (x[lang] && x[lang].length > 170) bad.push(`${x.id}.${lang}: ${x[lang].length} characters`);
      }
      if (l.note && !C.notes.has(l.note)) bad.push(`${s.id}: no note ${l.note}`);
      if (l.who && !C.people[l.who]) bad.push(`${s.id}: no person ${l.who}`);
    }
    const count = s.lines.reduce((n, l) => n + (l.choice ? l.choice.length : l.en ? 1 : 0), 0);
    if (count > s.budget) bad.push(`${s.id}: ${count} lines over its budget ${s.budget}`);
    if (s.pair) for (const p of s.pair) if (!C.people[p]) bad.push(`${s.id}: pair ${p}`);
    const all = paths(s, { flags: {}, notes: [], joins: [], used: [], heard: [] });
    if (!all.length) bad.push(`${s.id}: no path`);
  }
  for (const j of C.joins) for (const n of j.notes) if (!C.notes.has(n)) bad.push(`join ${j.id}: no note ${n}`);
  for (const j of C.joins) if (!C.scenes.has(j.scene)) bad.push(`join ${j.id}: no scene ${j.scene}`);
  for (const ev of Object.values(C.events.events)) if (!C.scenes.has(ev.intro)) bad.push(`event intro ${ev.intro}`);
  assert.deepEqual(bad, []);
  // every note can be heard somewhere
  const noted = new Set([...C.scenes.values()].flatMap((s) => s.lines.map((l) => l.note).filter(Boolean)));
  assert.deepEqual([...C.notes.keys()].filter((id) => !noted.has(id)), []);
});

test('keys for a host’s own translation system, the same in both languages', () => {
  const L = langFiles(raw);
  assert.deepEqual(Object.keys(L).sort(), ['en', 'it']);
  assert.equal(Object.keys(L.en).length, Object.keys(L.it).length);
  assert.ok(L.it['scene.oduya-3-ninth.cm-o3-03'] && L.en['note.k_tally'] && L.en['join.teodor']);
});

test('the four evenings play in the web host’s engine, with the keeper as the player', () => {
  let g = newGame(C, 11);
  const scenes = [];
  while (g.phase !== 'ending') {
    if (g.phase === 'sunday') { g = applyMarketDay(C, g, autoMarketDay(C, g)).game; continue; }
    const r = playNight(C, g, DEFAULT_RULES, { night: nightFor(C, g) });
    scenes.push(...r.log.scenes);
    assert.deepEqual(r.log.actions.filter((a) => !a.endsWith(':ok')), []);
    g = r.game;
    assert.ok(checkSave(g, C).ok);
  }
  for (const id of ['keeper-1', 'keeper-2', 'keeper-3', 'keeper-4', 'oduya-1-served', 'brannoc-4-charter']) assert.ok(scenes.includes(id), id);
  for (const who of Object.keys(C.arcs)) assert.ok(['resolved', 'open', 'drifted'].includes(outcomeOf(C, g, who)));
});
