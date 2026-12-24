#!/usr/bin/env node
// The OpenIzakaya GM runner as an MCP server (the official MCP TypeScript SDK). A human game master,
// or an AI narrator helping one, runs a tavern evening through tool calls: open the tavern, seat the
// characters, advance time, listen, ask, serve, play the regulars' stories, record decisions. One
// tavern per server: the table's. Every result is plain text in three parts, TABLE (the players may
// hear it), FOR <NAME> ONLY (one player, privately) and GM ONLY (never to the players).
//
//   node server.mjs                      stdio (an MCP client starts it)
//   node server.mjs --http 8931          Streamable HTTP (with SSE streams) on 127.0.0.1:8931/mcp
//   node server.mjs --tabula             the tavern lives in a Tabula party's log (docs/GM.md)
//
// Environment: OPENIZAKAYA_MODULES (where modules are, default the repository's modules/),
// OPENIZAKAYA_GM_SAVES (where save and load read and write, default ~/.openizakaya-gm/saves).
// With --tabula: OPENIZAKAYA_TABULA_URL (a Lilienstern server), OPENIZAKAYA_TABULA_PARTY (the
// party id), OPENIZAKAYA_TABULA_TOKEN (the master's own bearer token), OPENIZAKAYA_TABULA_KEYS
// (this host's device key file, default ~/.openizakaya-gm/tabula-device.json).
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { loadTavernDir } from '../node.js';
import { createTavern, replayTavern } from '../runner.js';
import { resultText, roomText, overhearText, notebookText, billText, suggestionText, gmText } from '../text.js';
import { TabulaLink } from '../tabula-link.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULES = resolve(process.env.OPENIZAKAYA_MODULES || join(HERE, '../../../modules'));
const SAVES = resolve(process.env.OPENIZAKAYA_GM_SAVES || join(homedir(), '.openizakaya-gm', 'saves'));
const VERSION = '0.1.0';

export const INSTRUCTIONS = `You are helping run a tavern evening at a tabletop role-playing game with the OpenIzakaya GM runner. The tavern is a module (the default, "milestone", is The Crooked Milestone, an inn for any fantasy world). Each player character is a listener with a seat, an attention of their own (how many conversations they can follow tonight) and a private notebook.

How to read results: every result has up to three parts.
- [TABLE …]: anyone at the table may hear it. Narrate it in your own words, briefly.
- [FOR <NAME> ONLY …]: only that character's player. Tell it to that player privately (a whisper, a private message), never to the others. Each player's notebook is private to that player; another character learns a note only in the fiction (the tell tool records it).
- [GM ONLY …]: the truth behind rumours (true, half-true, false), what is coming, secrets, hooks, levers and suggestions. Never reveal it to the players, not even as a hint, a wink or a check result. Use it to decide what to narrate and what to offer.

How to run an evening: open_tavern (with the party) → seat each character where their player wants → advance → when someone talks within earshot, offer it to that player (listen spends their attention) → play the regulars' stories when they suit the table (scene) → let players join notes and ask (join, ask) → serve orders and keep bills (serve, bill) → next_beat whenever unsure what to do next; it keeps every character involved and keeps the table from being flooded. Leave room for the players: after a story moment, let them talk and act before the next.

Ask the human game master before anything that cannot be undone or changes the campaign: choices in scenes that settle a regular's fate, decide (a hook taken or refused), moving the party, closing the evening, loading a save. Rules hints (optional checks for an SRD 5.2.1 table) are suggestions for the GM to call or ignore, never automatic. Drunkenness never earns anything here: no secret, no favour, no bonus.`;

let T = null; // the table's tavern
let opened = null; // { module, dir }
let link = null; // the Tabula party, with --tabula
const TABULA = process.argv.includes('--tabula') ? {
  url: process.env.OPENIZAKAYA_TABULA_URL, party: process.env.OPENIZAKAYA_TABULA_PARTY, token: process.env.OPENIZAKAYA_TABULA_TOKEN,
  keysFile: process.env.OPENIZAKAYA_TABULA_KEYS || join(homedir(), '.openizakaya-gm', 'tabula-device.json'),
} : null;
/** With --tabula: catch up with the party's log before reading the tavern. */
const sync = async () => { if (link && T) await link.refresh(); };

const text = (s) => ({ content: [{ type: 'text', text: s }] });
const err = (s) => ({ content: [{ type: 'text', text: s }], isError: true });
const need = () => (T ? null : err('No tavern is open: call open_tavern first.'));
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'pc';
const party = (list) => list.map((p) => (typeof p === 'string' ? { id: slug(p), name: p } : { id: p.id ? slug(p.id) : slug(p.name), name: p.name || p.id }));
function moduleDir(id) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new Error('module: a folder name under the modules directory, like "milestone"');
  const dir = join(MODULES, id);
  if (!existsSync(join(dir, 'module.json'))) throw new Error(`no module "${id}" in ${MODULES} (there: ${readdirSync(MODULES).join(', ')})`);
  return dir;
}
const saveFile = (name) => { if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) throw new Error('save names: letters, digits, - and _'); mkdirSync(SAVES, { recursive: true }); return join(SAVES, `${name}.json`); };
/** Runs a command; the result as text (and the ids a follow-up call needs). With --tabula the
 *  command goes to the party's log as an order (if the runner takes it), and its words to the
 *  table and to each player's seat, sealed; the GM-only part stays here. */
async function run(cmd) {
  const bad = need(); if (bad) return bad;
  try {
    if (link) {
      const s = await link.run(cmd);
      const out = resultText(T, s.result);
      return text(s.sent ? `${out}\n\n(In the party log: the table's lines to the table, each player's sealed to their seat.)` : `${out}\n\n(Not sent to the party log: the runner refused it.)`);
    }
    const r = T.dispatch(cmd);
    const out = resultText(T, r);
    return r.ok ? text(out) : { content: [{ type: 'text', text: out }], isError: false };
  } catch (e) { return err(`Error: ${e.message}`); }
}
const pcId = z.string().describe('a character’s id, as open_tavern listed it');
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const ACT = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export function makeServer() {
  const server = new McpServer({ name: 'openizakaya-gm', title: 'OpenIzakaya GM runner', version: VERSION }, { instructions: INSTRUCTIONS });

  server.registerTool('open_tavern', {
    title: 'Open the tavern',
    description: 'Starts a tavern for the table: a module, a seed (the same seed and the same calls give the same evening), the party’s characters (each becomes a listener with a private notebook), the language of the text (en or it), and optionally a rules system for check hints ("srd-5.2.1"). Opens the first evening unless evening is 0. Replaces any tavern already open: ask the human GM first if one is.',
    inputSchema: {
      module: z.string().default('milestone').describe('module folder, e.g. "milestone"'),
      party: z.array(z.union([z.string(), z.object({ id: z.string().optional(), name: z.string() })])).min(1).describe('the player characters, by name'),
      seed: z.string().default('tavern-1'),
      lang: z.enum(['en', 'it']).optional(),
      system: z.enum(['none', 'srd-5.2.1']).default('none').describe('optional rules hints for the GM'),
      evening: z.number().int().min(0).default(1).describe('the evening to open (0: none yet)'),
    },
    annotations: ACT,
  }, async (a) => {
    try {
      const dir = moduleDir(a.module);
      const { content, gm } = await loadTavernDir(dir);
      if (TABULA) {
        // The party's tavern: the one in its log (its seed, party and language win), or a new one for its seats.
        if (!TABULA.url || !TABULA.party || !TABULA.token) throw new Error('--tabula needs OPENIZAKAYA_TABULA_URL, OPENIZAKAYA_TABULA_PARTY and OPENIZAKAYA_TABULA_TOKEN');
        link = link || await TabulaLink.connect(TABULA);
        const credits = (() => { try { return readFileSync(join(dir, 'CREDITS.md'), 'utf8').replace(/^#.*$/gm, '').replace(/\s+/g, ' ').trim().slice(0, 4000); } catch { return ''; } })();
        const t = await link.tavern({ content, gm, createTavern, seed: a.seed, lang: a.lang || content.M.languages[0], system: a.system === 'none' ? null : a.system, credits });
        T = t.T;
        opened = { module: a.module, dir };
        const head = `${t.attached ? 'Tavern attached to' : 'Joined the tavern of'} Tabula party ${TABULA.party}: ${content.M.title[T.log.lang] || content.M.title.en}. The party is the table's seats: ${T.party.map((p) => `${p.name} = ${p.id}`).join(', ')}.${t.attached ? '' : ` Its seed and language are the party's (${T.log.lang}).`} Areas: ${T.gm.areas.map((x) => `${x.id} ${x.seats[0]}–${x.seats[x.seats.length - 1]}`).join(', ')}.`;
        if (!a.evening || T.E) return text(`${head}${T.E ? `\nEvening ${T.E.n} is open.` : ''}`);
        return text(`${head}\n\n${(await run({ c: 'open', evening: a.evening })).content[0].text}`);
      }
      T = createTavern(content, gm, { seed: a.seed, party: party(a.party), lang: a.lang, system: a.system === 'none' ? null : a.system });
      opened = { module: a.module, dir };
      const head = `Tavern open: ${content.M.title[T.log.lang] || content.M.title.en} (${content.calendar.nights} evenings). Party: ${T.party.map((p) => `${p.name} = ${p.id}`).join(', ')}. Areas: ${T.gm.areas.map((x) => `${x.id} ${x.seats[0]}–${x.seats[x.seats.length - 1]}`).join(', ')}.`;
      if (!a.evening) return text(head);
      return text(`${head}\n\n${resultText(T, T.dispatch({ c: 'open', evening: a.evening }))}`);
    } catch (e) { return err(`Error: ${e.message}`); }
  });

  server.registerTool('open_evening', { title: 'Open an evening', description: 'Opens the next evening (or the one given) once the last one is closed.', inputSchema: { evening: z.number().int().min(1).optional() }, annotations: ACT },
    async ({ evening }) => run({ c: 'open', ...(evening ? { evening } : {}) }));

  server.registerTool('seat', {
    title: 'Seat a character',
    description: 'A player character sits (or moves): a seat number or an area (hearth, table, counter, nook, snug, gallery, yard in the default module). Where they sit decides whom they can overhear. Omit both to have them stand.',
    inputSchema: { pc: pcId, seat: z.number().int().min(1).optional(), area: z.string().optional() }, annotations: ACT,
  }, async ({ pc, seat, area }) => run({ c: 'seat', pc, ...(area ? { area } : { seat: seat ?? null }) }));

  server.registerTool('move', { title: 'Move someone', description: 'The GM moves someone in the room (a regular or a walk-in) to a seat or an area.', inputSchema: { who: z.string(), seat: z.number().int().min(1).optional(), area: z.string().optional() }, annotations: ACT },
    async ({ who, seat, area }) => run({ c: 'move', who, ...(area ? { area } : { seat: seat ?? null }) }));

  server.registerTool('advance', {
    title: 'Advance time',
    description: 'Time passes in the tavern: to the next moment something happens (to: "next"), by some minutes, or to closing time (to: "end"). People arrive and leave, neighbours start talking. Players whose characters can overhear get a private teaser.',
    inputSchema: { to: z.enum(['next', 'end']).optional(), minutes: z.number().int().min(1).max(330).optional() }, annotations: ACT,
  }, async ({ to, minutes }) => run(minutes ? { c: 'advance', minutes } : { c: 'advance', to: to || 'next' }));

  server.registerTool('overhear', {
    title: 'What a character can overhear',
    description: 'The conversations a character can hear now from their seat, with a teaser of each. Private to that character’s player. Changes nothing.',
    inputSchema: { pc: pcId }, annotations: RO,
  }, async ({ pc }) => need() || (await sync(), null) || text(overhearText(T, pc)));

  server.registerTool('listen', {
    title: 'Listen',
    description: 'That character listens to a conversation they can overhear (spends one of their attention). The conversation is for that player only; its notes go into their notebook.',
    inputSchema: { pc: pcId, conv: z.string().describe('the conversation id, from overhear or advance') }, annotations: ACT,
  }, async ({ pc, conv }) => run({ c: 'listen', pc, conv }));

  server.registerTool('join', { title: 'Join two notes', description: 'That character puts two notes in their notebook together: it becomes a question to ask, or a gesture to make. Tell the player privately.', inputSchema: { pc: pcId, join: z.string() }, annotations: ACT },
    async ({ pc, join }) => run({ c: 'join', pc, join }));

  server.registerTool('tell', { title: 'Tell another character', description: 'In the fiction, one character tells another something they heard: the note goes into the other’s notebook too. Only when the players say their characters share it.', inputSchema: { pc: pcId, to: pcId, note: z.string() }, annotations: ACT },
    async ({ pc, to, note }) => run({ c: 'tell', pc, to, note }));

  server.registerTool('ask', {
    title: 'Ask a question',
    description: 'That character asks a regular the question a join gave them. The character must sit near the regular. The answer is heard by whoever sits within earshot.',
    inputSchema: { pc: pcId, join: z.string() }, annotations: ACT,
  }, async ({ pc, join }) => run({ c: 'ask', pc, join }));

  server.registerTool('serve', {
    title: 'Serve an order',
    description: 'A character orders something from the menu (on their bill, in coins), for themselves or for someone in the room (to). Some drinks come warmed, from the cask or from the cellar (option). Buying someone a drink never loosens a secret; the right thing for the right person sometimes opens a story.',
    inputSchema: { pc: pcId, item: z.string(), option: z.string().optional(), to: z.string().optional().describe('a person in the room, by id'), free: z.boolean().optional() }, annotations: ACT,
  }, async (a) => run({ c: 'serve', ...a }));

  server.registerTool('bill', { title: 'A character’s bill', description: 'What a character owes, in coins. Set settle to true to pay it.', inputSchema: { pc: pcId, settle: z.boolean().default(false) }, annotations: { ...ACT, idempotentHint: true } },
    async ({ pc, settle }) => need() || (settle ? run({ c: 'settle', pc }) : (await sync(), text(billText(T, pc)))));

  server.registerTool('next_beat', {
    title: 'Suggest the next beat',
    description: 'The GM-only suggestion of what to do next, and why: what would be lost if not done soon, the character who has had least tonight, the hooks the party took, and when to let the table breathe instead. Changes nothing.',
    inputSchema: {}, annotations: RO,
  }, async () => need() || (await sync(), null) || text(suggestionText(T.nextBeat())));

  server.registerTool('scene', {
    title: 'Play a story, or choose in it',
    description: 'With story: plays a regular’s waiting story (or the house’s own moment) to the characters within earshot (or to those in with). With option: picks an option in the scene that waits for a choice — ask the human GM first when the choice matters. With neither: what is waiting.',
    inputSchema: { story: z.string().optional(), with: z.array(pcId).optional(), option: z.union([z.string(), z.number().int().min(1)]).optional() }, annotations: ACT,
  }, async (a) => {
    const bad = need(); if (bad) return bad;
    if (a.option !== undefined) return run({ c: 'choose', option: a.option });
    if (a.story) return run({ c: 'story', story: a.story, ...(a.with ? { with: a.with } : {}) });
    await sync();
    const sc = T.scene(), v = T.gmView();
    return text(`[GM ONLY — never read this out or tell it to the players]\n  ${sc ? `Waiting for a choice in ${sc.scene}: ${sc.options.map((o, i) => `${i + 1} ${o.id} “${o.text}” (${o.tag})`).join('; ')}` : 'No scene is waiting for a choice.'}\n  Stories waiting: ${(v.stories || []).map((s) => `${s.story}${s.beat ? ` [${s.beat}]` : ''}`).join('; ') || 'none'}`);
  });

  server.registerTool('decide', {
    title: 'Record a GM decision',
    description: 'Records what the party decided about a hook a regular offered: taken, refused or later (a note optional). Later scenes and suggestions follow it. Confirm with the human GM first.',
    inputSchema: { hook: z.string(), choice: z.enum(['taken', 'refused', 'later']), note: z.string().optional() }, annotations: ACT,
  }, async (a) => run({ c: 'decide', ...a }));

  server.registerTool('notebook', { title: 'A character’s notebook', description: 'The notes a character has, what can be joined, what was joined. Private to that player.', inputSchema: { pc: pcId }, annotations: RO },
    async ({ pc }) => need() || (await sync(), null) || text(notebookText(T, pc)));

  server.registerTool('gm_view', { title: 'The GM view', description: 'GM ONLY: the undercurrent, the arcs and what is ready, the truth of every rumour the party knows, what is coming tonight, hooks, levers, the party’s state, and the suggestion.', inputSchema: {}, annotations: RO },
    async () => need() || (await sync(), null) || text(gmText(T)));

  server.registerTool('room', { title: 'The room', description: 'Who sits where, as the table sees it.', inputSchema: {}, annotations: RO }, async () => need() || (await sync(), null) || text(roomText(T)));

  server.registerTool('close_evening', { title: 'Close the evening', description: 'The evening ends: stories counted, keepsakes left, follow-ups for the next session. Ask the human GM first.', inputSchema: {}, annotations: ACT },
    async () => run({ c: 'close' }));

  server.registerTool('save', {
    title: 'Save the tavern',
    description: 'The tavern as { seed, party, commands }: replayable, byte for byte. With name, also written to the saves folder. Returns the JSON.',
    inputSchema: { name: z.string().optional() }, annotations: { ...ACT, idempotentHint: true },
  }, async ({ name }) => {
    const bad = need(); if (bad) return bad;
    try {
      const log = JSON.stringify(T.save());
      if (name) writeFileSync(saveFile(name), log);
      return text(`${name ? `Saved as ${name} (${T.log.commands.length} commands).\n` : ''}${log}`);
    } catch (e) { return err(`Error: ${e.message}`); }
  });

  server.registerTool('load', {
    title: 'Load a tavern',
    description: 'Rebuilds a tavern from a save: a name in the saves folder, or the JSON a save returned. Replaces the tavern that is open: ask the human GM first.',
    inputSchema: { name: z.string().optional(), log: z.string().optional(), module: z.string().default('milestone') }, annotations: ACT,
  }, async (a) => {
    if (link) return err('At a Tabula table the party log is the save: open_tavern takes the party’s tavern from it.');
    try {
      const log = JSON.parse(a.log || readFileSync(saveFile(a.name || ''), 'utf8'));
      const { content, gm } = await loadTavernDir(moduleDir(a.module));
      T = replayTavern(content, gm, log);
      opened = { module: a.module };
      return text(`Loaded: ${T.log.commands.length} commands replayed. ${T.E ? `Evening ${T.E.n} is open.` : 'No evening open.'}\n\n${roomText(T)}`);
    } catch (e) { return err(`Error: ${e.message}`); }
  });

  // ---- the players' requests, at a Tabula table (--tabula)
  server.registerTool('tabula_proposals', {
    title: 'Players’ requests',
    description: 'At a Tabula table: what the players asked to do from their sheets (listen, ask, join, tell, order, pay, sit), waiting for the GM. Each is for that player’s own character. Changes nothing.',
    inputSchema: {}, annotations: RO,
  }, async () => {
    if (!link || !T) return err('Not at a Tabula table (start the server with --tabula, then open_tavern).');
    const ps = await link.proposals();
    if (!ps.length) return text('[GM ONLY]\n  No requests are waiting.');
    return text(`[GM ONLY — the players' requests; ask the human GM before deciding one that matters]\n${ps.map((p) => `  ${p.id}: ${T.party.find((x) => x.id === p.from.seat)?.name || p.from.seat} wants ${p.body.order.op} ${JSON.stringify(Object.fromEntries(Object.entries(p.body.order).filter(([k]) => k !== 'op')))}`).join('\n')}`);
  });
  server.registerTool('tabula_decide', {
    title: 'Decide a player’s request',
    description: 'At a Tabula table: accept a player’s request (the runner tries it first; one it refuses is refused, with the reason) or refuse it. An accepted request runs as that character’s action: its words reach that player privately and the table as usual.',
    inputSchema: { id: z.string().describe('the request id, from tabula_proposals'), accept: z.boolean(), why: z.string().max(400).optional() }, annotations: ACT,
  }, async ({ id, accept, why }) => {
    if (!link || !T) return err('Not at a Tabula table (start the server with --tabula, then open_tavern).');
    try {
      const r = await link.decide(id, accept, why || '');
      if (!r.sent) return text(`Refused${r.why ? ` (${r.why})` : ''}.`);
      return text(resultText(T, r.result));
    } catch (e) { return err(`Error: ${e.message}`); }
  });

  // ---- resources
  server.registerResource('room', 'tavern://room', { title: 'The room', description: 'Who sits where, as the table sees it (safe for players).', mimeType: 'text/plain' },
    async (uri) => ({ contents: [{ uri: uri.href, text: T ? roomText(T) : 'No tavern is open.' }] }));
  server.registerResource('gm', 'tavern://gm', { title: 'The GM view', description: 'GM ONLY: what is true, what is coming, what is ready.', mimeType: 'text/plain' },
    async (uri) => ({ contents: [{ uri: uri.href, text: T ? gmText(T) : 'No tavern is open.' }] }));
  server.registerResource('notebook', new ResourceTemplate('tavern://notebook/{pc}', {
    list: async () => ({ resources: (T ? T.party : []).map((p) => ({ uri: `tavern://notebook/${p.id}`, name: `${p.name}’s notebook`, mimeType: 'text/plain' })) }),
  }), { title: 'A character’s notebook', description: 'Private to that character’s player.', mimeType: 'text/plain' },
  async (uri, { pc }) => ({ contents: [{ uri: uri.href, text: T ? notebookText(T, String(pc)) : 'No tavern is open.' }] }));
  server.registerResource('log', 'tavern://log', { title: 'The command log', description: 'The tavern as { seed, party, commands } (for a party log; GM side).', mimeType: 'application/json' },
    async (uri) => ({ contents: [{ uri: uri.href, text: T ? JSON.stringify(T.save()) : '{}' }] }));

  // ---- prompts
  const now = () => (T ? `${roomText(T)}\n\n${gmText(T)}` : 'No tavern is open yet: call open_tavern first.');
  server.registerPrompt('narrate_arrival', {
    title: 'Narrate the room as the party walks in',
    description: 'A short opening narration of the tavern for the players, from what they can see.',
  }, async () => ({ messages: [{ role: 'user', content: { type: 'text', text: `The party walks into the tavern. Narrate the room for the players in a few vivid sentences: the light, the warmth, the people they can see, where there are free seats. Use only the TABLE parts; the GM-only parts are for your judgement, never to be said. Then ask each player where their character sits, and call seat for each.\n\n${now()}` } }] }));
  server.registerPrompt('run_next_beat', {
    title: 'Run the next beat',
    description: 'Ask the runner what comes next, and run it at the table.',
  }, async () => ({ messages: [{ role: 'user', content: { type: 'text', text: `Call next_beat, then do what it suggests if it fits the table: narrate TABLE parts to everyone, give FOR <NAME> ONLY parts to that player privately, and keep GM ONLY parts to yourself. If it suggests a choice or a decision that matters, ask the human GM first. If it says to let the table breathe, hand the spotlight to the players and wait.\n\n${now()}` } }] }));
  server.registerPrompt('summarise_evening', {
    title: 'Summarise the evening',
    description: 'Two summaries of the evening: one for the players, one for the GM.',
  }, async () => ({ messages: [{ role: 'user', content: { type: 'text', text: `Write two short summaries of the evening. First, for the players: what happened at the table, whom they met, what was offered (no secrets, no truth tags, nothing a character didn’t learn; each player’s private notes stay private unless their character told the others). Second, for the GM only: the hooks taken or left, the rumours they believe and whether they are true, what to prepare for next session.\n\nSummary data (GM side): ${T ? JSON.stringify(T.summary()) : '{}'}\n\n${now()}` } }] }));

  return server;
}

async function main() {
  const i = process.argv.indexOf('--http');
  if (i < 0) { await makeServer().connect(new StdioServerTransport()); return; }
  const port = Number(process.argv[i + 1]) || 8931;
  const host = process.env.OPENIZAKAYA_GM_HOST || '127.0.0.1';
  const sessions = new Map();
  createServer(async (req, res) => {
    if (!req.url.startsWith('/mcp')) { res.writeHead(404).end(); return; }
    const sid = req.headers['mcp-session-id'];
    let body;
    if (req.method === 'POST') { const chunks = []; for await (const c of req) chunks.push(c); body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined; }
    let tr = sid && sessions.get(sid);
    if (!tr) {
      if (req.method !== 'POST' || sid) { res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'No such session' }, id: null })); return; }
      tr = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID(), onsessioninitialized: (id) => sessions.set(id, tr) });
      tr.onclose = () => { if (tr.sessionId) sessions.delete(tr.sessionId); };
      await makeServer().connect(tr);
    }
    await tr.handleRequest(req, res, body);
  }).listen(port, host, () => console.error(`openizakaya-gm MCP on http://${host}:${port}/mcp (no authentication: keep it on localhost or behind a proxy that has some)`));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
