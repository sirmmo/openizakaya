// OpenIzakaya: the market day (the first module's Sunday). Five short steps, each with its own "Now:" line:
//   1 the week (the sums: the nights you played, the ones you didn't see, rent and the other costs, what spoiled),
//   2 the week's letter (season.json weeks[].letter), 3 the week's board (market.board dishes, more
//   with an upgrade, and the cover dish), 4 the market (how many portions of each), 5 the shop (upgrades).
// The board and the market come pre-filled with what the host would do, so tapping "Next" through is fine.
// Setting "sunday: quick" keeps only the sums and the letter and lets the host shop alone.

import { marketAccount as sundayAccount, applyMarketDay as applySunday, autoMarketDay as autoSunday, boardPool, boardSize, marketCost as mc, inShun,
  portionSteps, storiesReady, seasonOfWeek, weekOfNight, reputation, letterOf } from '../engine/season.js';
import { hasUpgrade, shelfSize, stationSlots } from '../engine/rules.js';

let C0 = null;
const marketCost = (it, season) => mc(it, season, C0);

const STEPS = ['week', 'letter', 'board', 'market', 'shop'];

export function start(c) {
  const { G } = c;
  C0 = G.content;
  const game = G.game;
  const w = weekOfNight(G.content, game.night - 1);
  const letter = letterOf(G.content, w);
  const plan = autoSunday(G.content, game);
  // keep last week's portions as the starting point
  for (const id of plan.board) plan.buy[id] = (game.lastBuy && game.lastBuy[id]) || portionSteps(G.content)[1];
  G.sun = { w, step: 'week', plan, account: sundayAccount(G.content, game), letter, read: (game.letters || []).includes(letter), seen: new Set(['week']) };
  G.N = null; G.overlays = [];
  c.show('sunday');
  G.sound.wantBoth(true, false);
  G.sound.season(seasonOfWeek(G.content, w + 1), 'sunday');
  render(c);
}

const steps = (c) => STEPS.filter((s) => (s !== 'letter' || c.G.sun.letter) && (c.G.settings.sunday !== 'quick' || ['week', 'letter'].includes(s)));

/** Money after the sums, the market and the upgrades in the plan. */
export function projected(c) {
  const { G } = c, S = G.sun, C = G.content;
  const season = seasonOfWeek(C, S.w + 1);
  const market = S.plan.board.reduce((s, id) => s + (S.plan.buy[id] || 0) * marketCost(C.items.get(id), season), 0);
  const ups = S.plan.upgrades.reduce((s, id) => s + C.upgrades.upgrades.find((u) => u.id === id).price, 0);
  return { after: Math.round((G.game.money + S.account.net - market - ups) * 100) / 100, market: Math.round(market * 100) / 100, ups };
}

export function render(c) {
  const { G, t, tx, esc, money } = c;
  const S = G.sun, C = G.content;
  const list = steps(c);
  const i = list.indexOf(S.step);
  const season = seasonOfWeek(C, S.w + 1);
  const P = projected(c);
  const size = boardSize(G.game, C);
  const nav = list.map((s, k) => `<button class="step${s === S.step ? ' on' : ''}${S.seen.has(s) && s !== S.step ? ' seen' : ''}" data-act="sunStep" data-step="${s}"><b>${k + 1}</b> ${t('sun.step.' + s)}${s === 'board' ? ` <small>${S.plan.board.length}/${size}</small>` : ''}${s === 'letter' && S.read ? ' ✓' : ''}</button>`).join('');
  const now = S.step === 'board' && S.plan.board.length >= size ? t('sun.now.boardFull', { size }) : t('sun.now.' + S.step, { n: size - S.plan.board.length, size });
  const body = { week: weekStep, letter: letterStep, board: boardStep, market: marketStep, shop: shopStep }[S.step](c, season);
  const last = i === list.length - 1;
  const canOpen = S.plan.board.length === size || G.settings.sunday === 'quick';
  const nextBtn = last
    ? `<button class="btn primary" data-act="sunOpen" ${canOpen ? '' : 'disabled'}>${t('sun.open')}</button>`
    : `<button class="btn primary" data-act="sunNext">${t('sun.next', { step: t('sun.step.' + list[i + 1]) })}</button>`;
  c.setHTML(document.querySelector('#sunday'), `<div class="sunday">
    <div class="kicker">${t('sun.kicker', { w: S.w, of: C.calendar.weeks })} · ${esc(tx(C.season.weeks[S.w - 1].label))}</div>
    <h1>${t('sun.title')}</h1>
    <div class="guide"><span class="k">${t('guide.now')}</span> ${esc(now)}<div class="goal">${t('sun.goal', { season: t('season.' + season) })}</div></div>
    <nav class="steps" aria-label="${esc(t('sun.steps'))}">${nav}</nav>
    <section class="panel sun-body">${body}</section>
    <div class="sunbar"><div class="till">${t('sun.till', { now: money(G.game.money), after: money(P.after) })} <small>${t('sun.tillParts', { week: (S.account.net >= 0 ? '+' : '−') + c.cur() + money(Math.abs(S.account.net)), market: money(P.market), ups: money(P.ups) })}</small>${P.after < 0 ? ` <span class="no">${t('sun.red')}</span>` : ''}</div>
      <div class="row end">${i > 0 ? `<button class="btn" data-act="sunBack">${t('sun.back')}</button>` : `<button class="btn" data-act="toTitle">${t('led.toTitle')}</button>`}${nextBtn}</div></div>
  </div>`);
  c.paintIcons(document.querySelector('#sunday'));
}

function weekStep(c) {
  const { G, t, money, esc, personName } = c;
  const A = G.sun.account, C = G.content, game = G.game;
  const P = projected(c);
  const E = c.cur();
  const rows = [
    [t('sun.played', { n: A.played }), `${E}${money(A.playedTakings)} ✓`],
    [t('sun.off2', { n: A.offNights, more: Math.max(0, A.span - 1), each: money(A.offEach) }), `+${E}` + money(A.offTakings)],
    [t('sun.offCosts'), `−${E}` + money(A.offCosts)],
    // each weekly cost has its line: sun.<cost> (rent takes the number of weeks)
    ...Object.entries(A.fixed).map(([k, v]) => [t('sun.' + k, { weeks: A.span }), `−${E}` + money(v)]),
  ];
  const spoiled = A.spoiled.length ? `<p class="muted">${t('sun.spoiled', { list: A.spoiled.map((s) => `${c.itemName(s.item)} ×${s.n}`).join(', '), v: money(A.spoiledValue) })}</p>` : '';
  const ready = storiesReady(C, game).map((x) => personName(x.who));
  const drifted = Object.entries(game.outcomes || {}).filter(([, o]) => o === 'drifted').map(([w]) => personName(w));
  const rep = reputation(game);
  const word = rep >= 0.6 ? 'great' : rep >= 0.25 ? 'good' : rep >= -0.1 ? 'mixed' : 'poor';
  const first = (game.sundays || []).length === 0 ? `<p class="hint">${t('sun.first')}</p>` : '';
  return `${first}<h3>${t('sun.weekTitle')}</h3>
    <table class="money-table">${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}
    <tr class="sum"><td>${t('sun.result')}</td><td>${A.net >= 0 ? '+' : '−'}${E}${money(Math.abs(A.net))}</td></tr>
    <tr><td>${t('sun.marketLine')}</td><td>−${E}${money(P.market)}</td></tr>
    ${P.ups ? `<tr><td>${t('sun.upsLine')}</td><td>−${E}${money(P.ups)}</td></tr>` : ''}
    <tr class="sum"><td>${t('sun.afterLine')}</td><td>${E}${money(P.after)}</td></tr></table>
    <p class="muted small">${t('sun.avgNote2', { a: money(A.avgTakings), each: money(A.offEach) })}</p>${spoiled}
    <h3>${t('sun.people')}</h3>
    <p>${t('sun.word.' + word)}</p>
    <p>${ready.length ? t('sun.ready', { names: ready.join(', ') }) : t('sun.readyNone')}</p>
    <p class="muted">${t('reg.shelf', { n: (game.shelf || []).length, of: shelfSize(game, C) })}${(game.shelf || []).length ? ': ' + game.shelf.map((b) => esc(personName(b.who))).join(', ') : ''}</p>
    ${drifted.length ? `<p class="muted">${t('sun.drifted', { names: drifted.join(', ') })}</p>` : ''}`;
}

function letterStep(c) {
  const { G, t } = c;
  return `<h3>${t('sun.letterTitle')}</h3><p class="letter-blurb">${t('sun.letterBlurb')}</p>
    <button class="btn ${G.sun.read ? '' : 'red'}" data-act="sunLetter">${G.sun.read ? t('sun.letterAgain') : t('sun.letterRead')}</button>`;
}

function boardStep(c, season) {
  const { G, t, tx, esc, money, kanaOf, personName } = c;
  const C = G.content, P = G.sun.plan, game = G.game;
  const size = boardSize(game, C);
  const pool = boardPool(C, game, season);
  const fans = (id) => Object.entries(C.arcs).filter(([who]) => (game.regulars[who]?.visits || 0) > 0 && (C.people[who].likes?.items || []).includes(id)).map(([who]) => personName(who));
  const stName = (st) => (st === 'counter' ? tx(c.counterInfo().name) : tx(C.stations.find((s) => s.id === st)?.name));
  const full = P.board.length >= size;
  const cards = pool.map((it) => {
    const on = P.board.includes(it.id);
    const f = fans(it.id);
    return `<button class="dish pick board${on ? ' sel' : ''}" data-act="sunDish" data-dish="${it.id}" ${!on && full ? 'disabled' : ''} aria-pressed="${on}">
      ${c.iconHTML(it.id, true)}<div><span class="jp">${esc(kanaOf(it.id))}</span> ${esc(tx(it.name))}${inShun(it, season) ? ` <span class="tag shun">${t('sun.shun')}</span>` : ''}</div>
      <div class="pr"><small>${t('sun.sells')}</small> ${c.cur()}${money(it.price)}</div>
      <small>${esc(stName(it.station))} · ${(it.tags || []).map((x) => t('tag.' + x)).join(', ')} · ${t('sun.costPortion', { c: money(marketCost(it, season)) })}${it.fresh ? ' · ' + t('sun.fresh') : ''}</small>
      ${f.length ? `<small class="fans">♥ ${esc(f.join(', '))}</small>` : ''}</button>`;
  }).join('');
  const otos = C.menu.covers.filter((o) => o.seasons.includes(season));
  const oto = otos.map((o) => `<button class="btn${P.otoshi === o.id ? ' sel' : ''}" data-act="sunOtoshi" data-oto="${o.id}">${esc(tx(o.name))} <small>${c.cur()}${money(o.cost)}</small></button>`).join('');
  const per = {};
  for (const id of P.board) { const st = C.items.get(id).station; per[st] = (per[st] || 0) + 1; }
  // the stations that cook the board's dishes, and how many each holds at once
  const sts = ['counter', ...C.stations.map((s) => s.id)].filter((st) => pool.some((it) => it.station === st) || st === 'counter');
  const slots = Object.fromEntries(sts.map((st) => [st, stationSlots(null, C, st, game)]));
  const mix = sts.map((st) => `<span class="${(per[st] || 0) > slots[st] + 1 ? 'warn' : ''}">${esc(stName(st))}: ${per[st] || 0} <small>(${t('sun.slots', { n: slots[st] })})</small></span>`).join(' · ');
  return `<h3>${t('sun.boardTitle', { n: P.board.length, size })}</h3><p class="hint">${t('sun.boardHelp', { size })}</p>
    <p class="legend-board"><span class="sw on"></span> ${t('sun.legendOn')} · <span class="sw"></span> ${t('sun.legendOff')} · ${t('sun.legendTap')}</p>
    <p class="mix">${mix}</p><p class="hint">${t('sun.mixHelp')}</p>
    <div class="dishes boardgrid">${cards}</div>
    <h3>${t('sun.otoshiTitle')}</h3><p class="hint">${t('sun.otoshiHelp')}</p><div class="row wrap">${oto}</div>`;
}

function marketStep(c, season) {
  const { G, t, tx, esc, money, kanaOf } = c;
  const C = G.content, P = G.sun.plan, game = G.game;
  const rows = P.board.map((id) => {
    const it = C.items.get(id);
    const price = marketCost(it, season);
    const have = !it.fresh || G.settings.spoilage === false ? (game.stock?.[id] || 0) : 0;
    const btns = portionSteps(C).map((n, k) => `<button class="btn small${P.buy[id] === n ? ' sel' : ''}" data-act="sunBuy" data-dish="${id}" data-n="${n}" aria-pressed="${P.buy[id] === n}">${P.buy[id] === n ? '✓ ' : ''}${t('sun.amount.' + k)} ${n} · <small>${c.cur()}${money(n * price)}</small></button>`).join('');
    const sold = game.lastBuy && game.lastBuy[id] !== undefined ? Math.max(0, game.lastBuy[id] - (game.lastLeft?.[id] ?? 0)) : null;
    return `<div class="mrow">${c.iconHTML(id, true)}<div class="mname"><span class="jp">${esc(kanaOf(id))}</span> ${esc(tx(it.name))}
      <small>${t('sun.stall.' + stall(C, it))} · ${c.cur()}${money(price)} ${t('sun.each')} · ${t('sun.sellsAt', { p: it.price })}${inShun(it, season) ? ' · ' + t('sun.shun') : ''}${have ? ' · ' + t('sun.have', { n: have }) : ''}${it.fresh && G.settings.spoilage !== false ? ' · ' + t('sun.freshShort') : ''}${sold !== null ? ' · ' + t('sun.sold', { n: sold, of: game.lastBuy[id] }) : ''}</small></div>
      <div class="row wrap">${btns}</div></div>`;
  }).join('');
  const Pj = projected(c);
  return `<h3>${t('sun.marketTitle')}</h3><p class="hint">${t('sun.marketHelp')} ${t('sun.marketNights')}</p>${rows}
    <p class="sum">${t('sun.marketTotal', { v: money(Pj.market) })}</p><p class="hint">${t('sun.keeps')}</p>`;
}

/** Which stall a dish's ingredients come from (module market.stalls: by tag or by item; for the market's words). */
function stall(C, it) {
  if (it.stall) return it.stall;
  for (const s of C.M.market.stalls) if ((it.tags || []).some((x) => (s.tags || []).includes(x)) || (s.items || []).includes(it.id)) return s.id;
  return C.M.market.stallDefault;
}

function shopStep(c) {
  const { G, t, tx, esc, money } = c;
  const C = G.content, P = G.sun.plan, game = G.game;
  const Pj = projected(c);
  const floor = C.season.economy.overdraft;
  const rows = C.upgrades.upgrades.map((u) => {
    const owned = hasUpgrade(game, u.id), chosen = P.upgrades.includes(u.id);
    const afford = Pj.after - (chosen ? 0 : u.price) >= floor;
    const btn = owned ? `<span class="tag">${t('sun.owned')}</span>`
      : chosen ? `<button class="btn sel" data-act="sunUp" data-up="${u.id}">${t('sun.undo')}</button>`
        : `<button class="btn" data-act="sunUp" data-up="${u.id}" ${afford ? '' : 'disabled'}>${t('sun.buy', { p: money(u.price) })}</button>`;
    return `<div class="uprow${owned ? ' owned' : ''}"><div><b>${esc(tx(u.name))}</b> <small>${c.cur()}${money(u.price)}</small><br><small>${esc(tx(u.effect))}</small></div>${btn}</div>`;
  }).join('');
  return `<h3>${t('sun.shopTitle')}</h3><p class="hint">${t('sun.shopHelp')}</p>${rows}`;
}

export function click(c, d) {
  const { G } = c;
  const S = G.sun, C = G.content;
  if (!S) return;
  const list = steps(c);
  const go = (step) => { S.step = step; S.seen.add(step); render(c); window.scrollTo(0, 0); };
  switch (d.act) {
    case 'sunStep': go(d.step); return;
    case 'sunNext': go(list[Math.min(list.length - 1, list.indexOf(S.step) + 1)]); return;
    case 'sunBack': go(list[Math.max(0, list.indexOf(S.step) - 1)]); return;
    case 'sunDish': {
      const i = S.plan.board.indexOf(d.dish);
      if (i >= 0) { S.plan.board.splice(i, 1); delete S.plan.buy[d.dish]; }
      else if (S.plan.board.length < boardSize(G.game, C)) { S.plan.board.push(d.dish); S.plan.buy[d.dish] = portionSteps(C)[1]; }
      render(c); return;
    }
    case 'sunOtoshi': S.plan.otoshi = d.oto; render(c); return;
    case 'sunBuy': S.plan.buy[d.dish] = Number(d.n); render(c); return;
    case 'sunUp': {
      const i = S.plan.upgrades.indexOf(d.up);
      if (i >= 0) S.plan.upgrades.splice(i, 1); else S.plan.upgrades.push(d.up);
      render(c); return;
    }
    case 'sunLetter': {
      c.openScene({ scene: S.letter, cust: null, onEnd: (runner, noted) => {
        for (const id of noted || []) if (C.notes.has(id) && !G.game.notes.includes(id)) G.game.notes.push(id);
        S.read = true; G.game.letters = [...new Set([...(G.game.letters || []), S.letter])];
        render(c);
      } });
      return;
    }
    case 'sunOpen': {
      const plan = G.settings.sunday === 'quick' ? { ...autoSunday(C, G.game), board: S.plan.board, otoshi: S.plan.otoshi } : S.plan;
      if (S.read) plan.letterRead = S.letter;
      const r = applySunday(C, G.game, plan, Date.now());
      r.game.lastBuy = Object.fromEntries(Object.entries(plan.buy || {}).map(([id, n]) => [id, n + ((G.game.stock || {})[id] && !C.items.get(id)?.fresh ? G.game.stock[id] : 0)]));
      G.sun = null;
      c.Saves.put(c.store, 'auto', r.game);
      c.startGame(r.game);
      return;
    }
    default:
  }
}
