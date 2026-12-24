#!/usr/bin/env node
// Checks a module folder: node tools/lint.mjs <module dir> [hooks.js]. Prints what is wrong; exits 1 if anything is.
// A module with a GM layer (data/gm.json, for hosts/gm/) has it checked too.
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadModule, makeContent } from '../engine/content.js';
import { lintModule } from '../engine/lint.js';
import { lintGm } from '../hosts/gm/runner.js';

const dir = resolve(process.argv[2] || 'modules/nachtfalter');
const hooks = process.argv[3] ? await import(pathToFileURL(resolve(process.argv[3])).href) : null;
const C = makeContent(await loadModule(async (p) => JSON.parse(readFileSync(join(dir, p), 'utf8')), hooks));
const problems = lintModule(C);
const gmPath = join(dir, C.M.files.gm || 'data/gm.json');
const gm = existsSync(gmPath) ? JSON.parse(readFileSync(gmPath, 'utf8')) : null;
if (gm) problems.push(...lintGm(C, gm).map((p) => `gm: ${p}`));
for (const p of problems) console.log(`${C.M.id}: ${p}`);
console.log(problems.length ? `${problems.length} problem(s)` : `${C.M.id}: no problems (${C.venue.seats} seats, ${C.calendar.nights} nights, ${Object.keys(C.arcs).length} regulars${gm ? ', a GM layer' : ''})`);
process.exit(problems.length ? 1 : 0);
