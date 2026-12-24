// OpenIzakaya GM runner: results and views as plain text, for the CLI and for an AI narrator over
// MCP. Every result keeps three kinds of words apart, and says so in its headings:
//   TABLE        anyone at the table may hear it (read it out, narrate it);
//   FOR <NAME>   only that character's player (a note, something overheard): tell them privately;
//   GM ONLY      what is true, what is coming, the suggestions: never tell the players.

export const HEAD = {
  table: 'TABLE — the players may hear this',
  private: (name) => `FOR ${name.toUpperCase()} ONLY — tell only ${name}’s player, privately`,
  gm: 'GM ONLY — never read this out or tell it to the players',
};

const pcName = (T, pc) => T.party.find((p) => p.id === pc)?.name || pc;
const block = (title, lines) => (lines.length ? [`[${title}]`, ...lines.map((l) => `  ${l}`)] : []);

/** A command's result: { ok, why, table, private, gm, data } as text. */
export function resultText(T, r) {
  const out = [];
  if (!r.ok) out.push(`NOT DONE (${r.why}).`);
  out.push(...block(HEAD.table, r.table));
  for (const [pc, lines] of Object.entries(r.private || {})) out.push(...block(HEAD.private(pcName(T, pc)), lines));
  out.push(...block(HEAD.gm, r.gm));
  if (r.data?.choice) out.push('', `Waiting for a choice in ${r.data.choice.scene}: call choose with an option id or number.`);
  return out.join('\n') || 'Done.';
}

/** The room as the table sees it (no GM-only truth in it). */
export function roomText(T) {
  const v = T.room();
  if (!v.open) return `[${HEAD.table}]\n  No evening is open. Evenings played: ${v.evenings.join(', ') || 'none'}; next: ${v.next}.`;
  const lines = [`Evening ${v.evening}, ${v.clock}${v.event ? `, ${v.event}` : ''}, ${v.weather}.`];
  const areas = new Map();
  for (const s of v.seats) { const k = s.area || 'other'; if (!areas.has(k)) areas.set(k, []); areas.get(k).push(s); }
  for (const [a, seats] of areas) {
    const name = T.gm.areas.find((x) => x.id === a);
    lines.push(`${name ? name.name[T.log.lang] || name.name.en : a}: ${seats.map((s) => `${s.seat} ${s.pc ? `[${pcName(T, s.pc)}]` : s.who || '·'}`).join(' | ')}`);
  }
  if (v.standing.length) lines.push(`Standing: ${v.standing.join('; ')}`);
  lines.push(`Party: ${v.party.map((p) => `${p.name} (seat ${p.seat ?? '—'}, attention ${p.attention})`).join('; ')}`);
  return block(HEAD.table, lines).join('\n');
}

export function overhearText(T, pc) {
  const list = T.overhear(pc);
  const name = pcName(T, pc);
  if (!list.length) return block(HEAD.private(name), [`${name} hears no conversation from where they sit.`]).join('\n');
  return block(HEAD.private(name), list.map((o) => `${o.conv}: ${o.between.join(' and ')} — ${o.teaser}${o.heard ? ' (already heard)' : ''} (until about ${o.until})`)).join('\n');
}

export function notebookText(T, pc) {
  const b = T.notebook(pc);
  const lines = [];
  if (b.attention !== null) lines.push(`Attention left tonight: ${b.attention}`);
  lines.push(...(b.notes.length ? b.notes.map((n) => `• (${n.subject || 'note'}) ${n.text} [${n.id}]`) : ['No notes yet.']));
  for (const j of b.canJoin) lines.push(`→ Can be joined: ${j.text} [join ${j.join}]`);
  for (const j of b.joined) lines.push(`✓ Joined: ${j.text}${j.done ? ' (done)' : ''} [${j.join}]`);
  return block(HEAD.private(b.name), lines).join('\n');
}

export function billText(T, pc) {
  const b = T.bill(pc);
  const lines = b.lines.map((x) => `${x.name}${x.option ? ` (${x.option})` : ''}${x.to ? ` for ${x.to}` : ''}: ${x.coins}`);
  lines.push(`Total: ${b.coins}`);
  return block(HEAD.table, [`${b.name}’s bill:`, ...lines]).join('\n');
}

export function suggestionText(s) {
  const lines = [`Next: ${s.do} ${JSON.stringify(s.args || {})}${s.for ? ` (for ${s.for})` : ''}`, `Why: ${s.why}`];
  for (const a of s.alternatives || []) lines.push(`Or: ${a.do} ${JSON.stringify(a.args)} — ${a.why}`);
  return block(HEAD.gm, lines).join('\n');
}

/** The GM's view, compact. */
export function gmText(T) {
  const v = T.gmView();
  const L = [];
  if (v.evening) L.push(`Evening ${v.evening.n}, ${v.evening.clock}${v.evening.event ? ` (${v.evening.event})` : ''}. ${v.evening.coming || ''}`);
  L.push(`Undercurrent: ${v.undercurrent}`);
  if (v.coming) L.push(`Coming: ${v.coming.map((c) => `${c.name} ${c.at}${c.beat ? ` [${c.beat}]` : ''}${c.with ? ` with ${c.with}` : ''}`).join('; ') || 'nobody else'}`);
  if (v.inRoom) L.push(`In the room: ${v.inRoom.map((x) => `${x.name} @${x.seat ?? 'standing'} (leaves ${x.leaves})`).join('; ')}`);
  if (v.talk?.length) L.push(`Talk now: ${v.talk.map((x) => `${x.conv} until ${x.until}, audible to ${x.audible.join(', ') || 'nobody'}${x.heardBy.length ? `, heard by ${x.heardBy.join(', ')}` : ''}`).join('; ')}`);
  if (v.stories?.length) L.push(`Stories waiting: ${v.stories.map((s) => `${s.story}${s.beat ? ` [${s.beat}]` : ''}`).join('; ')}`);
  if (v.questions?.length) L.push(`Questions ready: ${v.questions.map((q) => `${q.pc}→${q.who} (${q.join})`).join('; ')}`);
  if (v.gestures?.length) L.push(`Gestures ready: ${v.gestures.map((q) => `${q.pc}: ${q.item} to ${q.who} (${q.join})`).join('; ')}`);
  L.push('Arcs:');
  for (const a of v.arcs) L.push(`  ${a.name}: ${a.stage}, ${a.outcome}; played ${a.played.join(', ') || 'nothing'}; next ${a.next ? `${a.next.beat} “${a.next.title}” evenings ${a.next.window.join('–')}${a.next.ready ? ' READY' : a.next.needs.length ? ` needs ${a.next.needs.join(', ')}` : ''}${a.next.lastChance ? ' LAST CHANCE' : ''}` : '—'}${a.here ? ' · here' : ''}. Secret: ${a.secret}`);
  L.push('Rumours known to the party:');
  for (const r of v.rumours.filter((x) => x.knownBy.length)) L.push(`  [${r.truth}] ${r.note} (${r.knownBy.join(', ')}): ${r.behind}`);
  L.push(`Hooks: ${v.hooks.map((h) => `${h.id} (${h.offered ? 'offered' : 'not yet'}${h.decision ? `, ${h.decision.choice}` : ''})`).join('; ')}`);
  L.push(`Levers (suggestions): ${v.levers.map((l) => `${l.title}${l.price ? ` (${l.price} cp)` : ''}`).join('; ')}`);
  if (v.party.length) L.push(`Party: ${v.party.map((p) => `${p.name} @${p.seat ?? '—'} attention ${p.attention}, ${p.moments} moments, ${p.notes} notes, tab ${p.tab}`).join('; ')}`);
  if (v.system) L.push(`Rules hints on: ${v.system.name}. ${v.system.creatures}`);
  L.push(`Suggested: ${v.suggestion.do} ${JSON.stringify(v.suggestion.args || {})} — ${v.suggestion.why}`);
  return block(HEAD.gm, L).join('\n');
}
