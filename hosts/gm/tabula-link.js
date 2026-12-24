// The GM runner at a Tabula table (table-protocol integrations/openizakaya.md): the MCP host's
// --tabula flag. The host joins the party's log on a Lilienstern server as one of the master's
// devices, with the master's own bearer token and a device key of its own (kept in a file), and
// runs the tavern through Tabula's TavernDriver (hosts/gm/tabula/tavern.js, vendored):
//
//  - the tavern is the party's: attached once (the attach to the master only, a public credits
//    note), the party being the seats;
//  - every command is a holding.order (a trial first: what the runner refuses is not sent);
//  - TABLE lines go to the table as chat, each character's own lines and notebook sealed to their
//    seat; GM-only text never leaves this host (it goes to the AI over MCP, as without --tabula);
//  - before every tool call the host catches up, so orders from AOTM's master panel (the same
//    master, another device) and players' accepted requests are folded in: one tavern, one log.
//
//   const link = await TabulaLink.connect({ url, party, token, keysFile });
//   await link.tavern({ content, gm, createTavern, seed, lang, system });   // attach or take the party's
//   const r = await link.run({ c: 'seat', pc: 's1', area: 'hearth' });      // { sent, result }
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { LiliensternTable } from './tabula/lilienstern.js';
import { makeDeviceKeys, deviceFromJwk } from './tabula/seal.js';
import { TavernDriver, tavernTable, tavernAttaches } from './tabula/tavern.js';

/** This host's device keys (sealing the players' notes), kept in a file (0600). */
export async function deviceKeys(file) {
  if (file && existsSync(file)) return deviceFromJwk(JSON.parse(readFileSync(file, 'utf8')));
  const kid = `oiz-${Math.random().toString(36).slice(2, 12)}`;
  const k = await makeDeviceKeys(kid, 'OpenIzakaya GM (MCP)');
  if (file) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(k.jwk), { mode: 0o600 }); }
  return k;
}

export class TabulaLink {
  constructor(o) { Object.assign(this, o); this.driver = null; }

  /** Joins the party (no realtime room: the host catches up before every call). */
  static async connect({ url, party, token, keysFile = null, keys = null, name = 'OpenIzakaya GM' }) {
    const k = keys || await deviceKeys(keysFile);
    const lt = new LiliensternTable({ url, token: typeof token === 'function' ? token : () => token, pid: party, model: null, keys: k, name });
    const table = tavernTable(lt);
    await lt.connect({ room: false });
    if (lt.role !== 'master') { throw new Error(`this token is ${lt.role || 'nobody'} at party ${party}, not its master`); }
    const mine = lt.st.keys[lt.client.user] || [];
    if (!mine.some((x) => x.kid === k.kid)) await lt.client.publishKeys();
    return new TabulaLink({ lt, table, keys: k, url, party });
  }

  get seats() { return this.lt.st.seats.filter((s) => s.seat && s.character).map((s) => ({ id: s.seat, name: s.character.name || s.seat })); }

  /** Catches up with the log (orders from the master's other devices, players' requests decided). */
  async refresh() { await this.lt.sync(); this.driver?.sync(); }

  /**
   * The party's tavern: the one attached (same module), or a new one for the seats. Returns
   * { T, attached: bool, holding }.
   */
  async tavern({ content, gm, createTavern, seed, lang, system, name, credits }) {
    await this.lt.sync();
    this.driver = new TavernDriver({ table: this.table, createTavern, content, gm });
    this.driver.sync();
    let attached = false;
    if (!this.driver.H) {
      const other = tavernAttaches(this.table.entries)[0];
      if (other) throw new Error(`this party's tavern is ${other.body.holding.init.params.module}, not ${content.M.id}`);
      const party = this.seats;
      if (!party.length) throw new Error('nobody has taken a seat at this table yet');
      const title = content.M.title?.[lang] || content.M.title?.en || content.M.id;
      await this.driver.attach({ name: name || title, module: { id: content.M.id, version: content.M.version, title }, seed, party, lang, system, credits });
      attached = true;
    }
    this.driver.findMissing();
    return { T: this.driver.T, attached, holding: this.driver.holding };
  }

  /** Runs a runner command at the table: { sent, result } (result: the runner's, GM lines and all). */
  async run(cmd) {
    await this.refresh();
    const r = await this.driver.run(cmd);
    if (this.driver.waiting.length) await this.driver.flush().catch(() => {});
    return r;
  }

  /** The players' requests waiting for the master. */
  async proposals() { await this.refresh(); return this.driver.pending; }

  /** Accepts (after a trial) or refuses a player's request. */
  async decide(id, ok, why = '') {
    await this.refresh();
    const p = this.driver.pending.find((x) => x.id === id);
    if (!p) throw new Error(`no request ${id} is waiting`);
    return this.driver.decide(p, ok, why);
  }
}
