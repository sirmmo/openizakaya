// OpenIzakaya: the end of the year. After the last night, the module's ending scenes play in order
// (module.json ending.scenes: in the first module, the noren comes in, the lease is decided, the
// host chooses her August), and the epilogue screen is the keepsake shelf: one keepsake per regular
// who kept one, with their name on a tag, and a postcard from each.

import { leaseOutcome, outcomeOf, beatsDone, endingSummary } from '../engine/season.js';
import { stageOf, shelfSize } from '../engine/rules.js';

const seq = (C) => C.M.ending.scenes;

export function start(c) {
  const { G } = c;
  G.N = null; G.overlays = [];
  for (const who of Object.keys(G.content.arcs)) if (!G.game.outcomes?.[who]) G.game.outcomes = { ...(G.game.outcomes || {}), [who]: outcomeOf(G.content, G.game, who) };
  G.game.lease = G.game.lease || leaseOutcome(G.content, G.game);
  showShelf(c, true);
  G.sound.wantBoth(true, false);
  play(c, 0);
}

function play(c, i) {
  const { G } = c;
  const S = seq(G.content);
  if (i >= S.length) { finish(c); return; }
  c.openScene({ scene: S[i], cust: null, onEnd: () => play(c, i + 1) });
}

function finish(c) {
  const { G } = c;
  G.game.phase = 'done'; G.game.done = true; G.game.updated = Date.now();
  c.Saves.put(c.store, 'auto', G.game);
  showShelf(c);
}

/** A keepsake drawn in pixels: a bottle, coloured by what they drink (module ending.keepsakeColours). */
function drawBottle(canvas, item, colours = {}) {
  const g = canvas.getContext('2d');
  const k = Math.floor(canvas.width / 16);
  const R = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x * k, y * k, w * k, h * k); };
  g.clearRect(0, 0, canvas.width, canvas.height);
  const glass = colours[item] || '#3f7a4a';
  R(6, 2, 4, 3, '#15121d'); R(7, 1, 2, 2, '#c4432f');
  R(5, 5, 6, 2, '#15121d'); R(4, 7, 8, 14, '#15121d');
  R(6, 5, 4, 2, glass); R(5, 7, 6, 13, glass);
  R(6, 9, 4, 6, '#f1e6cc'); R(7, 10, 2, 4, '#c4432f');
  R(5, 8, 1, 10, 'rgba(255,255,255,0.25)');
  R(3, 21, 10, 1, '#15121d');
}

export function showShelf(c, behind = false) {
  const { G, t, tx, esc, money, personName } = c;
  const C = G.content, game = G.game;
  const sum = endingSummary(C, game);
  const size = Math.max(shelfSize(game, C), sum.arcs.length);
  const slots = sum.arcs.map((a) => {
    const f = C.postcards?.[a.who] || {};
    const has = !!a.bottle;
    const label = has ? tx(bottleLabel(C, a.who)) : t('end.noBottle');
    return `<button class="slot ${has ? 'bottle' : 'card'} o-${a.outcome}" data-act="endCard" data-who="${a.who}">
      ${has ? `<canvas class="px bottle" width="64" height="96" data-item="${esc(C.bottles?.[a.who]?.item || C.people[a.who].drink || C.M.service.fallbackDrink || '')}"></canvas>` : '<span class="pc" aria-hidden="true">✉</span>'}
      <span class="tagname">${esc(personName(a.who))}${C.arcs[a.who].partnerId ? ' & ' + esc(personName(C.arcs[a.who].partnerId)) : ''}</span>
      <small>${esc(c.plain(label))}</small><small class="oc">${t('end.outcome.' + a.outcome)}</small></button>`;
  }).join('') + Array.from({ length: Math.max(0, size - sum.arcs.length) }, () => '<div class="slot empty"></div>').join('');
  const lease = game.lease || sum.lease;
  const choice = C.M.ending.choiceFlag ? game.flags?.[C.M.ending.choiceFlag] : null;
  const epi = behind ? '' : `<div class="epi">${lease ? `<p>${t('end.lease.' + lease)}</p>` : ''}${choice ? `<p>${t('end.choice.' + choice)}</p>` : ''}
    <p class="muted">${t('end.sums', { money: money(game.money), nights: (game.history || []).length, notes: game.notes.length, bottles: (game.shelf || []).length })}</p></div>`;
  c.setHTML(document.querySelector('#end'), `<div class="ledger end-card">
    <div class="kicker">${t('end.kicker')}</div><h1>${t('end.title')}</h1><p class="muted">${t('end.help')}</p>
    <div class="shelf" role="list">${slots}</div>${epi}
    ${behind ? '' : `<div class="row end"><button class="btn" data-act="toTitle">${t('led.toTitle')}</button><button class="btn primary" data-act="again">${t('end.again')}</button></div>`}</div>`);
  c.show('end');
  for (const cv of document.querySelectorAll('#end canvas.bottle')) drawBottle(cv, cv.dataset.item, C.M.ending.keepsakeColours);
}

function bottleLabel(C, who) {
  const b = C.bottles?.[who];
  return b?.label || C.people[who].name;
}

export function postcard(c, o) {
  const { G, t, tx, esc, personName } = c;
  const C = G.content, game = G.game;
  const who = o.who;
  const out = outcomeOf(C, game, who);
  const text = C.postcards?.[who]?.[out];
  const beats = beatsDone(C, game, who).map((b) => `<li><b>${esc(c.plain(tx(b.title)))}</b> <small>${c.rich(tx(b.summary))}</small></li>`).join('');
  setTimeout(() => c.paintPortraits(document.querySelector('#overlay')), 0);
  return `<div class="card-box postcard">${'<button class="btn dark x" data-act="closeOverlay" aria-label="✕">✕</button>'}
    <div class="person-head">${c.portraitCanvas(who, 96)}<div><h2>${esc(personName(who))}</h2><p class="muted">${t('end.outcome.' + out)} · ${t('card.stage', { stage: stageOf(C, game, who) })}</p></div></div>
    ${text ? `<blockquote class="pcard">${c.rich(tx(text))}</blockquote>` : ''}
    <div class="lbl">${t('reg.story')}</div><ol class="beats">${beats || `<li>${t('card.noneYet')}</li>`}</ol></div>`;
}

export function click(c, d) {
  const { G } = c;
  if (d.act === 'endCard') { G.overlays.push({ kind: 'postcard', who: d.who }); c.renderOverlay(); }
}
