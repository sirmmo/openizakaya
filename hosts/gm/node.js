// OpenIzakaya GM runner: reading a module and its GM layer from disk (Node), for the CLI, the MCP
// server and the tests. A browser or VTT host reads the same files with its own loader.
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadModule, makeContent } from '../../engine/content.js';

/** { content, gm, dir } for a module folder (its GM layer: module.json files.gm, or data/gm.json). */
export async function loadTavernDir(dir) {
  const root = resolve(dir);
  const read = async (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
  const raw = await loadModule(read);
  const content = makeContent(raw);
  content.ui = raw.ui || {}; // the module's own interface words (the weather's, the days')
  const path = content.M.files.gm || 'data/gm.json';
  const gm = existsSync(join(root, path)) ? await read(path) : {};
  return { content, gm, dir: root };
}
