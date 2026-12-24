// OpenIzakaya: the GM runner, for a tavern evening at a tabletop. A game master (or an AI through
// the MCP server in mcp/) runs the room; each player character is a listener with a seat, an
// attention of their own and a notebook of their own. The runner is the room another engine runs
// (hosts/layer.js): it brings people in, seats them, knows who sits beside whom and who can overhear
// whom from where, keeps the bills, and the story layer underneath keeps the regulars' arcs, the
// overheard talk, the notes and joins. The module's GM layer (data/gm.json: what is true behind
// every rumour, the hooks, the levers, optional rules hints) is read here and never handed to the
// players: every result keeps the table's words, each player's own and the GM's apart.
//
//   const T = createTavern(content, gm, { seed: 'wendle-1', party: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] });
//   T.dispatch({ c: 'open', evening: 1 });                       // → { ok, table, private, gm, data }
//   T.dispatch({ c: 'seat', pc: 'ada', area: 'hearth' });
//   T.dispatch({ c: 'advance', to: 'next' });                    // or { minutes: 15 } or { to: 'end' }
//   T.overhear('ada');  T.dispatch({ c: 'listen', pc: 'ada', conv: 'conv-oduya-pell' });
//   T.nextBeat();  T.gmView();  T.notebook('ada');  T.bill('ada');
//   const again = replayTavern(content, gm, T.save());          // the same tavern, byte for byte
//   T.board();  T.asks('ada');                                   // what a player's own screen may show
//
// Commands (plain JSON, all in T.log; the state is rebuilt from { seed, party, commands } alone):
//   open {evening?}                  an evening opens (the next one by default)
//   seat {pc, seat? | area?}         a player character sits (or moves); seat null: stands
//   move {who, seat? | area?}        the GM moves someone in the room (a regular or a walk-in)
//   advance {to: 'next'|'end'} | {minutes}   time passes
//   listen {pc, conv}                that character listens (spends their attention)
//   join {pc, join}                  that character puts two notes together
//   tell {pc, to, note}              one character tells another what they heard (a note into their notebook)
//   ask {pc, join}                   that character asks the question a join gives
//   story {story, with?}             a regular's waiting story is played (with: who hears it)
//   choose {option}                  the GM picks an option in the scene that is open
//   serve {pc, item, option?, to?, free?}   an order (to: a person in the room the character treats)
//   settle {pc}                      that character pays their bill
//   decide {hook, choice, note?}     the GM records a decision: a hook taken, refused or left for later
//   leave {who}                      someone leaves
//   close {}                         the evening ends: the night's story ledger
import { createStoryLayer, roomOf } from '../layer.js';
import { rng, nightInfo, drifted, nextBeat as beatNext, outcomeOf } from '../../engine/season.js';
import { Runner, cond } from '../../engine/story.js';
import { clockLabel, stageOf, book } from '../../engine/rules.js';
import { textOf } from '../../engine/i18n.js';

export const GM_FORMAT = 'openizakaya-gm/1';
/** The runner's switches. */
export const GM_RULES = {
  askNear: true, // a question is asked from a seat beside (or in earshot of) the person asked
  pace: 20, // minutes: after two story moments this close together, the suggestion is to let the table breathe
  lookAhead: 10, // minutes: a conversation ending this soon, or a regular leaving, is urgent
};

const clone = (o) => JSON.parse(JSON.stringify(o));

/** The runner's own words for the table and the players (the GM's lines are in English). */
export const WORDS = {
  en: {
    arrive: '{t} — In comes {who}. Seat: {where}.', standing: 'standing at the counter', leave: '{t} — {who} leaves.',
    catch: '{t} — from {where} you catch {a} and {b} talking: {teaser}', note: 'Into {pc}’s notebook: {text}',
    joinable: '{pc}: two of your notes seem to fit together (look at the notebook).', sits: '{pc} sits: {where}.', stands: '{pc} stands.',
    earshot: 'Within earshot of {pc}: {list}.', canHear: 'You can hear {a} and {b}: {teaser}', moves: '{who} moves: {where}.', getsUp: '{who} gets up.',
    listens: '{pc} listens.', joins: '{pc} puts it together: {text}', asks: '{pc} asks {who}.', onHouse: 'On the house: {items}.',
    care: '{host} sets a cup of {care} beside it, without a word.', served: '{item} for {pc} ({price}).', treat: '{item} for {who}, from {pc} ({price}).',
    free: 'on the house', pays: '{pc} pays {sum}.', closed: '{t} — the chairs go up on the tables. The evening is over.',
    keepsake: '{who} leaves something with the house: {label}', tells: '{pc} tells {to}: {text}', seat: 'seat {n}',
  },
  it: {
    arrive: '{t} — Entra {who}. Posto: {where}.', standing: 'in piedi al banco', leave: '{t} — Esce {who}.',
    catch: '{t} — da {where} senti {a} e {b} che parlano: {teaser}', note: 'Nel taccuino di {pc}: {text}',
    joinable: '{pc}: due tuoi appunti sembrano combaciare (guarda il taccuino).', sits: '{pc} si siede: {where}.', stands: '{pc} resta in piedi.',
    earshot: 'A portata d’orecchio di {pc}: {list}.', canHear: 'Senti {a} e {b}: {teaser}', moves: '{who} si sposta: {where}.', getsUp: '{who} si alza.',
    listens: '{pc} ascolta.', joins: '{pc} mette insieme i pezzi: {text}', asks: '{pc} chiede a {who}.', onHouse: 'Offre la casa: {items}.',
    care: '{host} ci posa accanto una tazza di {care}, senza dire niente.', served: '{item} per {pc} ({price}).', treat: '{item} per {who}, da parte di {pc} ({price}).',
    free: 'offre la casa', pays: '{pc} paga {sum}.', closed: '{t} — le sedie salgono sui tavoli. La serata è finita.',
    keepsake: '{who} lascia qualcosa alla casa: {label}', tells: '{pc} racconta a {to}: {text}', seat: 'posto {n}',
  },
};
const say = (T, key, p = {}) => ((WORDS[T.log.lang] || WORDS.en)[key] || WORDS.en[key]).replace(/\{(\w+)\}/g, (_, k) => (p[k] ?? ''));
const uniq = (a) => [...new Set(a)];

export function createTavern(content, gm, opts = {}) {
  const party = (opts.party || [{ id: 'pc1', name: 'Player 1' }]).map((p) => (typeof p === 'string' ? { id: p, name: p } : { id: p.id, name: p.name || p.id }));
  if (!party.length) throw new Error('a party needs at least one character');
  if (new Set(party.map((p) => p.id)).size !== party.length) throw new Error('party ids must be unique');
  for (const p of party) if (!/^[A-Za-z0-9_-]{1,32}$/.test(p.id)) throw new Error(`bad party id ${p.id}`);
  const log = { format: GM_FORMAT, module: content.M.id, version: content.M.version, seed: opts.seed ?? 7, party, lang: opts.lang || content.M.languages[0], system: opts.system || null, rules: { ...GM_RULES, ...(opts.rules || {}) }, commands: [] };
  const T = {
    content, gm: gmOf(gm), log, party,
    L: createStoryLayer(content, { seed: log.seed, listeners: party.length > 1 ? party.map((p) => p.id) : null }),
    E: null, // the evening that is open
    evenings: [], // ledgers of the evenings closed
    hooks: {}, // hook id → { choice, n, note }
    tabs: Object.fromEntries(party.map((p) => [p.id, []])),
    dispatch(cmd) { const r = apply(T, cmd); log.commands.push(clone(cmd)); return r; },
    // queries (they change nothing and are not logged)
    room: () => roomView(T), overhear: (pc) => overhearView(T, pc), notebook: (pc) => notebookView(T, pc), bill: (pc) => billView(T, pc),
    gmView: () => gmViewOf(T), nextBeat: () => suggest(T), scene: () => sceneView(T), summary: () => summaryOf(T),
    board: () => boardView(T), asks: (pc) => asksView(T, pc),
    save: () => clone(log),
  };
  return T;
}

/** Rebuilds a tavern from its log (T.save()). */
export function replayTavern(content, gm, log) {
  if (!log || log.format !== GM_FORMAT) throw new Error('not a GM runner save');
  if (log.module !== content.M.id) throw new Error(`a save of ${log.module}, not ${content.M.id}`);
  const T = createTavern(content, gm, { seed: log.seed, party: log.party, lang: log.lang, system: log.system, rules: log.rules });
  for (const cmd of log.commands) T.dispatch(cmd);
  return T;
}

/** The GM layer with every default filled in. */
export function gmOf(g = {}) {
  return { areas: [], earshot: {}, groups: [], stay: { walkin: [50, 110], regular: [150, 240] }, coins: [{ id: 'cp', cp: 1, name: { en: 'cp' } }],
    staff: {}, looks: {}, rumours: {}, hooks: [], levers: [], evenings: [], regulars: {}, rules: {}, ...g };
}

// ---------------------------------------------------------------- results and words

function result(T, extra = {}) { return { ok: true, table: [], private: {}, gm: [], data: {}, ...extra }; }
function fail(T, why, gmLine) { const r = result(T, { ok: false, why }); if (gmLine) r.gm.push(gmLine); return r; }
const tell = (r, pc, line) => { (r.private[pc] = r.private[pc] || []).push(line); };
/** Lines that only the characters in `who` hear: the whole party → the table. */
function toAudience(T, r, who, line) {
  if (who.length === T.party.length) r.table.push(line); else for (const pc of who) tell(r, pc, line);
}
const tx = (T, o) => textOf(o, T.log.lang, T.content.M.languages);
const plain = (s) => String(s).replace(/\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/g, (_, id, shown) => shown || id);
const byOf = (T, pc) => (T.party.length > 1 ? pc : null);
const pcName = (T, pc) => T.party.find((p) => p.id === pc)?.name || pc;
const clock = (T, t) => clockLabel(t, T.content);
const weatherOf = (T, info) => { const k = T.content.ui?.[`weather.${info.weather}`]; return k ? tx(T, k).replace('{deg}', info.deg) : `${info.weather}, ${info.deg}°`; };
function personName(T, who, full = false) {
  const p = T.content.people[who];
  if (!p) return who;
  return tx(T, (full && p.full) || p.name) || who;
}
/** What the players call someone: a regular by name once they have met; else how they look. */
function seenAs(T, who) {
  const p = T.content.people[who];
  if (!p) return who;
  const met = T.E?.met.includes(who) || (T.L.game.regulars[who]?.visits || 0) > 0;
  if (p.kind === 'regular' && met) return personName(T, who);
  return tx(T, T.gm.looks[who]) || tx(T, p.ref) || tx(T, p.name);
}
export function coins(T, cp) {
  let n = Math.round(cp);
  if (n === 0) return `0 ${tx(T, T.gm.coins[T.gm.coins.length - 1].name)}`;
  const out = [];
  for (const c of T.gm.coins) { const k = Math.floor(n / c.cp); if (k) { out.push(`${k} ${tx(T, c.name)}`); n -= k * c.cp; } }
  return out.join(' ');
}

// ---------------------------------------------------------------- the room

const areaOf = (T, seat) => T.gm.areas.find((a) => a.seats.includes(seat)) || null;
const areaName = (T, seat) => { const a = areaOf(T, seat); return a ? `${tx(T, a.name)} (${seat})` : say(T, 'seat', { n: seat }); };
/** Can someone at seat s hear someone at seat x? Beside them, or in earshot (data/gm.json). */
export function hears(T, s, x) {
  if (!s || !x) return false;
  return s === x || T.content.venue.beside(s, x) || (T.gm.earshot[String(s)] || []).includes(x);
}
function occupant(T, seat) {
  const E = T.E;
  if (!E) return null;
  for (const [pc, s] of Object.entries(E.pcs)) if (s.seat === seat) return { pc };
  for (const [g, x] of Object.entries(E.guests)) if (x.seat === seat && x.left === null) return { guest: Number(g) };
  return null;
}
const freeSeats = (T) => Array.from({ length: T.content.venue.seats }, (_, i) => i + 1).filter((s) => !occupant(T, s));
const here = (x) => x && x.left === null;
const guestOf = (T, who) => { const e = T.E && Object.entries(T.E.guests).find(([, x]) => x.who === who && here(x)); return e ? Number(e[0]) : null; };
const seatOfWho = (T, who) => { const g = guestOf(T, who); return g === null ? null : T.E.guests[g].seat; };
/** Who among the party can hear someone at seat x (and, with `area`, everyone in the same area). */
function earshotOf(T, x) {
  if (!T.E || !x) return [];
  const a = areaOf(T, x);
  return T.party.map((p) => p.id).filter((pc) => { const s = T.E.pcs[pc].seat; return s && (hears(T, s, x) || (a && a.seats.includes(s))); });
}

/** Seats from which one can hear a seat (for the GM's suggestions). */
const seatsHearing = (T, x) => Array.from({ length: T.content.venue.seats }, (_, i) => i + 1).filter((s) => s !== x && hears(T, s, x));

function pickSeat(T, who, nearSeats = []) {
  const free = freeSeats(T).filter((s) => !areaOf(T, s)?.outside);
  if (!free.length) return null;
  for (const near of nearSeats) { const n = free.find((s) => T.content.venue.beside(s, near)); if (n) return n; }
  const p = T.content.people[who] || {};
  if (p.seat && free.includes(p.seat)) return p.seat;
  if ((p.traits || []).includes('quiet')) { const q = free.find((s) => T.content.venue.quiet.includes(s)); if (q) return q; }
  const order = [4, 5, 6, 7, 8, 9, 10, 11, 1, 2, 3, 12, 15, 16, 13, 14, 17, 18];
  return order.find((s) => free.includes(s)) || free[0];
}

function besideList(T) {
  const out = [];
  const gs = Object.entries(T.E.guests).filter(([, x]) => here(x) && x.seat);
  for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) {
    if (T.content.venue.beside(gs[i][1].seat, gs[j][1].seat)) out.push([Number(gs[i][0]), Number(gs[j][0])]);
  }
  return out;
}
function seatCmd(T, g) { const x = T.E.guests[g]; return { guest: g, unit: x.seat ? 'seat' : 'standing', x: x.seat || 0, y: 0, z: 0, slot: 0 }; }

// ---------------------------------------------------------------- commands

function apply(T, cmd) {
  switch (cmd.c) {
    case 'open': return openEvening(T, cmd);
    case 'seat': return seatPc(T, cmd);
    case 'move': return moveWho(T, cmd);
    case 'advance': return advance(T, cmd);
    case 'listen': return listen(T, cmd);
    case 'join': return joinNotes(T, cmd);
    case 'tell': return tellNote(T, cmd);
    case 'ask': return ask(T, cmd);
    case 'story': return story(T, cmd);
    case 'choose': return choose(T, cmd);
    case 'serve': return serve(T, cmd);
    case 'settle': return settle(T, cmd);
    case 'decide': return decide(T, cmd);
    case 'leave': return leave(T, cmd);
    case 'close': return closeEvening(T, cmd);
    default: throw new Error(`unknown command ${cmd.c}`);
  }
}
const needE = (T) => (T.E ? null : fail(T, 'noEvening', 'No evening is open: open one first.'));
const needPc = (T, pc) => (T.party.some((p) => p.id === pc) ? null : fail(T, 'noSuchCharacter', `No character ${pc} in the party (${T.party.map((p) => p.id).join(', ')}).`));

function openEvening(T, cmd) {
  const C = T.content;
  if (T.E) return fail(T, 'eveningOpen', `Evening ${T.E.n} is still open: close it first.`);
  const n = cmd.evening ?? (T.evenings.length ? T.evenings[T.evenings.length - 1].n + 1 : 1);
  if (!(n >= 1 && n <= C.calendar.nights)) return fail(T, 'noSuchEvening', `The module has evenings 1–${C.calendar.nights}.`);
  const info = nightInfo(C, n);
  const rule = (info.event && C.season.eventRules?.[info.event]) || {};
  T.E = { n, w: info.w, info, rule, t: 0, guests: {}, nextGuest: 1, arrivals: [], met: [], scene: null, moments: [], notes: {},
    pcs: Object.fromEntries(T.party.map((p) => [p.id, { seat: null, moments: 0, drinks: 0 }])), pending: [] };
  const plan = T.L.dispatch({ c: 'night', n, week: info.w, day: info.day, season: info.season, cold: info.cold, event: info.event });
  T.L.feed.length = 0;
  T.E.plan = plan;
  planArrivals(T, plan);
  const r = result(T);
  const ev = info.event && C.events?.events?.[info.event];
  r.table.push(`${tx(T, C.M.title)}: ${ev ? tx(T, ev.title) : tx(T, info.label)}. ${clock(T, 0)}, ${weatherOf(T, info)}.`);
  if (ev?.summary) r.table.push(tx(T, ev.summary));
  const G = T.gm.evenings.find((x) => x.n === n);
  if (G) r.gm.push(`Tonight (GM): ${tx(T, G.coming)}`);
  r.gm.push(`Expected: ${T.E.arrivals.map((a) => `${personName(T, a.who)} ${clock(T, a.at)}${a.beat ? ` (${a.beat})` : ''}`).join(', ')}.`);
  if (plan.conversations.length) r.gm.push(`Talk that may be overheard tonight: ${plan.conversations.join(', ')}.`);
  r.data = { evening: n, event: info.event, weather: info.weather, clock: clock(T, 0), beats: plan.beats, conversations: plan.conversations };
  r.gm.push('Seat the characters (seat), then advance time.');
  return r;
}

/** Who comes tonight: the regulars the story layer expects (their stories are ready), the others on
 *  an event night or by chance, the walk-ins by day, weather and event, groups together. Seeded. */
function planArrivals(T, plan) {
  const C = T.content, E = T.E, R = rng(T.L.seed, `gm-arrivals:${E.n}`), P = C.M.scheduler, room = roomOf(C);
  const [lo, hi] = room.arrive;
  const arr = [];
  const add = (who, at, extra = {}) => { if (!arr.some((a) => a.who === who)) arr.push({ who, at: Math.max(lo, Math.min(hi, Math.round(at))), ...extra }); };
  for (const x of plan.expect) {
    const b = plan.beats.map((id) => C.beats.get(id)).find((bb) => bb.who === x.who);
    add(x.who, x.at, { beat: b?.id || null, with: x.with !== undefined ? plan.expect[x.with].who : null });
  }
  for (const a of Object.values(C.arcs)) {
    if (arr.some((x) => x.who === a.who) || drifted(T.L.game, a.who) || E.w < (a.from || 1)) continue;
    if (E.rule.allRegulars || R() < P.regularChance) add(a.who, a.at[0] + R() * (a.at[1] - a.at[0]), { beat: null });
  }
  // walk-ins
  const W = C.season.walkins || {}, WK = P.walkins;
  let k = (W[E.info.day] ?? WK.base) + (W[E.info.weather] || 0) + (E.rule.walkins || 0);
  k = Math.max(WK.min, Math.min(WK.max, k));
  const pool = Object.entries(C.people).filter(([, p]) => p.kind === 'walkin' && !(p.only || []).length && (p.from || 1) <= E.w).map(([id]) => id);
  const walkins = [...(E.rule.extra || [])].filter((id) => C.people[id]);
  for (let guard = 0; walkins.length < k && pool.length && guard < 50; guard++) {
    const id = pool[Math.floor(R() * pool.length) % pool.length];
    if (!walkins.includes(id)) walkins.push(id);
  }
  const done = new Set();
  walkins.forEach((who, i) => {
    if (done.has(who)) return;
    const group = T.gm.groups.find((g) => g.includes(who)) || [who];
    const at = lo + ((i + R()) * (hi - lo - 40)) / Math.max(1, walkins.length);
    for (const m of group) if (C.people[m]) { add(m, at, { walkin: true, group: group.length > 1 ? group : null }); done.add(m); }
  });
  for (const a of arr) {
    const [s0, s1] = a.walkin ? T.gm.stay.walkin : T.gm.stay.regular;
    a.stay = Math.round(s0 + R() * (s1 - s0) * (E.rule.stay || 1));
  }
  arr.sort((x, y) => x.at - y.at || (x.who < y.who ? -1 : 1));
  E.arrivals = arr;
}

function arriveNow(T, a, r) {
  const E = T.E, C = T.content;
  const g = E.nextGuest++;
  const partner = a.with ? seatOfWho(T, a.with) : null;
  const mate = a.group ? a.group.map((m) => seatOfWho(T, m)).find(Boolean) : null;
  // the keeper seats people well: beside someone tonight's talk wants them beside
  const talkWith = E.plan.conversations.map((id) => C.scenes.get(id)).filter((sc) => sc?.pair?.includes(a.who) && !T.L.game.heard.includes(sc.id))
    .map((sc) => seatOfWho(T, sc.pair[0] === a.who ? sc.pair[1] : sc.pair[0])).find(Boolean) || null;
  const p = C.people[a.who];
  E.guests[g] = { who: a.who, kind: a.who, seat: null, since: E.t, leaveAt: Math.min(C.clock.close, E.t + a.stay), left: null, walkin: !!a.walkin };
  E.guests[g].seat = pickSeat(T, a.who, [partner, mate, talkWith].filter(Boolean));
  a.done = true;
  const where = E.guests[g].seat ? areaName(T, E.guests[g].seat) : say(T, 'standing');
  r.table.push(say(T, 'arrive', { t: clock(T, E.t), who: seenAs(T, a.who), where }));
  r.gm.push(`${personName(T, a.who, true)} (${p.kind === 'regular' ? `regular, ${stageOf(C, T.L.game, a.who)}` : tx(T, p.role)})${a.beat ? `: brings ${a.beat}` : ''}${a.with ? `, here to meet ${personName(T, a.with)}` : ''}.`);
  return g;
}
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** One step of the room into the story layer: arrivals, seats, leaves, who sits beside whom. */
function step(T, r, arrived = [], left = []) {
  const E = T.E;
  const cmd = { c: 'step', t: E.t };
  if (arrived.length) cmd.arrive = arrived.map((g) => ({ guest: g, kind: E.guests[g].kind, expected: E.plan.expect.some((x) => x.who === E.guests[g].who) }));
  cmd.seat = Object.keys(E.guests).map(Number).filter((g) => here(E.guests[g])).map((g) => seatCmd(T, g)).filter((s) => s.x);
  if (left.length) cmd.leave = left;
  cmd.beside = besideList(T);
  T.L.dispatch(cmd);
  drain(T, r);
}

/** What the story layer says happened, in words for the table, each player and the GM. */
function drain(T, r) {
  const E = T.E, C = T.content, notes = {};
  while (T.L.feed.length) {
    const e = T.L.feed.shift();
    if (e.type === 'arrive') { if (!E.met.includes(e.who) && C.people[e.who]?.kind !== 'regular') E.met.push(e.who); }
    else if (e.type === 'story') r.gm.push(`${personName(T, e.who)} brought a story tonight (${e.story}): play it with story when it suits the table.`);
    else if (e.type === 'overheard') {
      const s = C.scenes.get(e.conv);
      const sa = E.guests[e.a]?.seat, sb = E.guests[e.b]?.seat;
      const who = T.party.map((p) => p.id).filter((pc) => { const ps = E.pcs[pc].seat; return hears(T, ps, sa) || hears(T, ps, sb); });
      for (const pc of who) tell(r, pc, say(T, 'catch', { t: clock(T, E.t), where: areaName(T, E.pcs[pc].seat), a: seenAs(T, E.guests[e.a].who), b: seenAs(T, E.guests[e.b].who), teaser: plain(tx(T, s.teaser)) }));
      const from = uniq([...seatsHearing(T, sa), ...seatsHearing(T, sb)]).filter((x) => x !== sa && x !== sb);
      r.gm.push(`Conversation ${e.conv} (${personName(T, E.guests[e.a].who)} and ${personName(T, E.guests[e.b].who)}) at ${areaName(T, sa)}, for about ${C.M.timing.overheardFor} minutes; heard from seats ${from.join(', ')}${who.length ? `; within earshot now: ${who.map((pc) => pcName(T, pc)).join(', ')}` : '; no character can hear it from where they sit'}.`);
    } else if (e.type === 'missed') r.gm.push(`Conversation ${e.conv} ended unheard.`);
    else if (e.type === 'ended') r.gm.push(`Conversation ${e.conv} ended.`);
    else if (e.type === 'leave') r.table.push(say(T, 'leave', { t: clock(T, E.t), who: seenAs(T, e.who) }));
    else if (e.type === 'note') {
      const pc = e.by || T.party[0].id, n = C.notes.get(e.note);
      tell(r, pc, say(T, 'note', { pc: pcName(T, pc), text: plain(tx(T, n)) }));
      (notes[e.note] = notes[e.note] || []).push(pcName(T, pc));
    } else if (e.type === 'joinable') {
      const pc = e.by || T.party[0].id;
      tell(r, pc, say(T, 'joinable', { pc: pcName(T, pc) }));
    } else if (e.type === 'joined') { /* said by the join command */ }
    else if (e.type === 'beat') r.gm.push(`Beat ${e.beat} played (${personName(T, e.who)}).`);
    else if (e.type === 'scene' && e.gesture) E.pending.push(e);
  }
  for (const [id, who] of Object.entries(notes)) {
    const ru = T.gm.rumours[id];
    r.gm.push(`Note ${id} (${who.join(', ')}): ${ru ? `${ru.truth}${ru.behind ? ` — ${tx(T, ru.behind)}` : ''}` : 'not marked in the GM layer'}`);
    hints(T, r, { note: id });
  }
}

function advance(T, cmd) {
  const bad = needE(T); if (bad) return bad;
  const E = T.E, C = T.content;
  if (E.scene) return fail(T, 'sceneOpen', `A scene is waiting for a choice (${E.scene.id}): choose first.`);
  const close = C.clock.close;
  const r = result(T);
  const mode = cmd.minutes ? 'minutes' : cmd.to || 'next';
  const target = mode === 'minutes' ? Math.min(close, E.t + Math.max(1, Math.round(cmd.minutes))) : mode === 'end' ? close : Math.min(close, E.t + 60);
  const before = r.table.length + r.gm.length + Object.keys(r.private).length;
  for (let guard = 0; guard < 2000; guard++) {
    const nextArr = E.arrivals.find((a) => !a.done)?.at ?? Infinity;
    const nextLeave = Math.min(...Object.values(E.guests).filter(here).map((x) => (mayLeave(T, x) ? x.leaveAt : Infinity)), Infinity);
    let next = Math.min(nextArr, nextLeave, T.L.wake(), target);
    if (next <= E.t) next = E.t === target ? target : Math.min(target, E.t + 1);
    E.t = Math.min(target, Math.max(E.t, next));
    const arrived = [];
    for (const a of E.arrivals) if (!a.done && a.at <= E.t) arrived.push(arriveNow(T, a, r));
    const left = [];
    for (const [g, x] of Object.entries(E.guests)) if (here(x) && mayLeave(T, x) && x.leaveAt <= E.t) { x.left = E.t; left.push(Number(g)); }
    step(T, r, arrived, left);
    playPending(T, r);
    const now = r.table.length + r.gm.length + Object.keys(r.private).length;
    if (E.t >= target || (mode === 'next' && now > before)) break;
  }
  r.data = { clock: clock(T, E.t), t: E.t, close: E.t >= close };
  if (E.t >= close) r.gm.push('Closing time: play what is left, then close.');
  return r;
}
/** Walk-ins leave when their time is up; a regular stays while their story waits, or a conversation
 *  they are in is open. */
function mayLeave(T, x) {
  if (!x.who) return true;
  const open = T.L.overheard().some((o) => (T.E.guests[o.a] === x || T.E.guests[o.b] === x));
  if (open) return false;
  if (T.content.people[x.who]?.kind === 'regular' && T.L.stories().some((s) => s.who === x.who)) return false;
  return true;
}

function seatPc(T, cmd) {
  const bad = needE(T) || needPc(T, cmd.pc); if (bad) return bad;
  const E = T.E, r = result(T);
  let seat = cmd.seat ?? null;
  if (cmd.area) {
    const a = T.gm.areas.find((x) => x.id === cmd.area);
    if (!a) return fail(T, 'noSuchArea', `Areas: ${T.gm.areas.map((x) => x.id).join(', ')}.`);
    seat = a.seats.find((s) => !occupant(T, s) || occupant(T, s).pc === cmd.pc) ?? null;
    if (!seat) return fail(T, 'areaFull', `${tx(T, a.name)} is full; free seats: ${freeSeats(T).join(', ')}.`);
  }
  if (seat !== null) {
    if (!(seat >= 1 && seat <= T.content.venue.seats)) return fail(T, 'noSuchSeat', `Seats are 1–${T.content.venue.seats}.`);
    const o = occupant(T, seat);
    if (o && o.pc !== cmd.pc) return fail(T, 'seatTaken', `Seat ${seat} is taken (${o.pc ? pcName(T, o.pc) : personName(T, E.guests[o.guest].who)}); free: ${freeSeats(T).join(', ')}.`);
  }
  E.pcs[cmd.pc].seat = seat;
  r.table.push(seat ? say(T, 'sits', { pc: pcName(T, cmd.pc), where: areaName(T, seat) }) : say(T, 'stands', { pc: pcName(T, cmd.pc) }));
  if (seat) {
    const near = Object.values(E.guests).filter((x) => here(x) && x.seat && hears(T, seat, x.seat)).map((x) => seenAs(T, x.who));
    if (near.length) tell(r, cmd.pc, say(T, 'earshot', { pc: pcName(T, cmd.pc), list: near.join('; ') }));
    const area = areaOf(T, seat);
    if (area) tell(r, cmd.pc, `${cap(tx(T, area.name))}: ${tx(T, area.about)}.`);
  }
  // conversations already open that this seat can now hear
  for (const o of T.L.overheard()) {
    const sa = E.guests[o.a]?.seat, sb = E.guests[o.b]?.seat;
    if (seat && (hears(T, seat, sa) || hears(T, seat, sb))) tell(r, cmd.pc, say(T, 'canHear', { a: seenAs(T, E.guests[o.a].who), b: seenAs(T, E.guests[o.b].who), teaser: plain(tx(T, T.content.scenes.get(o.conv).teaser)) }));
  }
  r.data = { pc: cmd.pc, seat };
  return r;
}

function moveWho(T, cmd) {
  const bad = needE(T); if (bad) return bad;
  const E = T.E, g = guestOf(T, cmd.who);
  if (g === null) return fail(T, 'notHere', `${cmd.who} is not in the room.`);
  let seat = cmd.seat ?? null;
  if (cmd.area) { const a = T.gm.areas.find((x) => x.id === cmd.area); seat = a ? a.seats.find((s) => !occupant(T, s)) ?? null : null; if (!seat) return fail(T, 'areaFull', 'No free seat there.'); }
  if (seat !== null && occupant(T, seat) && occupant(T, seat).guest !== g) return fail(T, 'seatTaken', `Seat ${seat} is taken; free: ${freeSeats(T).join(', ')}.`);
  E.guests[g].seat = seat;
  const r = result(T);
  r.table.push(seat ? say(T, 'moves', { who: cap(seenAs(T, cmd.who)), where: areaName(T, seat) }) : say(T, 'getsUp', { who: cap(seenAs(T, cmd.who)) }));
  step(T, r);
  return r;
}

function leave(T, cmd) {
  const bad = needE(T); if (bad) return bad;
  const g = guestOf(T, cmd.who);
  if (g === null) return fail(T, 'notHere', `${cmd.who} is not in the room.`);
  T.E.guests[g].left = T.E.t;
  const r = result(T);
  step(T, r, [], [g]);
  return r;
}

// ---------------------------------------------------------------- listening, notes, questions

function listen(T, cmd) {
  const bad = needE(T) || needPc(T, cmd.pc); if (bad) return bad;
  const E = T.E, C = T.content;
  if (E.scene) return fail(T, 'sceneOpen', 'A scene is waiting for a choice: choose first.');
  const o = T.L.overheard().find((x) => x.conv === cmd.conv);
  if (!o) return fail(T, 'nothingToHear', 'That conversation is not going on now.');
  const ps = E.pcs[cmd.pc].seat, sa = E.guests[o.a]?.seat, sb = E.guests[o.b]?.seat;
  if (!(hears(T, ps, sa) || hears(T, ps, sb))) {
    const from = uniq([...seatsHearing(T, sa), ...seatsHearing(T, sb)]).filter((s) => !occupant(T, s));
    return fail(T, 'outOfEarshot', `${pcName(T, cmd.pc)} can’t hear that from ${ps ? areaName(T, ps) : 'standing'}; free seats in earshot: ${from.join(', ') || 'none'}.`);
  }
  const a = T.L.dispatch({ c: 'act', a: { type: 'listen', conv: cmd.conv, by: byOf(T, cmd.pc) } });
  if (!a.ok) return fail(T, a.why, a.why === 'noAttention' ? `${pcName(T, cmd.pc)} has no attention left tonight.` : null);
  const r = result(T);
  r.table.push(say(T, 'listens', { pc: pcName(T, cmd.pc) }));
  playScene(T, r, a.scene, { who: [cmd.pc], kind: 'listen', guest: null });
  r.data.attention = T.L.attention(byOf(T, cmd.pc));
  return r;
}

function joinNotes(T, cmd) {
  const bad = needPc(T, cmd.pc); if (bad) return bad;
  const a = T.L.dispatch({ c: 'act', a: { type: 'join', join: cmd.join, by: byOf(T, cmd.pc) } });
  if (!a.ok) return fail(T, a.why);
  const r = result(T);
  const j = T.content.joins.find((x) => x.id === cmd.join);
  tell(r, cmd.pc, say(T, 'joins', { pc: pcName(T, cmd.pc), text: tx(T, j) }));
  r.gm.push(`Join ${j.id} (${j.kind}) made by ${pcName(T, cmd.pc)}; ${j.kind === 'question' ? `ask ${personName(T, j.who)} when seated near` : `serve ${personName(T, j.who)} ${j.item}`}.`);
  if (T.E) drain(T, r);
  return r;
}

function tellNote(T, cmd) {
  const bad = needPc(T, cmd.pc) || needPc(T, cmd.to); if (bad) return bad;
  if (T.party.length < 2 || cmd.pc === cmd.to) return fail(T, 'nobodyToTell', 'Telling needs two characters.');
  if (!book(T.L.game, byOf(T, cmd.pc)).notes.includes(cmd.note)) return fail(T, 'unknownNote', `${pcName(T, cmd.pc)} doesn’t know ${cmd.note}.`);
  const r = result(T);
  const text = plain(tx(T, T.content.notes.get(cmd.note)));
  tell(r, cmd.pc, say(T, 'tells', { pc: pcName(T, cmd.pc), to: pcName(T, cmd.to), text }));
  T.L.dispatch({ c: 'act', a: { type: 'sceneDone', scene: null, notes: [cmd.note], effects: [], by: [cmd.to] } });
  if (T.E) drain(T, r); else T.L.feed.length = 0;
  r.data = { pc: cmd.pc, to: cmd.to, note: cmd.note };
  return r;
}

function ask(T, cmd) {
  const bad = needE(T) || needPc(T, cmd.pc); if (bad) return bad;
  const E = T.E;
  if (E.scene) return fail(T, 'sceneOpen', 'A scene is waiting for a choice: choose first.');
  const by = byOf(T, cmd.pc);
  const q = T.L.questions(by).find((x) => x.join === cmd.join);
  if (!q) return fail(T, 'cannotAsk', 'Not now: the join is not made by this character, or the person is not seated here, or it is not their turn yet.');
  const ws = E.guests[q.guest]?.seat, ps = E.pcs[cmd.pc].seat;
  if (T.log.rules.askNear && !(hears(T, ps, ws) || areaOf(T, ps)?.seats.includes(ws))) {
    return fail(T, 'notNear', `${pcName(T, cmd.pc)} is not near ${personName(T, q.who)} (${areaName(T, ws)}): seat them closer first (free: ${seatsHearing(T, ws).filter((s) => !occupant(T, s)).join(', ') || 'none'}).`);
  }
  const a = T.L.dispatch({ c: 'act', a: { type: 'ask', join: cmd.join, by } });
  if (!a.ok) return fail(T, a.why);
  const r = result(T);
  r.table.push(say(T, 'asks', { pc: pcName(T, cmd.pc), who: personName(T, q.who) }));
  playScene(T, r, a.scene, { who: uniq([cmd.pc, ...earshotOf(T, ws)]), kind: 'ask', guest: q.guest });
  return r;
}

function story(T, cmd) {
  const bad = needE(T); if (bad) return bad;
  const E = T.E;
  if (E.scene) return fail(T, 'sceneOpen', 'A scene is waiting for a choice: choose first.');
  const s = T.L.stories().find((x) => x.id === cmd.story);
  if (!s) return fail(T, 'noStory', `Stories waiting: ${T.L.stories().map((x) => x.id).join(', ') || 'none'}.`);
  const g = s.who ? guestOf(T, s.who) : null;
  if (s.who && (g === null || !E.guests[g].seat)) return fail(T, 'notSeated', `${personName(T, s.who)} is not seated in the room.`);
  const a = T.L.dispatch({ c: 'act', a: { type: 'open', story: s.id } });
  if (!a.ok) return fail(T, a.why);
  const r = result(T);
  const heard = cmd.with?.length ? cmd.with.filter((pc) => E.pcs[pc]) : s.who ? earshotOf(T, E.guests[g].seat) : T.party.map((p) => p.id);
  const audience = heard.length ? heard : T.party.map((p) => p.id);
  if (s.who && !E.met.includes(s.who)) E.met.push(s.who);
  E.scene = null;
  E.queue = { scenes: [...a.scenes], ctx: { who: audience, kind: s.who ? 'story' : 'intro', guest: g, story: s.id } };
  nextInQueue(T, r);
  return r;
}
function nextInQueue(T, r) {
  const Q = T.E.queue;
  while (Q && Q.scenes.length && !T.E.scene) playScene(T, r, Q.scenes.shift(), Q.ctx);
  if (Q && !Q.scenes.length && !T.E.scene) T.E.queue = null;
}

function playPending(T, r) {
  const E = T.E;
  while (E.pending.length && !E.scene) {
    const e = E.pending.shift();
    const ws = E.guests[e.guest]?.seat;
    playScene(T, r, e.scene, { who: uniq([...(e.by ? [e.by] : [T.party[0].id]), ...earshotOf(T, ws)]), kind: 'gesture', guest: e.guest });
  }
}

/** Plays a scene to its end or its first choice: the lines to its audience, the notes into their
 *  notebooks, the rules hints (if a system is on) to the GM. */
function playScene(T, r, id, ctx, resume = null) {
  const C = T.content, E = T.E;
  const s = C.scenes.get(id);
  let st = resume;
  if (!st) {
    const env = { ...T.L.env(byOf(T, ctx.who[0])), stageOrder: C.stages };
    env.flags = { ...env.flags };
    st = { id, ctx, runner: new Runner(s, env) };
    r.gm.push(`Scene ${id}${s.beat ? ` (beat ${s.beat})` : ''}: heard by ${ctx.who.map((pc) => pcName(T, pc)).join(', ')}.`);
  }
  for (let i = 0; i < 400; i++) {
    const x = st.runner.next();
    if (x.kind === 'end') break;
    if (x.kind === 'line') {
      const l = x.line, who = l.who === 'narr' || l.who === C.M.people.narrator ? null : l.who;
      const text = plain(tx(T, l));
      toAudience(T, r, ctx.who, who ? `${personName(T, who)}: ${text}` : `(${text})`);
      hints(T, r, { line: l.id });
      continue;
    }
    // a choice: the GM's (or, at a tabletop, whoever speaks for the room)
    E.scene = st;
    r.gm.push(`Choice in ${id} (the GM decides, or asks the players what they do; ask the human GM before a choice that cannot be undone):`);
    x.options.forEach((o, k) => r.gm.push(`  ${k + 1}. [${o.id}] ${plain(tx(T, o))} — ${tx(T, o.tag)}`));
    r.data.choice = { scene: id, options: x.options.map((o) => ({ id: o.id, text: plain(tx(T, o)), tag: tx(T, o.tag) })) };
    return r;
  }
  E.scene = null;
  T.L.dispatch({ c: 'act', a: { type: 'sceneDone', scene: id, notes: st.runner.notes, effects: st.runner.effects, ...(ctx.guest ? { guest: ctx.guest } : {}),
    by: T.party.length > 1 ? ctx.who : null } });
  for (const o of st.runner.effects) if (o.free && ctx.guest) r.table.push(say(T, 'onHouse', { items: [].concat(o.free).map((it) => tx(T, C.items.get(it)?.name)).join(', ') }));
  // a story of several scenes is one moment at the table
  if (!(ctx.story && E.moments.some((m) => m.story === ctx.story))) {
    E.moments.push({ t: E.t, who: [...ctx.who], kind: ctx.kind, scene: id, story: ctx.story || null });
    for (const pc of ctx.who) E.pcs[pc].moments += 1;
  }
  drain(T, r);
  return r;
}

function choose(T, cmd) {
  const bad = needE(T); if (bad) return bad;
  const st = T.E.scene;
  if (!st) return fail(T, 'noChoice', 'No scene is waiting for a choice.');
  const opts = st.runner.pending || [];
  const o = typeof cmd.option === 'number' ? opts[cmd.option - 1] : opts.find((x) => x.id === cmd.option);
  if (!o) return fail(T, 'noSuchOption', `Options: ${opts.map((x, k) => `${k + 1} ${x.id}`).join(', ')}.`);
  st.runner.choose(o);
  const r = result(T);
  T.E.scene = null;
  playScene(T, r, st.id, st.ctx, st);
  if (!T.E.scene) nextInQueue(T, r);
  playPending(T, r);
  return r;
}

/** The optional rules hints for a line or a note, if the tavern runs with a system. */
function hints(T, r, at) {
  const sys = T.log.system && T.gm.rules[T.log.system];
  if (!sys) return;
  for (const h of sys.checks || []) {
    if ((at.line && h.at.line === at.line) || (at.note && h.at.note === at.note)) r.gm.push(`Optional check (${sys.name || T.log.system}): DC ${h.dc} ${h.check} — ${tx(T, h.reveals)}`);
  }
}

// ---------------------------------------------------------------- service and the bill

function serve(T, cmd) {
  const bad = needE(T) || needPc(T, cmd.pc); if (bad) return bad;
  const C = T.content, E = T.E, it = C.items.get(cmd.item);
  if (!it || it.offmenu || it.special) return fail(T, 'noSuchItem', `On the menu: ${C.menu.items.filter((x) => !x.offmenu && !x.special).map((x) => x.id).join(', ')}.`);
  if (cmd.option && !(C.options.some((o) => o.id === cmd.option) && (it.options === true || (Array.isArray(it.options) && it.options.includes(cmd.option))))) return fail(T, 'noSuchOption', `${tx(T, it.name)} comes ${it.options ? C.options.map((o) => o.id).join(' / ') : 'one way only'}.`);
  const option = it.options ? cmd.option || C.M.service.default : null;
  const r = result(T);
  const to = cmd.to || null;
  let g = null;
  if (to) { g = guestOf(T, to); if (g === null) return fail(T, 'notHere', `${to} is not in the room.`); }
  const R = C.M.respect;
  // the care rule: past a few drinks, the house offers something without alcohol; nothing is ever gained by more
  if (it.alcohol && !to) {
    if (E.pcs[cmd.pc].drinks >= R.careAfter) {
      const care = C.items.get(R.careDrink);
      r.table.push(say(T, 'care', { host: personName(T, C.M.people.host), care: tx(T, care.name).toLowerCase() }));
      r.gm.push(`Respect rule: ${pcName(T, cmd.pc)} has had ${E.pcs[cmd.pc].drinks} drinks. Drunkenness is never rewarded here: no secret, check bonus or favour comes of it. Alcohol-free drinks count the same.`);
    }
    E.pcs[cmd.pc].drinks += 1;
  }
  const price = cmd.free ? 0 : it.price;
  T.tabs[cmd.pc].push({ n: E.n, item: it.id, option, price, to });
  const optName = option ? ` ${tx(T, C.options.find((o) => o.id === option).name)}` : '';
  r.table.push(say(T, to ? 'treat' : 'served', { item: `${tx(T, it.name)}${optName}`, who: seenAs(T, to), pc: pcName(T, cmd.pc), price: price ? coins(T, price) : say(T, 'free') }));
  if (to) {
    // a gesture a character's notebook has made ready: the right thing, to the right person
    const gs = T.L.gestures(byOf(T, cmd.pc)).find((x) => x.guest === g && x.item === it.id);
    if (gs) T.L.dispatch({ c: 'act', a: { type: 'gesture', join: gs.join, by: byOf(T, cmd.pc) } });
    T.L.dispatch({ c: 'step', t: E.t, served: [{ guest: g, item: it.id, free: true }], beside: besideList(T) });
    drain(T, r);
    playPending(T, r);
  }
  r.data = { pc: cmd.pc, item: it.id, option, price, tab: tabTotal(T, cmd.pc) };
  return r;
}
const tabTotal = (T, pc) => T.tabs[pc].filter((x) => !x.paid).reduce((s, x) => s + x.price, 0);

function settle(T, cmd) {
  const bad = needPc(T, cmd.pc); if (bad) return bad;
  const r = result(T);
  const total = tabTotal(T, cmd.pc);
  for (const x of T.tabs[cmd.pc]) x.paid = true;
  r.table.push(say(T, 'pays', { pc: pcName(T, cmd.pc), sum: coins(T, total) }));
  r.data = { pc: cmd.pc, paid: total };
  return r;
}

function decide(T, cmd) {
  const h = T.gm.hooks.find((x) => x.id === cmd.hook);
  if (!h) return fail(T, 'noSuchHook', `Hooks: ${T.gm.hooks.map((x) => x.id).join(', ')}.`);
  if (!['taken', 'refused', 'later'].includes(cmd.choice)) return fail(T, 'badChoice', 'choice: taken, refused or later.');
  T.hooks[h.id] = { choice: cmd.choice, n: T.E?.n ?? null, note: cmd.note || null };
  T.L.game.flags[`hook_${h.id}`] = cmd.choice;
  const r = result(T);
  r.gm.push(`Recorded: hook ${h.id} (${tx(T, h.title)}) ${cmd.choice}${cmd.note ? ` — ${cmd.note}` : ''}.`);
  if (cmd.choice === 'taken') r.gm.push(`Prepare: ${tx(T, h.gm)}`);
  return r;
}

function closeEvening(T) {
  const bad = needE(T); if (bad) return bad;
  const E = T.E;
  if (E.scene) return fail(T, 'sceneOpen', 'A scene is waiting for a choice: choose first.');
  const r = result(T);
  E.t = Math.max(E.t, Math.min(T.content.clock.close, E.t));
  const left = Object.entries(E.guests).filter(([, x]) => here(x)).map(([g, x]) => { x.left = E.t; return Number(g); });
  T.L.dispatch({ c: 'step', t: E.t, leave: left, beside: [] });
  const ledger = T.L.dispatch({ c: 'close', t: E.t, shelf: true });
  T.L.feed.length = 0;
  const unread = T.L.game.after.map((s) => s.id);
  T.evenings.push({ ...ledger, n: E.n, moments: E.moments.length });
  r.table.push(say(T, 'closed', { t: clock(T, E.t) }));
  for (const who of ledger.bottles) r.table.push(say(T, 'keepsake', { who: personName(T, who), label: tx(T, T.content.bottles[who]?.label) }));
  r.gm.push(`Evening ${E.n}: heard ${ledger.heard.join(', ') || 'nothing'}; missed ${ledger.missed.join(', ') || 'nothing'}; beats ${ledger.beats.join(', ') || 'none'}.`);
  if (unread.length) r.gm.push(`Stories not read tonight (they can come back while their window is open): ${unread.join(', ')}.`);
  for (const [id, h] of Object.entries(T.hooks)) if (h.choice === 'taken') r.gm.push(`Follow up next session: ${id} — ${tx(T, T.gm.hooks.find((x) => x.id === id).gm)}`);
  r.data = { ledger };
  T.E = null;
  return r;
}

// ---------------------------------------------------------------- what everyone can see

function roomView(T) {
  const C = T.content, E = T.E;
  if (!E) return { open: false, evenings: T.evenings.map((x) => x.n), next: (T.evenings.at(-1)?.n || 0) + 1 };
  const seats = Array.from({ length: C.venue.seats }, (_, i) => i + 1).map((s) => {
    const o = occupant(T, s);
    return { seat: s, area: areaOf(T, s)?.id || null, pc: o?.pc || null, who: o?.guest ? seenAs(T, E.guests[o.guest].who) : null };
  });
  const standing = Object.values(E.guests).filter((x) => here(x) && !x.seat).map((x) => seenAs(T, x.who));
  return { open: true, evening: E.n, clock: clock(T, E.t), event: E.info.event, weather: E.info.weather, seats, standing,
    party: T.party.map((p) => ({ id: p.id, name: p.name, seat: E.pcs[p.id].seat, attention: T.L.attention(byOf(T, p.id)) })) };
}

function overhearView(T, pc) {
  if (!T.E || !T.E.pcs[pc]) return [];
  const E = T.E, ps = E.pcs[pc].seat, by = byOf(T, pc);
  return T.L.overheard().filter((o) => hears(T, ps, E.guests[o.a]?.seat) || hears(T, ps, E.guests[o.b]?.seat))
    .map((o) => ({ conv: o.conv, between: [seenAs(T, E.guests[o.a].who), seenAs(T, E.guests[o.b].who)], teaser: plain(tx(T, T.content.scenes.get(o.conv).teaser)),
      heard: T.party.length > 1 ? (o.by || []).includes(by) : false, until: clock(T, o.until) }));
}

function notebookView(T, pc) {
  const C = T.content, B = book(T.L.game, byOf(T, pc));
  return {
    pc, name: pcName(T, pc),
    notes: B.notes.map((id) => ({ id, subject: tx(T, C.subjects[C.notes.get(id)?.subject]), text: plain(tx(T, C.notes.get(id))) })),
    canJoin: T.L.joinable(byOf(T, pc)).map((j) => ({ join: j.id, kind: j.kind, text: tx(T, j), notes: j.notes })),
    joined: B.joins.map((id) => ({ join: id, text: tx(T, C.joins.find((j) => j.id === id)), done: B.used.includes(id) })),
    attention: T.E ? T.L.attention(byOf(T, pc)) : null,
  };
}

function billView(T, pc) {
  const C = T.content;
  const lines = (T.tabs[pc] || []).filter((x) => !x.paid).map((x) => ({ item: x.item, name: tx(T, C.items.get(x.item).name), option: x.option, to: x.to, price: x.price, coins: coins(T, x.price) }));
  const total = lines.reduce((s, x) => s + x.price, 0);
  return { pc, name: pcName(T, pc), lines, total, coins: coins(T, total) };
}

/** What every player may see of the house (TABLE): the board with its prices, the places to sit,
 *  the party. For a player's own screen (a Tabula sheet, integrations/openizakaya.md). */
function boardView(T) {
  const C = T.content;
  const menu = C.menu.items.filter((x) => !x.offmenu && !x.special).map((it) => ({
    id: it.id, kind: it.kind || null, name: tx(T, it.name), sub: tx(T, it.sub) || null, price: it.price, coins: coins(T, it.price), alcohol: !!it.alcohol,
    options: it.options ? C.options.filter((o) => it.options === true || (Array.isArray(it.options) && it.options.includes(o.id))).map((o) => ({ id: o.id, name: tx(T, o.name) })) : [],
  }));
  return {
    title: tx(T, C.M.title), lang: T.log.lang, menu,
    areas: T.gm.areas.map((a) => ({ id: a.id, name: tx(T, a.name), about: tx(T, a.about), seats: a.seats.slice(), outside: !!a.outside })),
    party: T.party.map((p) => ({ id: p.id, name: p.name })),
  };
}

/** The questions that character can ask now (a join made, the person seated here), as the
 *  players call that person (FOR that player). */
function asksView(T, pc) {
  if (!T.E || !T.party.some((p) => p.id === pc)) return [];
  return T.L.questions(byOf(T, pc)).map((q) => ({ join: q.join, who: seenAs(T, q.who), text: tx(T, T.content.joins.find((j) => j.id === q.join)) }));
}

function sceneView(T) {
  const st = T.E?.scene;
  if (!st) return null;
  return { scene: st.id, options: (st.runner.pending || []).map((o) => ({ id: o.id, text: plain(tx(T, o)), tag: tx(T, o.tag) })), heardBy: st.ctx.who };
}

// ---------------------------------------------------------------- the GM's view (GM only)

function gmViewOf(T) {
  const C = T.content, E = T.E, g = T.L.game;
  const pcs = T.party.map((p) => p.id);
  const knows = (note) => pcs.filter((pc) => book(g, byOf(T, pc)).notes.includes(note));
  const w = E ? E.w : Math.min(C.calendar.weeks, (T.evenings.at(-1)?.w || 0) + 1);
  const arcs = Object.values(C.arcs).map((a) => {
    const nb = beatNext(C, g, a.who, w);
    const env = T.L.env();
    return { who: a.who, name: personName(T, a.who, true), stage: stageOf(C, g, a.who), outcome: g.outcomes?.[a.who] || `heading for ${outcomeOf(C, g, a.who)}`,
      played: a.beats.filter((b) => g.beats[b.id] !== undefined).map((b) => b.id),
      next: nb ? { beat: nb.id, title: tx(T, nb.title), window: nb.weeks, ready: w >= nb.weeks[0] && (nb.needs || []).every((x) => cond(x, env)), needs: nb.needs || [], lastChance: nb.weeks[1] === w } : null,
      here: E ? guestOf(T, a.who) !== null : false, secret: tx(T, T.gm.regulars[a.who]?.secret), wants: tx(T, T.gm.regulars[a.who]?.wants), npc: T.gm.regulars[a.who]?.npc || null };
  });
  const rumours = [...C.notes.values()].map((n) => ({ note: n.id, text: plain(tx(T, n)), truth: T.gm.rumours[n.id]?.truth || 'unmarked', behind: tx(T, T.gm.rumours[n.id]?.behind), knownBy: knows(n.id) }));
  const env = T.L.env();
  const levers = T.gm.levers.filter((l) => !l.if || cond(l.if, { ...env, night: E ? E.n : g.night })).map((l) => ({ id: l.id, kind: l.kind, title: tx(T, l.title), text: tx(T, l.text), price: l.price ?? null, suggestion: true }));
  const hooks = T.gm.hooks.map((h) => ({ id: h.id, who: h.who, title: tx(T, h.title), offered: h.beat ? g.beats[h.beat] !== undefined : true, decision: T.hooks[h.id] || null, pitch: tx(T, h.pitch), gm: tx(T, h.gm) }));
  const out = { gmOnly: true, undercurrent: tx(T, T.gm.undercurrent), arcs, rumours, hooks, levers, party: [] };
  if (E) {
    const G = T.gm.evenings.find((x) => x.n === E.n);
    out.evening = { n: E.n, clock: clock(T, E.t), event: E.info.event, coming: G ? tx(T, G.coming) : null };
    out.coming = E.arrivals.filter((a) => !a.done).map((a) => ({ who: a.who, name: personName(T, a.who), at: clock(T, a.at), beat: a.beat || null, with: a.with || null }));
    out.inRoom = Object.values(E.guests).filter(here).map((x) => ({ who: x.who, name: personName(T, x.who), seat: x.seat, area: x.seat ? areaOf(T, x.seat)?.id : null, leaves: mayLeave(T, x) ? clock(T, x.leaveAt) : 'stays' }));
    out.talk = T.L.overheard().map((o) => ({ conv: o.conv, between: [E.guests[o.a].who, E.guests[o.b].who], until: clock(T, o.until), heardBy: o.by || [], audible: pcs.filter((pc) => hears(T, E.pcs[pc].seat, E.guests[o.a].seat) || hears(T, E.pcs[pc].seat, E.guests[o.b].seat)) }));
    out.tonight = { conversations: E.plan.conversations, beats: E.plan.beats, heard: [...g.heard].filter((id) => E.plan.conversations.includes(id)) };
    out.stories = T.L.stories().map((s) => ({ story: s.id, who: s.who, beat: s.beat, scenes: s.scenes }));
    out.questions = pcs.flatMap((pc) => T.L.questions(byOf(T, pc)).map((q) => ({ pc, join: q.join, who: q.who })));
    out.gestures = pcs.flatMap((pc) => T.L.gestures(byOf(T, pc)).map((q) => ({ pc, join: q.join, who: q.who, item: q.item })));
    out.party = pcs.map((pc) => ({ pc, name: pcName(T, pc), seat: E.pcs[pc].seat, area: E.pcs[pc].seat ? areaOf(T, E.pcs[pc].seat)?.id : null, attention: T.L.attention(byOf(T, pc)), moments: E.pcs[pc].moments, notes: book(g, byOf(T, pc)).notes.length, tab: coins(T, tabTotal(T, pc)) }));
  }
  out.suggestion = suggest(T);
  if (T.log.system && T.gm.rules[T.log.system]) { const S = T.gm.rules[T.log.system]; out.system = { id: T.log.system, name: S.name, about: tx(T, S.about), creatures: tx(T, S.creatures), levers: tx(T, S.levers) }; }
  return out;
}

// ---------------------------------------------------------------- the next beat: the smart part

/** The one thing worth doing next, and why (GM only): finish a choice; then what would be lost if
 *  not done soon (a conversation ending, a story on its last evening, a regular about to leave);
 *  then whatever gives the character who has had least tonight something; then hooks the party took;
 *  and never two story moments on top of each other unless something would be lost. */
export function suggest(T) {
  const C = T.content, E = T.E;
  if (!E) return { do: 'open', args: { evening: (T.evenings.at(-1)?.n || 0) + 1 }, why: 'No evening is open.' };
  if (E.scene) return { do: 'choose', args: { options: (E.scene.runner.pending || []).map((o) => o.id) }, why: `${E.scene.id} waits for a choice.` };
  const pcs = T.party.map((p) => p.id);
  const least = (list) => [...list].sort((a, b) => E.pcs[a].moments - E.pcs[b].moments || pcs.indexOf(a) - pcs.indexOf(b))[0];
  const cands = [];
  const LA = T.log.rules.lookAhead;
  // conversations going on now
  for (const o of T.L.overheard()) {
    const sa = E.guests[o.a]?.seat, sb = E.guests[o.b]?.seat;
    const fresh = pcs.filter((pc) => !(o.by || []).includes(byOf(T, pc)) && T.L.attention(byOf(T, pc)) > 0);
    const can = fresh.filter((pc) => hears(T, E.pcs[pc].seat, sa) || hears(T, E.pcs[pc].seat, sb));
    const beat = C.mainOf.get(o.conv);
    const urgent = o.until - E.t <= LA;
    if (can.length) { const pc = least(can); cands.push({ score: 50 + (beat ? 20 : 0) + (urgent ? 30 : 0), urgent, do: 'listen', args: { pc, conv: o.conv }, for: pc, why: `${beat ? `Beat ${beat}: ` : ''}${personName(T, E.guests[o.a].who)} and ${personName(T, E.guests[o.b].who)} are talking (until ${clock(T, o.until)}); ${pcName(T, pc)} can hear it and has had least tonight.` }); }
    else if (fresh.length && (o.by || []).length === 0) {
      const free = uniq([...seatsHearing(T, sa), ...seatsHearing(T, sb)]).filter((s) => !occupant(T, s));
      if (free.length) { const pc = least(fresh); cands.push({ score: 40 + (beat ? 20 : 0) + (urgent ? 30 : 0), urgent, do: 'seat', args: { pc, seat: free[0] }, for: pc, why: `Nobody can hear ${o.conv}${beat ? ` (beat ${beat})` : ''}; ${pcName(T, pc)} could move to ${areaName(T, free[0])}. Offer it in the fiction: a draught, a free stool, a spilled cup.` }); }
    }
  }
  // questions a character can ask now
  for (const pc of pcs) for (const q of T.L.questions(byOf(T, pc))) {
    const b = C.joinBeat.get(q.join);
    const last = b && b.weeks[1] === E.w;
    const ws = E.guests[q.guest]?.seat;
    const near = hears(T, E.pcs[pc].seat, ws) || areaOf(T, E.pcs[pc].seat)?.seats.includes(ws);
    cands.push({ score: 45 + (last ? 25 : 0) + (followed(T, q.who) ? 10 : 0), urgent: last && E.t > C.clock.lastOrders - 90, do: near ? 'ask' : 'seat', args: near ? { pc, join: q.join } : { pc, seat: seatsHearing(T, ws).find((s) => !occupant(T, s)) ?? null }, for: pc,
      why: `${pcName(T, pc)} has joined ${q.join}: a question for ${personName(T, q.who)}${last ? ', and tonight is its last evening' : ''}${near ? '' : '; seat them near first'}.` });
  }
  for (const pc of pcs) for (const q of T.L.gestures(byOf(T, pc))) {
    cands.push({ score: 48, do: 'serve', args: { pc, item: q.item, to: q.who }, for: pc, why: `${pcName(T, pc)} could treat ${personName(T, q.who)} to ${tx(T, C.items.get(q.item).name)}: their notebook says why.` });
  }
  // stories waiting for someone seated
  for (const s of T.L.stories()) {
    if (!s.who) { cands.push({ score: E.t > 20 ? 30 : 15, do: 'story', args: { story: s.id }, why: 'The house’s own moment (the keeper’s scene): good at a lull, or to open the evening.' }); continue; }
    const g = guestOf(T, s.who);
    if (g === null || !E.guests[g].seat) continue;
    const b = s.beat && C.beats.get(s.beat);
    const last = b && b.weeks[1] === E.w;
    const hearing = earshotOf(T, E.guests[g].seat);
    const pc = hearing.length ? least(hearing) : least(pcs);
    const leaving = E.guests[g].leaveAt - E.t <= LA;
    cands.push({ score: 42 + (last ? 20 : 0) + (followed(T, s.who) ? 15 : 0) + (leaving ? 20 : 0), urgent: leaving || (last && E.t > C.clock.lastOrders - 60), do: 'story', args: { story: s.id, ...(hearing.length ? {} : { with: [pc] }) }, for: pc,
      why: `${personName(T, s.who)} has a story (${s.beat || 'a visit'})${last ? ' on its last evening' : ''}${followed(T, s.who) ? '; the party took their hook' : ''}; ${hearing.length ? `${hearing.map((x) => pcName(T, x)).join(', ')} can hear it` : `nobody sits near: bring ${pcName(T, pc)} over, or play it to them`}.` });
  }
  // notes that join
  for (const pc of pcs) for (const j of T.L.joinable(byOf(T, pc))) cands.push({ score: 35, do: 'join', args: { pc, join: j.id }, for: pc, why: `${pcName(T, pc)}’s notes fit together (${j.notes.join(' + ')}): tell that player privately, and let them make the connection.` });
  // pacing: two story moments in the last few minutes, and nothing would be lost by waiting
  const recent = E.moments.filter((m) => E.t - m.t < T.log.rules.pace).length;
  const top = cands.sort((a, b) => b.score - a.score)[0];
  const upcoming = E.arrivals.find((a) => !a.done);
  if (top && (recent < 2 || top.urgent)) return { ...top, alternatives: cands.slice(1, 4).map(({ do: d, args, why }) => ({ do: d, args, why })) };
  if (top) return { do: 'advance', args: { minutes: 10 }, why: `Let the table breathe: ${recent} story moments in the last ${T.log.rules.pace} minutes. Let the players talk among themselves, order, play their characters. Waiting: ${top.why}`, alternatives: [{ do: top.do, args: top.args, why: top.why }] };
  return { do: 'advance', args: { to: 'next' }, why: upcoming ? `Nothing to hear yet; ${personName(T, upcoming.who)} comes at ${clock(T, upcoming.at)}.` : (E.t >= C.clock.close ? 'Closing time: close the evening.' : 'Quiet: advance, or close if the table is done.') };
}
const followed = (T, who) => T.gm.hooks.some((h) => h.who === who && T.hooks[h.id]?.choice === 'taken');

function summaryOf(T) {
  const C = T.content, g = T.L.game;
  return {
    evenings: T.evenings.map((x) => ({ n: x.n, heard: x.heard, missed: x.missed, beats: x.beats, keepsakes: x.bottles })),
    party: T.party.map((p) => ({ pc: p.id, name: p.name, notes: book(g, byOf(T, p.id)).notes.map((id) => plain(tx(T, C.notes.get(id)))), joins: book(g, byOf(T, p.id)).joins, bill: coins(T, tabTotal(T, p.id)) })),
    hooks: Object.entries(T.hooks).map(([id, h]) => ({ hook: id, ...h })),
    regulars: Object.keys(C.arcs).map((who) => ({ who, name: personName(T, who, true), stage: stageOf(C, g, who), beats: C.arcs[who].beats.filter((b) => g.beats[b.id] !== undefined).map((b) => b.id) })),
  };
}

// ---------------------------------------------------------------- checking a GM layer

/** What is wrong with a module's GM layer (an empty list: nothing). */
export function lintGm(content, gm) {
  const G = gmOf(gm), C = content, out = [];
  const bad = (s) => out.push(s);
  const seats = new Set();
  for (const a of G.areas) for (const s of a.seats) { if (s < 1 || s > C.venue.seats) bad(`area ${a.id}: no seat ${s}`); if (seats.has(s)) bad(`seat ${s} is in two areas`); seats.add(s); }
  for (let s = 1; s <= C.venue.seats; s++) if (G.areas.length && !seats.has(s)) bad(`seat ${s} is in no area`);
  for (const [s, list] of Object.entries(G.earshot)) for (const x of [Number(s), ...list]) if (!(x >= 1 && x <= C.venue.seats)) bad(`earshot: no seat ${x}`);
  for (const id of Object.keys(G.rumours)) if (!C.notes.has(id)) bad(`rumours: no note ${id}`);
  for (const [id, ru] of Object.entries(G.rumours)) if (!['true', 'half', 'false'].includes(ru.truth)) bad(`rumours.${id}: truth is true, half or false`);
  for (const id of C.notes.keys()) if (!G.rumours[id]) bad(`note ${id}: no rumour entry (true, half or false)`);
  for (const h of G.hooks) { if (h.beat && !C.beats.has(h.beat)) bad(`hook ${h.id}: no beat ${h.beat}`); if (!C.people[h.who]) bad(`hook ${h.id}: no person ${h.who}`); }
  for (const grp of G.groups) for (const who of grp) if (C.people[who]?.kind !== 'walkin') bad(`groups: ${who} is not a walk-in`);
  for (const who of Object.keys(G.looks)) if (!C.people[who]) bad(`looks: no person ${who}`);
  for (const who of Object.keys(G.regulars)) if (!C.arcs[who]) bad(`regulars: no regular ${who}`);
  if (!G.coins.length || G.coins[G.coins.length - 1].cp !== 1) bad('coins: the last coin must be worth 1 (the module’s money unit)');
  const lines = new Set([...C.scenes.values()].flatMap((s) => s.lines.map((l) => l.id)));
  for (const [sys, S] of Object.entries(G.rules)) for (const h of S.checks || []) {
    if (h.at.line && !lines.has(h.at.line)) bad(`rules.${sys}: check ${h.id} at no line ${h.at.line}`);
    if (h.at.note && !C.notes.has(h.at.note)) bad(`rules.${sys}: check ${h.id} at no note ${h.at.note}`);
  }
  // the respect rules, on the GM's side too: no lever, hook or gesture turns on getting someone drunk
  for (const j of C.joins) if (j.kind === 'gesture' && C.items.get(j.item)?.alcohol) bad(`join ${j.id}: a gesture is never an alcoholic drink`);
  for (const l of G.levers) if (/drunk|ubriac/i.test(JSON.stringify(l))) bad(`lever ${l.id}: nothing is gained by getting anyone drunk`);
  return out;
}
