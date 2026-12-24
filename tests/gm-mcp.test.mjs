// The GM runner's MCP server (hosts/gm/mcp/server.mjs) over stdio, driven by the SDK's own client:
// the tools, resources and prompts it lists; a short evening run through tool calls; the three kinds
// of words kept apart in what comes back; a save loaded back. Needs the server's dependencies
// (npm ci --prefix hosts/gm/mcp); without them the test is skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { ROOT } from './load.mjs';

const MCP = join(ROOT, 'hosts/gm/mcp');
const SDK = join(MCP, 'node_modules/@modelcontextprotocol/sdk/dist/esm');
const have = existsSync(join(SDK, 'client/index.js'));

test('the MCP server: tools, resources, prompts, and a short evening through tool calls', { skip: !have && 'npm ci --prefix hosts/gm/mcp first' }, async () => {
  const { Client } = await import(pathToFileURL(join(SDK, 'client/index.js')).href);
  const { StdioClientTransport } = await import(pathToFileURL(join(SDK, 'client/stdio.js')).href);
  const transport = new StdioClientTransport({ command: process.execPath, args: [join(MCP, 'server.mjs')], env: { ...process.env, OPENIZAKAYA_GM_SAVES: mkdtempSync(join(tmpdir(), 'gm-saves-')) }, stderr: 'ignore' });
  const client = new Client({ name: 'gm-test', version: '0.0.1' });
  await client.connect(transport);
  try {
    assert.match(client.getInstructions(), /Never reveal it to the players/);
    const tools = (await client.listTools()).tools.map((t) => t.name);
    for (const name of ['open_tavern', 'seat', 'advance', 'overhear', 'listen', 'ask', 'serve', 'next_beat', 'scene', 'decide', 'notebook', 'bill', 'save', 'load']) assert.ok(tools.includes(name), `tool ${name}`);
    const prompts = (await client.listPrompts()).prompts.map((p) => p.name);
    assert.deepEqual(prompts.sort(), ['narrate_arrival', 'run_next_beat', 'summarise_evening']);
    const call = async (name, args = {}) => { const r = await client.callTool({ name, arguments: args }); assert.ok(!r.isError, `${name}: ${r.content[0].text}`); return r.content.map((c) => c.text).join('\n'); };

    const opened = await call('open_tavern', { party: ['Ada', 'Ben'], seed: 'mcp-1', system: 'srd-5.2.1' });
    assert.match(opened, /Party: Ada = ada, Ben = ben/);
    assert.match(opened, /\[TABLE — the players may hear this\]/);
    assert.match(opened, /\[GM ONLY — never read this out or tell it to the players\]\n {2}Tonight \(GM\):/);
    const resources = (await client.listResources()).resources.map((r) => r.uri);
    assert.ok(resources.includes('tavern://room') && resources.includes('tavern://gm') && resources.includes('tavern://notebook/ada'));
    assert.match(await call('seat', { pc: 'ada', area: 'hearth' }), /Ada sits: the hearth bench \(1\)/);
    await call('seat', { pc: 'ben', area: 'gallery' });
    // the house's own moment, then time passes until someone comes in
    const next = await call('next_beat');
    assert.match(next, /^\[GM ONLY/);
    const intro = await call('scene', { story: '1:intro' });
    assert.match(intro, /Wenna: /);
    let adv = '';
    for (let i = 0; i < 6 && !/In comes/.test(adv); i++) adv = await call('advance', { to: 'next' });
    assert.match(adv, /In comes /);
    // play whatever story is waiting, choosing the first option each time
    const waiting = await call('scene');
    const story = waiting.match(/Stories waiting: (\d+:[a-z]+)/)?.[1];
    assert.ok(story, `a story waits: ${waiting}`);
    let s = await call('scene', { story });
    for (let i = 0; i < 4 && /Waiting for a choice/.test(s); i++) s = await call('scene', { option: 1 });
    assert.match(s, /Beat [a-z]+-1 played/);
    const nb = await call('notebook', { pc: 'ada' });
    assert.match(nb, /^\[FOR ADA ONLY — tell only Ada’s player, privately\]/);
    assert.doesNotMatch(nb, /\b(true|half|false) — /, 'the notebook never carries the truth');
    await call('serve', { pc: 'ben', item: 'mead', option: 'warmed' });
    assert.match(await call('bill', { pc: 'ben' }), /Total: 1 sp/);
    const room = (await client.readResource({ uri: 'tavern://room' })).contents[0].text;
    assert.match(room, /\[Ada\]/);
    const gmv = (await client.readResource({ uri: 'tavern://gm' })).contents[0].text;
    assert.match(gmv, /^\[GM ONLY/); assert.match(gmv, /Undercurrent: /);
    const p = await client.getPrompt({ name: 'run_next_beat' });
    assert.match(p.messages[0].content.text, /next_beat/);
    assert.match(await call('decide', { hook: 'guide', choice: 'later' }), /Recorded: hook guide/);
    // a save, loaded back: the same tavern
    const saved = await call('save', { name: 'test-evening' });
    const loaded = await call('load', { name: 'test-evening' });
    assert.match(loaded, /Loaded: \d+ commands replayed\. Evening 1 is open\./);
    assert.equal(JSON.parse(saved.slice(saved.indexOf('{'))).commands.length, JSON.parse((await call('save')).trim()).commands.length);
    const bad = await client.callTool({ name: 'listen', arguments: { pc: 'ada', conv: 'nothing-like-this' } });
    assert.match(bad.content[0].text, /NOT DONE \(nothingToHear\)/);
  } finally {
    await client.close();
  }
});
