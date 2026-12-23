// Loads a module folder from disk for the tests, through the engine's own loader.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadModule, makeContent } from '../engine/content.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SAMPLE = join(ROOT, 'modules/nachtfalter');
export const readerOf = (dir) => async (p) => JSON.parse(readFileSync(join(dir, p), 'utf8'));
export async function loadRaw(dir = SAMPLE, hooks = null) { return loadModule(readerOf(dir), hooks); }
export async function loadContent(dir = SAMPLE, hooks = null) { return makeContent(await loadRaw(dir, hooks)); }
export const defaultUi = () => JSON.parse(readFileSync(join(ROOT, 'lang/ui.json'), 'utf8'));
