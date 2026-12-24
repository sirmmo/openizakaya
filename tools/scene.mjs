#!/usr/bin/env node
// Export to Foundry: a module's venue as an ofm-scene/1 file or share code, for ofm-map-canvas
// (Foundry VTT: Create Scene → From a game) or the scene generator (POST /scene/openizakaya).
//   node tools/scene.mjs modules/milestone [--lang it] [--code] [--out file.json]
import { writeFileSync } from 'node:fs';
import { loadTavernDir } from '../hosts/gm/node.js';
import { venueScene } from '../hosts/gm/scene.js';
import { sceneCode, sceneFile, sceneFileName, sceneSummary } from '../hosts/gm/ofm-scene.js';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const dir = args.find((a) => !a.startsWith('--') && a !== opt('--lang') && a !== opt('--out')) || 'modules/milestone';
const { content, gm, plan } = await loadTavernDir(dir);
const desc = venueScene({ content, gm, plan, lang: opt('--lang') });
if (!desc) { console.error(`${dir} has no venue plan (data/scene.json)`); process.exit(1); }
if (args.includes('--code')) { console.log(await sceneCode(desc)); process.exit(0); }
const out = opt('--out') || sceneFileName(desc);
writeFileSync(out, sceneFile(desc));
console.error(`${out}: ${JSON.stringify(sceneSummary(desc))}, ${desc.spots.length} seats`);
