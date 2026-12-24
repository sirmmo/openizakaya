#!/usr/bin/env node
// The GM runner at a terminal: a game master runs a tavern evening by typing commands.
//   node hosts/gm/cli.mjs [module dir] --party "Ada,Ben,Cai" [--seed wendle-1] [--lang it] [--system srd-5.2.1]
//                         [--load save.json] [--script commands.txt]
// Type "help" for the commands. A line starting with { is sent as a JSON command as it is.
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadTavernDir } from './node.js';
import { createTavern, replayTavern } from './runner.js';
import { resultText, roomText, overhearText, notebookText, billText, suggestionText, gmText } from './text.js';

const HELP = `Commands (pc: a character's id; who: a person's id; seat: a number or an area id):
  open [n]                      open the next evening (or evening n)
  seat <pc> <seat|area|->       a character sits (- stands)      move <who> <seat|area>   the GM moves someone
  advance [next|end|<minutes>]  time passes                      leave <who>              someone leaves
  overhear <pc>                 what that character can hear now
  listen <pc> <conv>            that character listens (spends attention)
  join <pc> <join>              puts two notes together          tell <pc> <to> <note>    one tells another
  ask <pc> <join>               asks the question a join gives
  story <story> [pc,pc]         plays a waiting story (to these characters)
  choose <n|option id>          picks an option in the open scene
  serve <pc> <item> [option] [to=<who>] [free]   an order         bill <pc>  settle <pc>
  decide <hook> <taken|refused|later> [note…]    records a GM decision
  room · gm · next · notebook <pc> · summary · save <file> · load <file> · close · quit`;

const args = process.argv.slice(2);
const opt = (k, d = null) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const here = dirname(fileURLToPath(import.meta.url));
const dir = args[0] && !args[0].startsWith('--') ? args[0] : join(here, '../../modules/milestone');
const { content, gm } = await loadTavernDir(dir);
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'pc';
const party = (opt('party', 'Ada,Ben') || '').split(',').map((s) => s.trim()).filter(Boolean).map((name) => ({ id: slug(name), name }));
let T = opt('load') ? replayTavern(content, gm, JSON.parse(readFileSync(opt('load'), 'utf8')))
  : createTavern(content, gm, { seed: opt('seed', 'tavern-1'), party, lang: opt('lang') || undefined, system: opt('system') });

const seatArg = (x) => (x === '-' || x === undefined ? { seat: null } : /^\d+$/.test(x) ? { seat: Number(x) } : { area: x });
function run(line) {
  const w = line.trim().split(/\s+/);
  const [c, a, b, ...rest] = w;
  const D = (cmd) => resultText(T, T.dispatch(cmd));
  switch (c) {
    case '': return '';
    case 'help': return HELP;
    case 'open': return D({ c: 'open', ...(a ? { evening: Number(a) } : {}) });
    case 'seat': return D({ c: 'seat', pc: a, ...seatArg(b) });
    case 'move': return D({ c: 'move', who: a, ...seatArg(b) });
    case 'advance': return D(a === 'end' ? { c: 'advance', to: 'end' } : /^\d+$/.test(a || '') ? { c: 'advance', minutes: Number(a) } : { c: 'advance', to: 'next' });
    case 'leave': return D({ c: 'leave', who: a });
    case 'overhear': return overhearText(T, a);
    case 'listen': return D({ c: 'listen', pc: a, conv: b });
    case 'join': return D({ c: 'join', pc: a, join: b });
    case 'tell': return D({ c: 'tell', pc: a, to: b, note: rest[0] });
    case 'ask': return D({ c: 'ask', pc: a, join: b });
    case 'story': return D({ c: 'story', story: a, ...(b ? { with: b.split(',') } : {}) });
    case 'choose': return D({ c: 'choose', option: /^\d+$/.test(a) ? Number(a) : a });
    case 'serve': {
      const extra = [b, ...rest];
      const cmd = { c: 'serve', pc: a, item: extra[0] };
      for (const x of extra.slice(1)) { if (x === 'free') cmd.free = true; else if (x.startsWith('to=')) cmd.to = x.slice(3); else cmd.option = x; }
      return D(cmd);
    }
    case 'bill': return billText(T, a);
    case 'settle': return D({ c: 'settle', pc: a });
    case 'decide': return D({ c: 'decide', hook: a, choice: b, ...(rest.length ? { note: rest.join(' ') } : {}) });
    case 'close': return D({ c: 'close' });
    case 'room': return roomText(T);
    case 'gm': return gmText(T);
    case 'next': return suggestionText(T.nextBeat());
    case 'notebook': return notebookText(T, a);
    case 'summary': return JSON.stringify(T.summary(), null, 1);
    case 'save': writeFileSync(a, JSON.stringify(T.save(), null, 1)); return `Saved ${T.log.commands.length} commands to ${a}.`;
    case 'load': T = replayTavern(content, gm, JSON.parse(readFileSync(a, 'utf8'))); return `Loaded ${T.log.commands.length} commands.`;
    default:
      if (line.trim().startsWith('{')) return D(JSON.parse(line));
      return `Unknown command ${c}. Type help.`;
  }
}
const safe = (line) => { try { return run(line); } catch (e) { return `Error: ${e.message}`; } };

if (opt('script')) {
  for (const line of readFileSync(opt('script'), 'utf8').split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    console.log(`> ${line}\n${safe(line)}\n`);
  }
} else {
  console.log(`${content.M.title.en} — the GM runner. Party: ${T.party.map((p) => `${p.name} (${p.id})`).join(', ')}. Type help.`);
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: 'gm> ' });
  rl.prompt();
  rl.on('line', (line) => { if (line.trim() === 'quit') { rl.close(); return; } console.log(safe(line)); rl.prompt(); });
}
