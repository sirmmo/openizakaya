// The GM runner at a Tabula table (hosts/gm/tabula-link.js, the MCP host's --tabula): against a
// real lilienstern-server, started and stopped by its PID. Runs when LIL_BIN names a built
// lilienstern-server (with Tabula):
//   LIL_BIN=/lil/lilienstern-server node --test tests/gm-tabula.test.mjs
// The AI's host attaches The Crooked Milestone for the party's two seats and runs the start of an
// evening; a player's sealed note opens only on their device; a second master device (AOTM's
// panel, here a second link) folds the same tavern; a player's request is decided over the
// host's tools; the GM layer is nowhere in the log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { loadTavernDir } from '../hosts/gm/node.js';
import { createTavern } from '../hosts/gm/runner.js';
import { TabulaLink } from '../hosts/gm/tabula-link.js';
import { LiliensternTable, createParty, invite, takeSeat } from '../hosts/gm/tabula/lilienstern.js';
import { makeDeviceKeys } from '../hosts/gm/tabula/seal.js';
import { notebookFrom, proposalBody, tavernTable } from '../hosts/gm/tabula/tavern.js';

const BIN = process.env.LIL_BIN;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const devToken = (user) => `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub: `dev:${user}`, preferred_username: user, exp: Math.floor(Date.now() / 1000) + 3600 })}.`;

test('the GM runner at a Tabula table (a real lilienstern-server)', { skip: !BIN && 'set LIL_BIN (a built lilienstern-server)' }, async () => {
  const port = await freePort();
  const data = mkdtempSync(join(tmpdir(), 'oiz-tabula-'));
  const child = spawn(BIN, [], { env: { ...process.env, LIL_ADDR: `127.0.0.1:${port}`, LIL_DATA: data, LIL_ORIGINS: 'http://127.0.0.1', LIL_TABULA: 'on', LIL_TABULA_DEV_UNSIGNED: '1', LIL_TABULA_ANY_ORIGIN: 'on' }, stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise((r) => child.on('exit', r));
  const url = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(`${url}/health`)).ok) break; } catch { /* not yet */ } await sleep(100); }
    const party = (await createParty({ url, token: devToken('mira'), name: 'Wendle Cross', model: 'dnd-5.2', ruleset: 'dnd5e' })).id;
    for (const [user, name, cid] of [['ana', 'Isra', 'c-isra'], ['bo', 'Pell', 'c-pell']]) {
      const inv = await invite({ url, token: devToken('mira'), pid: party });
      await takeSeat({ url, token: devToken(user), invite: inv.invite, character: { id: cid, format: 'foundry:dnd5e', rev: 0, name } });
    }
    // the players' sheets: their device keys
    const players = {};
    for (const u of ['ana', 'bo']) {
      const t = new LiliensternTable({ url, token: () => devToken(u), pid: party, model: null, keys: await makeDeviceKeys(`${u}-k1`, 'phone') });
      const tt = tavernTable(t);
      await t.connect({ room: false });
      await t.client.publishKeys();
      players[u] = { t, tt };
    }
    // a player is not the master
    await assert.rejects(TabulaLink.connect({ url, party, token: devToken('ana'), keys: await makeDeviceKeys('x', 'x') }), /not its master/);

    const { content, gm } = await loadTavernDir(new URL('../modules/milestone', import.meta.url).pathname);
    const ai = await TabulaLink.connect({ url, party, token: devToken('mira'), keys: await makeDeviceKeys('mira-ai', 'MCP') });
    const t = await ai.tavern({ content, gm, createTavern, seed: 'wendle-1', lang: 'en', system: 'srd-5.2.1', credits: 'CC BY 4.0' });
    assert.equal(t.attached, true);
    assert.deepEqual(t.T.party.map((p) => p.id), ['s1', 's2']);
    const open = await ai.run({ c: 'open', evening: 1 });
    assert.ok(open.sent && open.result.gm.length);
    assert.ok((await ai.run({ c: 'seat', pc: 's1', seat: 3 })).sent);
    assert.ok((await ai.run({ c: 'seat', pc: 's2', area: 'gallery' })).sent);
    assert.equal((await ai.run({ c: 'listen', pc: 's1', conv: 'nope' })).sent, false, 'a refused command is not sent');
    let conv = null;
    for (let i = 0; i < 30 && !conv; i++) { await ai.run({ c: 'advance', to: 'next' }); conv = t.T.overhear('s1').find((o) => !o.heard)?.conv; }
    assert.ok(conv);

    // AOTM's panel: another device of the master's, folding the same tavern.
    const panel = await TabulaLink.connect({ url, party, token: devToken('mira'), keys: await makeDeviceKeys('mira-aotm', 'AOTM') });
    const p2 = await panel.tavern({ content, gm, createTavern, seed: 'ignored', lang: 'it' });
    assert.equal(p2.attached, false, 'the party’s tavern, not a new one');
    assert.equal(panel.driver.H.fingerprint(), ai.driver.H.fingerprint());
    assert.equal(p2.T.log.lang, 'en', 'its language is the party’s');

    // ana asks to listen from her sheet; the AI's host decides it.
    const ana = players.ana;
    await ana.t.sync();
    const opened = [];
    for (const e of ana.tt.entries.filter((x) => x.type === 'handout.send' && x.body.sealed)) { const r = await ana.t.open(e).catch(() => null); if (r?.content?.tavern) opened.push({ entry: e, content: r.content }); }
    const nb = notebookFrom(opened);
    assert.ok(nb.you.overhear.some((o) => o.conv === conv), 'her notebook says what she can overhear');
    const prop = await ana.t.propose('holding.order', proposalBody(nb.holding, 'listen', { conv }), { to: ['master', 'seat:s1'] });
    const ps = await ai.proposals();
    assert.deepEqual(ps.map((p) => p.id), [prop.id]);
    const acc = await ai.decide(prop.id, true);
    assert.ok(acc.sent && acc.result.private.s1.length);
    // the panel follows
    await panel.refresh();
    assert.equal(panel.driver.H.fingerprint(), ai.driver.H.fingerprint());
    // bo cannot open ana's lines
    const bo = players.bo;
    await bo.t.sync();
    for (const e of bo.tt.entries.filter((x) => x.type === 'handout.send' && x.body.sealed)) {
      const r = await bo.t.open(e).catch(() => null);
      if (r?.content?.tavern) assert.equal(r.content.tavern.pc, 's2');
    }
    // the GM layer is nowhere in the log
    const all = JSON.stringify(await ai.lt.client.entries());
    const secrets = [];
    const walk = (o) => { if (typeof o === 'string') { if (o.length > 24) secrets.push(o); } else if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') Object.values(o).forEach(walk); };
    const { looks, areas, coins, ...gmOnly } = gm;
    walk(gmOnly);
    for (const s of secrets) assert.ok(!all.includes(s), `GM text in the log: ${s.slice(0, 50)}`);
    assert.ok(!/DC \d+ /.test(all));
  } finally {
    process.kill(child.pid, 'SIGTERM');
    await exited;
    rmSync(data, { recursive: true, force: true });
  }
});
