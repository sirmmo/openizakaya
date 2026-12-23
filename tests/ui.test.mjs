// The web host's words: every interface key the host code uses is in the engine's lang/ui.json (or is
// one a module must give: its days, stages, topics, tags, weather, seasons, stalls, verdicts, choices),
// and the sample module adds only what is its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, defaultUi, loadRaw } from './load.mjs';

const MODULE_KEYS = /^(day|stage|topic|tag|weather|season|sun\.stall|end\.lease|end\.choice|goal\.n|next\.n)\./;

test('every interface key the host uses has default words in both languages', () => {
  const ui = defaultUi();
  const code = readdirSync(join(ROOT, 'web')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(ROOT, 'web', f), 'utf8')).join('\n')
    + readFileSync(join(ROOT, 'engine/rules.js'), 'utf8');
  const keys = new Set([...code.matchAll(/\bt\('([a-zA-Z0-9.]+)'\s*[,)]/g)].map((m) => m[1]));
  for (const m of code.matchAll(/key(?::| =) '(guide\.[a-zA-Z]+)'/g)) keys.add(m[1]);
  for (const m of code.matchAll(/tip\(N, '(\w+)'\)/g)) { keys.add(`tip.${m[1]}.t`); keys.add(`tip.${m[1]}.b`); }
  for (const k of ['question', 'gesture', 'shime']) { keys.add(`tip.${k}.t`); keys.add(`tip.${k}.b`); }
  for (const k of ['scene', 'sheet', 'nightCard', 'tip', 'notebook', 'overlay']) keys.add(`guide.${k}`);
  for (const s of ['door', 'seating', 'settling', 'order', 'waiting', 'eating', 'done', 'bill', 'leaving', 'out']) keys.add(`st.${s}`);
  for (const s of ['week', 'letter', 'board', 'market', 'shop']) { keys.add(`sun.step.${s}`); keys.add(`sun.now.${s}`); }
  for (const k of ['great', 'good', 'mixed', 'poor']) keys.add(`sun.word.${k}`);
  for (const k of ['resolved', 'open', 'drifted']) keys.add(`end.outcome.${k}`);
  for (const k of ['happy', 'content', 'letDown']) keys.add(`feel.${k}`);
  for (const k of ['notASave', 'newer', 'older', 'damaged', 'empty']) keys.add(`sv.err.${k}`);
  for (const k of ['fav', 'draught', 'talk', 'partner']) keys.add(`hint.${k}`);
  for (const k of ['normal', 'relaxed', 'custom']) keys.add(`preset.${k}`);
  for (const k of [0, 1, 2]) keys.add(`sun.amount.${k}`);
  for (const k of keys) {
    if (k.endsWith('.') || MODULE_KEYS.test(k)) continue;
    assert.ok(ui[k], `lang/ui.json has no ${k}`);
    assert.ok(ui[k].en && ui[k].it, `${k}: both languages`);
  }
});

test('placeholders match between the languages', () => {
  const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1].toLowerCase()).sort().join(',');
  for (const [k, v] of Object.entries(defaultUi())) if (k !== '_about') assert.equal(ph(v.en), ph(v.it), k);
});

test('the sample module gives the words that are its own', async () => {
  const raw = await loadRaw();
  for (const d of ['fri']) assert.ok(raw.ui[`day.${d}`]);
  for (const s of raw.module.stages) assert.ok(raw.ui[`stage.${s.id}`], s.id);
  for (const t of raw.cast.topics) assert.ok(raw.ui[`topic.${t}`], t);
  for (const it of raw.menu.items) for (const t of it.tags || []) assert.ok(raw.ui[`tag.${t}`], t);
});
