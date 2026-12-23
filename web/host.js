// OpenIzakaya: the web host. Loads a module, draws the bar, and turns taps into rules actions
// (../engine/rules.js). Everything the player reads comes from the module (ui.json for the
// interface, scenes/ for the story), with the engine's own interface words (../lang/ui.json) for
// whatever the module leaves out; this file only arranges it.
//
//   <script type="module">import { boot } from './vendor/openizakaya/web/host.js'; boot({ base: './' });</script>

import { loadModule, makeContent } from '../engine/content.js';
import { newGame, startNight, tick, act, guide, seatHints, clockLabel, closeNight, careCheck,
  availableQuestions, availableGestures, canOfferShime, canClose, waitAhead, quiet, joinable, billTotal,
  stageOf, shelfSize, dishOk, tonightsDishes, stationSlots, arcOwner } from '../engine/rules.js';
import { nightFor, nightInfo, envOf, nightsIn, weekOfNight } from '../engine/season.js';
import { playNight } from '../engine/autoplay.js';
import { Runner } from '../engine/story.js';
import { savesFor } from '../engine/save.js';
import { settingsFor } from '../engine/settings.js';
import * as Sunday from './market.js';
import * as Ending from './ending.js';
import { Art, pakBase } from './art.js';
import { BarScene } from './scene.js';
import { TILE as TILE_PX } from './art.js';
import { Sound } from './audio.js';

let Saves = null, Set_ = null;
let SCENE_W = 0, SCENE_H = 0;
const seatX = (s) => G.scene.seatPos(s).x;
const seatY = (s) => G.scene.seatPos(s).y;
const stationCol = (st) => G.scene.stationCol(st);

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = (() => { try { const k = '__oiz'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return localStorage; } catch { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; } })();

const G = {
  raw: null, content: null, settings: null, game: null, N: null, art: new Art(), sound: new Sound(), scene: null,
  screen: 'loading', overlays: [], sceneQueue: [], tipQueue: [], barks: [], toasts: [], glossed: new Set(),
  dirty: true, lastSig: '', tab: 'orders', pan: 0, panTarget: null, lastFrame: 0, ledger: null, k: 3, newNotes: new Set(),
  // ?clock=0.3 (real seconds per game minute) speeds the night up for automated play-throughs
  clockOverride: Number(new URLSearchParams(location.search).get('clock')) || 0,
};
const HOOK = { G };
window.__openizakaya = HOOK;

// ---------------------------------------------------------------- words

const L = () => G.settings.lang;
function uiEntry(key) { return G.raw.ui[key] || (G.defaultUi && G.defaultUi[key]) || null; }
function t(key, p = {}) {
  const e = uiEntry(key);
  const s = e ? e[L()] ?? e[G.M.languages[0]] ?? e.en ?? '' : key;
  return s.replace(/\{(\w+)\}/g, (_, k) => fmt(k, p));
}
/** Replaces an element's HTML only when it changed, so a button under a finger is not swapped out mid-tap. */
function setHTML(el, html) { if (el && el.__html !== html) { el.innerHTML = html; el.__html = html; } }
/** For many small marks over the bar: keeps every mark whose HTML is unchanged and replaces only the
 *  ones that changed, so a cooking timer ticking on one seat never swaps the button on another. */
function setMarks(el, parts) {
  if (!el) return;
  const want = new Map();
  for (const h of parts) want.set(h, (want.get(h) || 0) + 1);
  for (const n of [...el.children]) { const k = want.get(n.__h) || 0; if (k > 0) want.set(n.__h, k - 1); else n.remove(); }
  for (const [h, k] of want) for (let i = 0; i < k; i++) { const tpl = document.createElement('template'); tpl.innerHTML = h; const n = tpl.content.firstElementChild; if (n) { n.__h = h; el.appendChild(n); } }
}
const tx = (o) => (o ? o[L()] ?? o[G.M.languages[0]] ?? '' : '');
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
function personName(who) { const p = G.content.people[who]; return p ? tx(p.name) : who; }
function personRef(who) { const p = G.content.people[who]; return p ? tx(p.ref) || tx(p.name) : who; }
function fmt(k, p) {
  const v = p[k] !== undefined ? p[k] : p[k.toLowerCase()];
  const lower = k.toLowerCase();
  if (['who', 'other', 'a', 'b'].includes(lower) && typeof v === 'string' && G.content.people[v]) {
    const r = personRef(v);
    return k[0] === k[0].toUpperCase() ? cap(r) : r;
  }
  if (k === 'toOther' || k === 'fromOther') {
    const who = p.other; const pp = G.content.people[who];
    const forms = pp && pp[k === 'toOther' ? 'refTo' : 'refFrom'];
    if (forms) return tx(forms);
    return (L() === 'it' ? (k === 'toOther' ? 'a ' : 'da ') : '') + personRef(who);
  }
  if (k === 'item') return itemName(v);
  if (k === 'topic' || k === 'topics') return [].concat(v).map((x) => t('topic.' + x)).join(', ');
  if (k === 'subject') return tx(G.content.subjects[v]);
  if (k === 'stage') return t('stage.' + v);
  if (k === 'day') return t('day.' + v);
  // words every module has, for the engine's default interface text
  if (v === undefined && lower === 'host') { const r = personName(G.M.people.host); return k[0] === 'H' ? cap(r) : r; }
  if (v === undefined && lower === 'venue') { const r = tx(G.M.venueName || G.M.title); return k[0] === 'V' ? cap(r) : r; }
  if (v === undefined && lower === 'cover') return tx(G.content.menu.cover.name);
  if (v === undefined && lower === 'closing') return G.M.closing.item ? itemName(G.M.closing.item) : '';
  if (v === undefined && lower === 'nights') return String(nightsIn(G.content));
  if (v === undefined && lower === 'cur') return G.M.money.symbol;
  if (v === undefined || v === null) return '';
  return String(v);
}
function itemName(id) { const it = G.content.items.get(id); return it ? tx(it.name) : id; }
function kanaOf(id) { const it = G.content.items.get(id); const g = it && it.term && G.content.glossary[it.term]; return g ? g.kana : ''; }
/** A service option's label: its glossary word (kana and romaji) or its own name, and its degrees if it has them. */
function tempLabel(id) {
  const g = G.content.glossary[id]; const T = G.content.options.find((x) => x.id === id);
  if (!T) return id;
  const deg = T.deg !== undefined ? ` · ${T.deg}°` : '';
  return g ? `${g.kana ? g.kana + ' ' : ''}${g.romaji}${deg}` : `${tx(T.name) || id}${deg}`;
}
/** Short: the romaji or the name. */
function tempShort(id) { const g = G.content.glossary[id]; const T = G.content.options.find((x) => x.id === id); return g ? g.romaji : (T ? tx(T.name) || id : id); }
function money(n) { const v = Math.round(n * 100) / 100; const d = Number.isInteger(v) ? 0 : (G.M.money.decimals ?? 2); return v.toLocaleString(G.M.money.locales?.[L()] || L(), { minimumFractionDigits: d, maximumFractionDigits: d }); }
const cur = () => G.M.money.symbol;

/** Story text with glossary words: [[id]] or [[id|shown form]]. The first time a word appears each
 *  night it gets its gloss beside it (setting glossInline); it is always a button to the glossary. */
function rich(text, consume = false) {
  const parts = String(text).split(/(\[\[[^\]]+\]\])/);
  return parts.map((part) => {
    const m = part.match(/^\[\[([^|\]]+)(?:\|([^\]]+))?\]\]$/);
    if (!m) return esc(part);
    const g = G.content.glossary[m[1]];
    if (!g) return esc(m[2] || m[1]);
    const shown = m[2] || g.romaji;
    let gloss = '';
    if (consume && G.settings.glossInline && !G.glossed.has(m[1])) { G.glossed.add(m[1]); gloss = ` <span class="gloss">(${esc(g[L()])})</span>`; }
    return `<button class="term" data-act="term" data-term="${esc(m[1])}">${esc(shown)}</button>${gloss}`;
  }).join('');
}
const plain = (text) => String(text).replace(/\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/g, (_, id, f) => f || G.content.glossary[id]?.romaji || id);

// ---------------------------------------------------------------- boot

// The game loads about 140 small data files at boot; a static host can answer one of them with a
// passing 503 (GitHub Pages does right after a deploy), so a failed fetch is retried a few times
// with a short, growing pause before the boot gives up.
async function getJSON(path, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(path);
      if (r.ok) return r.json();
      if (i >= tries || (r.status < 500 && r.status !== 429)) throw new Error(`${path}: ${r.status}`);
    } catch (e) {
      if (i >= tries || /: [1-4]\d\d$/.test(e.message)) throw e;
    }
    await new Promise((res) => setTimeout(res, 300 * i * i));
  }
}

/** Starts the page. opts.base: where the module is (its module.json), relative to the page;
 *  opts.hooks: the module's code (its hooks.js, imported by the page). */
export async function boot(opts = {}) {
  const base = opts.base ?? './';
  G.raw = await loadModule((p) => getJSON(base + p), opts.hooks || null);
  G.defaultUi = await getJSON(new URL('../lang/ui.json', import.meta.url).href).catch(() => ({}));
  G.content = makeContent(G.raw);
  G.M = G.content.M;
  if (G.M.web.hook) window[G.M.web.hook] = HOOK;
  Saves = savesFor(G.content);
  Set_ = settingsFor(G.content);
  G.settings = Set_.loadSettings(store, { lang: navigator.language, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches });
  document.title = tx(G.M.title) || document.title;
  applySettings();
  G.scene = new BarScene($('#bar'), G.art, G.content);
  SCENE_W = G.scene.W; SCENE_H = G.scene.H;
  G.sound.configure(G.M.web.music || {});
  await G.art.load(pakBase(globalThis.location, globalThis.document, G.M.web.pakMeta), G.M.web.pak);
  document.body.dataset.art = G.art.source;
  showTitle();
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => { layout(); G.dirty = true; });
  requestAnimationFrame(loop);
  document.body.dataset.ready = '1';
}

function applySettings() {
  const s = G.settings;
  document.documentElement.lang = s.lang;
  document.body.classList.toggle('large', s.textSize === 'large');
  document.body.classList.toggle('reduced', !!s.reducedMotion);
  document.body.dataset.speed = s.textSpeed;
  if (G.N) G.N.rules = { ...G.N.rules, ...Set_.rulesOf(s), ...(G.N.night.rules || {}) };
  G.sound.apply(s);
  G.dirty = true;
}

// ---------------------------------------------------------------- screens

function show(id) {
  for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== id;
  G.screen = id;
  G.dirty = true;
}

function autosave() { return Saves.load(store, 'auto'); }

function showTitle() {
  G.N = null; G.overlays = []; G.sceneQueue = []; G.tipQueue = [];
  const a = autosave();
  const el = $('#title');
  const g = a.ok ? a.game : null;
  const label = !g ? '' : g.done || g.phase === 'done' ? t('title.continueDone') : g.phase === 'ending' ? t('title.continueEnding')
    : g.phase === 'sunday' ? t('title.continueSunday', { w: weekOfNight(G.content, g.night - 1) }) : t('title.continue2', { n: g.night, of: nightsIn(G.content), day: dayOf(g.night) });
  const cont = g ? `<button class="btn primary" data-act="continue">${label}</button>` : '';
  el.innerHTML = `
    <div class="title-art" aria-hidden="true"><canvas id="title-bar" class="px"></canvas><div class="tint"></div>${G.M.sign ? `<div class="lantern">${esc(G.M.sign)}</div>` : ''}</div>
    <div class="title-wrap">
      <h1 class="logo">${esc(tx(G.M.title))}</h1>
      <p class="title-sub">${t('title.sub')}</p>
      <p class="title-goal">${t('title.goal')}</p>
      <div class="menu-col">
        ${cont}
        <button class="btn ${a.ok ? '' : 'primary'}" data-act="new">${t('title.new')}</button>
        <div class="row">
          <button class="btn small" data-act="open" data-what="help">${t('title.help')}</button>
          <button class="btn small" data-act="open" data-what="saves">${t('title.load')}</button>
          <button class="btn small" data-act="open" data-what="settings">${t('title.settings')}</button>
          <button class="btn small" data-act="open" data-what="glossary">${t('title.glossary')}</button>
          <button class="btn small" data-act="lang">${t('title.lang')}</button>
          <button class="btn small" data-act="open" data-what="credits">${t('title.credits')}</button>
        </div>
      </div>
      <p class="title-note">${t('title.year')}${G.art.source === 'standin' ? ' ' + t('title.standin') : ''}</p>
    </div>`;
  show('title');
  drawTitle();
  G.sound.wantBoth(false, true);
  renderOverlay();
}

/** The title's backdrop: the empty bar, the host behind the counter, the door in the rain. */
function drawTitle(dt = 0) {
  const c = $('#title-bar'); if (!c) return;
  if (!G.titleScene || G.titleScene.canvas !== c) { G.titleScene = new BarScene(c, G.art, G.content); }
  const k = window.innerWidth >= 820 ? 2 : 1;
  if (G.titleScene.k !== k || c.width !== SCENE_W * k) G.titleScene.setScale(k);
  G.titleScene.update(dt, G.settings.reducedMotion);
  G.titleScene.draw(null, G.content, { rain: true, reduced: G.settings.reducedMotion, emi: hostPerson() });
}

const hostPerson = () => G.content.people[G.M.people.host] || { name: {}, standin: {} };
const firstSeason = () => Object.keys(G.content.season?.seasons || { autumn: 1 })[0];

function startGame(game) {
  G.game = game;
  G.game.settings = { ...(G.game.settings || {}), spoilage: !!G.settings.spoilage };
  if (game.done || game.phase === 'done') { Ending.showShelf(ctx()); return; }
  if (game.phase === 'sunday') { Sunday.start(ctx()); return; }
  if (game.phase === 'ending') { Ending.start(ctx()); return; }
  G.night = nightFor(G.content, game);
  G.N = startNight(G.content, game, Set_.rulesOf(G.settings), G.night);
  G.glossed = new Set(); G.barks = []; G.sceneQueue = []; G.tipQueue = []; G.overlays = []; G.newNotes = new Set();
  G.scene.actors.clear(); G.pan = 0; G.tab = 'orders';
  show('game');
  layout();
  G.overlays.push({ kind: 'nightCard' });
  G.sound.wantBoth(true, ['rain', 'storm'].includes(G.N.night.weather));
  G.sound.season(G.N.night.season || firstSeason());
  renderGame(true); renderOverlay();
}

// ---------------------------------------------------------------- layout and the scene

function layout() {
  if (G.screen !== 'game') return;
  const w = window.innerWidth, h = window.innerHeight;
  const wide = w >= 900;
  document.body.classList.toggle('wide', wide);
  document.body.classList.toggle('narrow', !wide);
  G.k = w >= 1180 && h >= 740 ? 3 : 2;
  G.scene.setScale(G.k);
  const stage = $('#stage');
  const vw = Math.min(SCENE_W * G.k, stage.clientWidth || w);
  G.viewW = vw;
  G.maxPan = Math.max(0, SCENE_W * G.k - vw);
  $('#pan').style.width = SCENE_W * G.k + 'px';
  stage.style.height = Math.ceil(SCENE_H * G.k) + 'px';
  setPan(G.pan);
}

function setPan(px) {
  G.pan = Math.max(0, Math.min(G.maxPan || 0, px));
  const el = $('#pan'); if (el) el.style.transform = `translateX(${-G.pan}px)`;
  const l = $('#pan-l'), r = $('#pan-r');
  if (l) l.hidden = G.pan <= 0;
  if (r) r.hidden = G.pan >= (G.maxPan || 0) - 1;
}

/** Slides the counter (phone) so a seat or the door is in view. */
function panTo(xSource) {
  if (!G.maxPan) return;
  const x = xSource * G.k;
  if (x - G.pan > 40 && x - G.pan < G.viewW - 40) return;
  setPan(x - G.viewW / 2);
}

function loop(ts) {
  const dt = Math.min(0.1, (ts - (G.lastFrame || ts)) / 1000);
  G.lastFrame = ts;
  if (G.screen === 'title' && !G.settings.reducedMotion) drawTitle(dt);
  if (G.screen === 'game' && G.N) {
    const N = G.N;
    const paused = G.overlays.length > 0 || G.sceneQueue.length > 0 || G.tipQueue.length > 0;
    if (!paused && N.phase !== 'closed') tick(N, G.content, dt / (G.clockOverride || Set_.secondsPerMinute(G.settings)));
    drain();
    G.scene.sync(N, G.content);
    G.sound.layers(N.order.filter((id) => N.custs[id].seat && !['gone', 'leaving', 'door', 'seating'].includes(N.custs[id].state)).length);
    G.scene.update(dt, G.settings.reducedMotion);
    G.scene.draw(N, G.content, { rain: ['rain', 'storm'].includes(N.night.weather), snow: N.night.weather === 'snow', reduced: G.settings.reducedMotion, emi: hostPerson(), closed: N.phase === 'closed', upgrades: N.game.upgrades || [] });
    const now = performance.now();
    const before = G.barks.length;
    G.barks = G.barks.filter((b) => b.until > now);
    if (G.barks.length !== before) G.dirty = true;
    renderGame();
    renderEdges();
    if (!G.overlays.length) nextOverlay();
  }
  requestAnimationFrame(loop);
}

/** Takes what the rules said (N.feed) and turns it into scenes, tips, sounds and lines. */
function drain() {
  const N = G.N;
  while (N.feed.length) {
    const e = N.feed.shift();
    G.dirty = true;
    switch (e.type) {
      case 'scene': G.sceneQueue.push(e); break;
      case 'tip': if (G.settings.tips) G.tipQueue.push(e.key); break;
      case 'bark': case 'served':
        if (e.line) G.barks.push({ id: e.id, text: plain(tx(e.line)), until: performance.now() + 4500 });
        if (e.type === 'served') G.sound.play('cup');
        break;
      case 'ready': G.sound.play('ready'); break;
      case 'paid': G.sound.play('coin'); break;
      case 'note': G.sound.play('note'); G.newNotes.add(e.note); break;
      case 'arrive': G.sound.play('door'); break;
      case 'joined': G.sound.play('note'); break;
      case 'lastOrders': toast(t('tip.lastOrders.t')); break;
      case 'beat': { const b = G.content.beats.get(e.beat); if (b) toast(t('toast.beat', { who: b.who, title: plain(tx(b.title)) })); break; }
      case 'gift': toast(t('toast.gift', { item: e.item })); break;
      default: break;
    }
  }
}

function nextOverlay() {
  if (G.sceneQueue.length) {
    const e = G.sceneQueue.shift();
    openScene(e);
  } else if (G.tipQueue.length) {
    const key = G.tipQueue.shift();
    G.overlays.push({ kind: 'tip', key });
    renderOverlay();
  }
}

// ---------------------------------------------------------------- the game screen

function sigOf() {
  const N = G.N;
  const cs = N.order.map((id) => { const c = N.custs[id]; return `${c.state}${c.seat}${c.round}${Math.ceil(c.patience * 2)}${c.shimeDone ? 's' : ''}`; }).join(',');
  const ks = N.tickets.map((k) => `${k.state}${k.cold ? 'c' : ''}${k.readyAt ? Math.ceil(k.readyAt - N.clock) : ''}`).join(',');
  const os = N.overheard.map((o) => o.state).join(',');
  return [Math.floor(N.clock), N.phase, N.attention, cs, ks, os, N.game.notes.length, N.game.joins.length, N.game.used.length, G.barks.length,
    G.tab, L(), G.k, G.overlays.map((o) => o.kind).join(), G.sceneQueue.length, JSON.stringify(G.settings)].join('|');
}

function renderGame(force = false) {
  if (G.screen !== 'game' || !G.N) return;
  const sig = sigOf();
  if (!force && !G.dirty && sig === G.lastSig) return;
  G.dirty = false; G.lastSig = sig;
  const N = G.N, C = G.content;
  const gd = G.overlays.length || G.sceneQueue.length ? null : guide(N, C);
  G.currentGuide = gd;
  if (gd && gd.key === 'guide.shime' && G.settings.tips) { if (!N.game.tipsSeen.includes('shime')) { N.game.tipsSeen.push('shime'); G.tipQueue.push('shime'); } }
  renderTop(gd);
  renderMarks(gd);
  renderPanels(gd);
  highlight(gd);
}

function patiencePips(c) {
  if (!G.N.rules.patience) return '';
  const n = Math.ceil(c.patience), max = c.maxPatience;
  return `<span class="pips" title="${esc(t('legend.patience'))}">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? '' : 'off'}"></i>`).join('')}</span>`;
}

function renderTop(gd) {
  const N = G.N, C = G.content;
  const prog = Math.max(0, Math.min(100, (N.clock / C.clock.close) * 100));
  const tonight = N.takings.reduce((s, x) => s + x.price, 0);
  const att = N.rules.attentionLimit
    ? `<span class="att" title="${esc(t('top.attentionHelp', { n: N.attention }))}"><span class="lbl-att">${t('top.attention')}</span><span class="lbl-att-s">${t('top.attentionShort')}</span> <span class="pips gold">${Array.from({ length: G.M.attention }, (_, i) => `<i class="${i < N.attention ? '' : 'off'}"></i>`).join('')}</span> <small>${N.attention}/${G.M.attention}</small></span>`
    : `<span class="att">${t('top.attentionFree')}</span>`;
  const wait = G.settings.waitButton ? `<button class="btn dark" id="btn-wait" data-act="wait" title="${esc(t('top.waitHelp'))}" ${quiet(N, C) ? '' : 'disabled'}>${t('top.wait')}</button>` : '';
  const weather = t('weather.' + N.night.weather, { deg: N.night.deg });
  setHTML($('#top'), `
    <div class="clockbox">
      <div class="clock">${t('top.nightOf', { day: N.night.day, n: N.n, of: nightsIn(C) })} · <b>${clockLabel(N.clock, C)}</b></div>
      <div class="progress" title="${esc(t('top.hours'))}"><i style="width:${prog}%"></i></div>
      <div class="sub">${t('top.hours')} · ${weather}</div>
    </div>
    <div class="topright">
      <div class="money" title="${esc(t('top.till'))}">${cur()} ${money(N.game.money)} <small>· ${t('top.tonight', { t: money(tonight) })}</small></div>
      ${att}
      ${wait}
      <button class="btn dark" id="btn-notebook" data-act="open" data-what="notebook">${t('top.notebook')}${joinable(N.game, C).length ? ' <span class="dot">!</span>' : ''}</button>
      <button class="btn dark icon" data-act="open" data-what="menu" aria-label="${esc(t('top.menu'))}">☰</button>
    </div>`);
  const g = $('#guide');
  if (!G.settings.guideLine) { g.hidden = true; return; }
  g.hidden = false;
  const ov = top();
  const text = gd ? t(gd.key, gd.p) : t({ dialog: 'guide.scene', order: 'guide.sheet', nightCard: 'guide.nightCard', tip: 'guide.tip', notebook: 'guide.notebook' }[ov && ov.kind] || (G.sceneQueue.length ? 'guide.scene' : 'guide.overlay'));
  setHTML(g, `<span class="k">${t('guide.now')}</span> ${esc(text)}<div class="goal">${esc(goalText())}</div>`);
}

function bubbleAt(x, y, html, cls = '', act = null, data = {}) {
  const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  const tag = act ? 'button' : 'div';
  return `<${tag} class="bubble ${cls}" style="left:${x}px;top:${y}px"${act ? ` data-act="${act}"` : ''}${attrs}>${html}</${tag}>`;
}

/** The buttons and labels over the bar: seats, needs, what is overheard, the door. */
function renderMarks(gd) {
  const N = G.N, C = G.content, k = G.k;
  const out = [];
  const seating = N.order.map((id) => N.custs[id]).find((c) => c.state === 'seating');
  const hints = seating ? seatHints(N, C, seating.id) : [];
  for (let s = 1; s <= C.venue.seats; s++) {
    const x = (seatX(s) + 16) * k;
    const chipY = (seatY(s) + 31) * k;
    const c = N.custs[N.seats[s]];
    const h = hints.find((z) => z.seat === s);
    if (seating && h) {
      let hint = '';
      if (G.settings.seatHints) {
        const short = G.k < 3;
        hint = h.notes.filter((n) => !(short && n.kind === 'talk')).map((n) => n.kind === 'share' ? `<span class="ok">${esc(short ? '✓ ' + personName(N.custs[n.with].who) : t('hint.share', { other: N.custs[n.with].who, topics: n.topics }))}</span>`
          : n.kind === 'clash' ? `<span class="no">${esc(short ? '✗ ' + personName(N.custs[n.with].who) : t('hint.clash', { other: N.custs[n.with].who, why: tx(n.why) }))}</span>`
            : `<span>${esc(t('hint.' + n.kind))}</span>`).join('');
      }
      out.push(`<button class="seatpick" data-act="seat" data-seat="${s}" style="left:${x}px;top:${chipY - 6 * k}px"><b>${s}</b><span>${t('bub.seatHere')}</span>${hint ? `<small>${hint}</small>` : ''}</button>`);
      continue;
    }
    out.push(`<button class="chip${c ? '' : ' free'}" data-act="${c ? 'card' : 'noop'}" ${c ? `data-id="${c.id}"` : ''} style="left:${x}px;top:${chipY}px" aria-label="${s}">${s}</button>`);
    if (c && G.k >= 3) out.push(`<div class="name" style="left:${x}px;top:${chipY + 32}px">${esc(personName(c.who))}</div>`);
    if (!c) continue;
    const need = needOf(c);
    const by = (seatY(s) - 2) * k;
    if (need) out.push(bubbleAt(x, by, need.html, need.cls, need.act, { id: c.id, ...(need.data || {}) }));
    const b = G.barks.filter((z) => z.id === c.id).pop();
    if (b && (G.k >= 3 || b === G.barks[G.barks.length - 1])) out.push(`<div class="bark" style="left:${x}px;top:${by - (need ? 64 : 4)}px">${esc(b.text)}</div>`);
  }
  // the door
  // one greet bubble at the door, for whoever came in first; the others wait behind them
  const atDoor = N.order.map((id) => N.custs[id]).filter((c) => c.state === 'door');
  const D = G.scene.door;
  if (atDoor.length) out.push(bubbleAt(D.bx * k, D.by * k, t('bub.greet') + (atDoor.length > 1 ? ` <small>${t('bub.more', { n: atDoor.length - 1 })}</small>` : ''), 'ready door', 'greet', { id: atDoor[0].id }));
  for (const c of N.order.map((id) => N.custs[id])) {
    if (c.state === 'seating' && !hints.length) out.push(bubbleAt(D.bx * k, D.by * k, '…', 'door'));
    const b = (c.state === 'door' || c.state === 'seating' || c.state === 'leaving') && G.barks.filter((z) => z.id === c.id).pop();
    if (b) out.push(`<div class="bark door" style="left:${(D.bx - 20) * k}px;top:${D.by * k - 44}px">${esc(b.text)}</div>`);
  }
  if (canClose(N, C)) out.push(bubbleAt((D.bx + 4) * k, (D.by - 4) * k, t('bub.noren'), 'ready door', 'close'));
  // what is overheard (on a sliding phone counter it goes in a strip under the bar, always in view)
  const strip = [];
  for (const o of N.overheard.filter((z) => z.state === 'open')) {
    const a = N.custs[o.a], b = N.custs[o.b];
    const s = C.scenes.get(o.conv);
    const x = Math.max(8, Math.min((SCENE_W * k) - 300, ((seatX(a.seat) + seatX(b.seat)) / 2 + 16) * k - 150));
    const cost = !N.rules.attentionLimit ? t('bub.overheardFree') : N.attention > 0 ? t('bub.overheardCost', { left: N.attention }) : t('bub.noAttention');
    const inner = `<span class="who">${t('bub.overheard', { a: a.seat, b: b.seat })}</span>${esc(tx(s.teaser))}<span class="cost">${cost}</span>`;
    const dis = N.rules.attentionLimit && N.attention <= 0 ? 'disabled' : '';
    if (G.maxPan) strip.push(`<button class="over" data-act="listen" data-conv="${o.conv}" ${dis}>${inner}</button>`);
    else out.push(`<button class="over" data-act="listen" data-conv="${o.conv}" style="left:${x}px;top:${(Math.max(seatY(a.seat), seatY(b.seat)) + 40) * k}px" ${dis}>${inner}</button>`);
  }
  setMarks($('#overstrip'), strip);
  for (const c of N.order.map((id) => N.custs[id]).filter((z) => z.state === 'out')) {
    out.push(bubbleAt(seatX(c.seat) * k + 16 * k, (seatY(c.seat) - 2) * k, t('bub.out'), 'quiet'));
  }
  setMarks($('#marks'), out);
  // legend (one line under the bar)
  setHTML($('#legend'), `${N.rules.patience ? `<span class="pips"><i></i><i></i><i></i></span> ${t('legend.patience')}` : t('legend.patienceOff')} · ${t('legend.seat')} · ${t('legend.emi')}${G.maxPan ? ' · ' + t('legend.arrows') : ''}`);
  // phone: point at what needs doing
  if (G.settings.autoPan && gd && gd.target && G.maxPan) {
    const key = JSON.stringify(gd.target);
    if (key !== G.panTarget) {
      G.panTarget = key;
      const tg = gd.target;
      if (tg.kind === 'seat') panTo(seatX(tg.seat) + 16);
      else if (tg.kind === 'door' || tg.kind === 'noren') panTo(G.scene.door.x + 12);
      else if (tg.kind === 'overheard') { const o = N.overheard.find((z) => z.conv === tg.conv); if (o) panTo(seatX(N.custs[o.a].seat) + 32); }
    }
  }
  // off-screen needs: a dot on the arrow
  const off = (side) => N.order.map((id) => N.custs[id]).some((c) => c.seat && needOf(c) && needOf(c).act && (side < 0 ? (seatX(c.seat) + 16) * k < G.pan : (seatX(c.seat) + 16) * k > G.pan + G.viewW));
  $('#pan-l').classList.toggle('alert', !!G.maxPan && (off(-1) || N.order.some((id) => N.custs[id].state === 'door') && G.pan > 20));
  $('#pan-r').classList.toggle('alert', !!G.maxPan && off(1));
}

/** Phones: the counter slides, so someone walking in, out or along it off-screen gets a marker at
 *  that edge ("◀ Hedwig · to seat 3"); tapping it slides the counter there. */
function renderEdges() {
  const el = $('#edges');
  if (!el) return;
  if (!G.maxPan || !G.N) { setHTML(el, ''); return; }
  const N = G.N, k = G.k;
  const out = { l: [], r: [] };
  for (const a of G.scene.actors.values()) {
    if (a.hidden || a.x <= -TILE_PX + 1) continue;
    const x = (a.x + 16) * k;
    const side = x < G.pan + 8 ? 'l' : x > G.pan + G.viewW - 8 ? 'r' : null;
    if (!side) continue;
    const c = N.custs[a.id];
    if (!c) continue;
    const what = c.state === 'door' ? t('edge.door') : c.state === 'leaving' ? t('edge.leaving') : a.moving && c.seat ? t('edge.toSeat', { seat: c.seat }) : a.moving ? t('edge.walking') : null;
    if (!what) continue;
    out[side].push(`<button class="edge ${side}" data-act="panEdge" data-x="${Math.round(a.x + 16)}">${side === 'l' ? '◀ ' : ''}${esc(personName(c.who))} · ${esc(what)}${side === 'r' ? ' ▶' : ''}</button>`);
  }
  setHTML(el, `<div class="col l">${out.l.slice(0, 3).join('')}</div><div class="col r">${out.r.slice(0, 3).join('')}</div>`);
}

/** The one thing a seated customer needs now, as a bubble. */
function needOf(c) {
  const N = G.N, C = G.content;
  const ready = N.tickets.filter((k) => k.cust === c.id && k.state === 'ready');
  if (ready.length) return { html: t('bub.ready'), cls: 'ready', act: 'serve', long: `${t('bub.ready')} · ${esc(ready.map((k) => itemName(k.item)).join(', '))}` };
  if (c.state === 'bill') return { html: `${t('bub.bill')} ${patiencePips(c)}`, cls: 'ready', act: 'settle' };
  if (c.state === 'order') return { html: `${t('bub.order')} ${patiencePips(c)}`, cls: 'ready', act: 'order' };
  const q = availableQuestions(N, C).find((x) => x.cust === c.id);
  if (q) return { html: t('bub.ask'), cls: 'ready ask', act: 'ask', data: { join: q.join } };
  const g = availableGestures(N, C).find((x) => x.cust === c.id);
  if (g) { const j = C.joins.find((x) => x.id === g.join); return { html: t('bub.gesture', { item: j.item }), cls: 'ready ask', act: 'gesture', data: { join: g.join } }; }
  if (N.n >= G.M.tutorial.joinsFrom && canOfferShime(N, C, c) && c.arrival.shime) return { html: t('bub.shime'), cls: 'ready ask', act: 'shime' };
  const cooking = N.tickets.filter((k) => k.cust === c.id && (k.state === 'cooking' || k.state === 'queued'));
  if (cooking.length) {
    const left = Math.max(...cooking.map((k) => (k.readyAt ? Math.ceil(k.readyAt - N.clock) : (k.minutes || 1) + 1)));
    return { html: `${t('bub.cooking', { mins: left })} ${patiencePips(c)}`, cls: 'small', act: 'card', long: `${esc(cooking.map((k) => itemName(k.item)).join(', '))} · ${t('kit.mins', { mins: left })}` };
  }
  if (c.state === 'settling') return { html: esc(t('st.settling')), cls: 'small' };
  return null;
}

function slip(c) {
  const N = G.N;
  const need = needOf(c);
  const st = c.state === 'waiting' ? `${t('st.waiting')}: ${N.tickets.filter((k) => k.cust === c.id && k.state !== 'served').map((k) => itemName(k.item)).join(', ')}` : t('st.' + c.state);
  const btn = need && need.act && need.act !== 'card' ? `<button class="btn ${need.cls.includes('ready') ? 'red' : ''}" data-act="${need.act}" data-id="${c.id}" ${need.data ? Object.entries(need.data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ') : ''}>${need.long || need.html}</button>` : '';
  const door = c.state === 'door' ? `<button class="btn red" data-act="greet" data-id="${c.id}">${t('bub.greet')}</button>` : '';
  return `<div class="slip"><div class="no">${c.seat || '·'}</div><div class="t"><button class="link" data-act="card" data-id="${c.id}">${esc(personName(c.who))}</button><small>${esc(st)} ${c.state === 'waiting' ? patiencePips(c) : ''}</small></div>${door || btn}</div>`;
}

function renderPanels(gd) {
  const N = G.N, C = G.content;
  const cs = N.order.map((id) => N.custs[id]).filter((c) => c.state !== 'gone');
  const orders = `<h3>${t('panel.orders')} <small>${t('panel.ordersSub', { n: cs.filter((c) => c.seat).length })}</small></h3>
    ${cs.length ? cs.map(slip).join('') : `<p class="empty">${t('panel.noOne')}</p>`}`;
  // kitchen
  const st = [...C.stations, { id: 'counter', slots: 2, name: counterInfo().name, sub: counterInfo().sub }];
  const stock = N.night.stocked && N.board ? `<div class="station stock"><div class="sh"><span>${t('kit.stock')}</span></div><div class="stocklist">${N.board.map((id) => `<span class="${(N.portions[id] ?? 0) <= 0 ? 'out' : (N.portions[id] ?? 0) <= 3 ? 'low' : ''}">${esc(itemName(id))} <b>${N.portions[id] ?? 0}</b></span>`).join('')}</div></div>` : '';
  const kitchen = `<h3>${t('panel.kitchen')} <small>${t('panel.kitchenSub')}</small></h3>` + stock + st.map((s) => {
    const ks = N.tickets.filter((k) => k.station === s.id && k.state !== 'served');
    const busy = ks.filter((k) => k.state === 'cooking').length;
    const rows = ks.map((k) => {
      const who = N.custs[k.cust];
      const state = k.state === 'ready' ? `<button class="btn red small" data-act="serve" data-id="${who.id}">${t('btn.serve')}</button>`
        : k.state === 'cooking' ? `<span class="tm">${t('kit.mins', { mins: Math.max(1, Math.ceil(k.readyAt - N.clock)) })}</span>` : `<span class="tm">${t('kit.queued')}</span>`;
      const meter = k.state === 'cooking' ? `<div class="meter"><i style="width:${Math.round(100 * (N.clock - k.start) / Math.max(0.1, k.minutes))}%"></i></div>` : '';
      return `<div class="kt ${k.state}${k.cold ? ' cold' : ''}"><span>${esc(kanaOf(k.item))} ${esc(itemName(k.item))}${k.temp ? ' · ' + esc(tempLabel(k.temp)) : ''}<small>${t('kit.for', { who: who.who })} · ${t('card.seat', { seat: who.seat })}</small>${meter}</span>${state}</div>`;
    }).join('');
    const slots = stationSlots(N, C, s.id);
    const counted = !N.night.stocked && C.menu.items.find((it) => it.station === s.id && it.portions && N.portions[it.id] !== undefined);
    const extra = counted ? `<small>${t('kit.portions', { n: N.portions[counted.id], of: counted.portions, item: counted.id })}</small>` : '';
    const off = N.off.has(s.id) ? `<small class="no">${t('kit.off')}</small>` : '';
    return `<div class="station${N.off.has(s.id) ? ' off' : ''}"><div class="sh"><span>${esc(tx(s.name))}</span><span class="tm">${busy ? t('kit.slots', { busy, slots }) : t('kit.free')}</span></div><small>${esc(tx(s.sub))}</small>${off}${extra}${rows}</div>`;
  }).join('');
  // notes
  const mine = [...N.game.notes].reverse();
  const jn = joinable(N.game, C).length;
  const notes = `<h3>${t('panel.notes')} <small>${t('panel.notesSub', { n: N.notesTonight.length })}</small></h3>
    ${mine.length ? mine.slice(0, 5).map((id) => { const n = C.notes.get(id); return `<div class="note${G.newNotes.has(id) ? ' new' : ''}">${rich(tx(n))}<small>${t('nb.subject', { subject: n.subject })}</small></div>`; }).join('') : `<p class="empty">${t('panel.notesEmpty')}</p>`}
    <p class="hint">${t('panel.joinHint')}</p>
    <button class="btn ${jn ? 'red' : ''}" data-act="open" data-what="notebook">${t('panel.openNotebook')}${jn ? ' · ' + t('panel.matches', { n: jn }) : ''}</button>`;
  const ready = N.tickets.filter((k) => k.state === 'ready').length;
  setHTML($('#tabs'), [['orders', `${t('panel.orders')} ${cs.length || ''}`], ['kitchen', `${t('panel.kitchen')}${ready ? ' · ' + t('tab.ready') : ''}`], ['notes', `${t('panel.notesTab')} ${N.game.notes.length || ''}${jn ? ' · ' + t('tab.join') : ''}`]]
    .map(([id, label]) => `<button class="btn${G.tab === id ? ' on' : ''}" data-act="tab" data-tab="${id}">${label}</button>`).join(''));
  setHTML($('#p-orders'), orders); setHTML($('#p-kitchen'), kitchen); setHTML($('#p-notes'), notes);
  for (const id of ['orders', 'kitchen', 'notes']) $('#p-' + id).classList.toggle('on', G.tab === id);
}

function highlight(gd) {
  for (const el of document.querySelectorAll('.hl')) el.classList.remove('hl');
  if (!gd || !G.settings.highlight) return;
  const tg = gd.target;
  let el = null;
  if (tg.kind === 'door') el = $('#marks .bubble.door');
  else if (tg.kind === 'seat') el = $(`#marks .seatpick[data-seat="${tg.seat}"]`) || $(`#marks .bubble[data-id="${CSS.escape(tg.id || '')}"]`);
  else if (tg.kind === 'overheard') el = $(`#marks .over[data-conv="${tg.conv}"]`);
  else if (tg.kind === 'notebook') el = $('#btn-notebook');
  else if (tg.kind === 'wait') el = $('#btn-wait:not([disabled])');
  else if (tg.kind === 'noren') el = $('#marks [data-act="close"]');
  if (el) el.classList.add('hl');
}

// ---------------------------------------------------------------- actions

function onClick(ev) {
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  G.sound.unlock(G.art);
  const d = el.dataset, N = G.N, C = G.content;
  const doAct = (a) => { const r = act(N, C, a); G.dirty = true; drain(); return r; };
  switch (d.act) {
    case 'noop': return;
    case 'new': {
      if (autosave().ok) { G.overlays.push({ kind: 'confirmNew' }); renderOverlay(); return; }
      newRun(); return;
    }
    case 'newYes': G.overlays = []; newRun(); return;
    case 'continue': { const a = autosave(); if (a.ok) startGame(a.game); return; }
    case 'lang': { const ls = G.M.languages; G.settings = { ...G.settings, lang: ls[(ls.indexOf(L()) + 1) % ls.length] }; Set_.saveSettings(store, G.settings); applySettings(); refreshScreen(); return; }
    case 'open': openOverlay(d.what, d); return;
    case 'closeOverlay': G.overlays.pop(); renderOverlay(); G.dirty = true; return;
    case 'tab': G.tab = d.tab; G.dirty = true; return;
    case 'pan': setPan(G.pan + Number(d.dir) * G.viewW * 0.6); G.panTarget = 'manual'; return;
    case 'panEdge': setPan(Number(d.x) * G.k - G.viewW / 2); G.panTarget = 'manual'; return;
    case 'term': G.overlays.push({ kind: 'glossary', focus: d.term }); renderOverlay(); return;
    case 'nightGo': G.overlays.pop(); renderOverlay(); G.dirty = true; return;
    case 'tipOk': G.overlays.pop(); renderOverlay(); G.dirty = true; return;
    case 'greet': { const r = doAct({ type: 'greet', id: d.id }); if (r.ok) { G.sound.play('tap'); G.scene.emiToDoor(); } return; }
    case 'seat': {
      const c = N.order.map((id) => N.custs[id]).find((x) => x.state === 'seating');
      if (c) { const r = doAct({ type: 'seat', id: c.id, seat: Number(d.seat) }); if (r.ok) G.sound.play('tap'); }
      return;
    }
    case 'order': takeOrder(d.id); return;
    case 'serve': { const c = N.custs[d.id]; const r = doAct({ type: 'serve', id: d.id }); if (r.ok) G.scene.emiToSeat(c.seat); return; }
    case 'settle': { const c = N.custs[d.id]; doAct({ type: 'settle', id: d.id }); G.scene.emiToSeat(c.seat); return; }
    case 'listen': { const r = doAct({ type: 'listen', conv: d.conv }); if (!r.ok) toast(t('bub.noAttention')); return; }
    case 'ask': doAct({ type: 'ask', join: d.join }); return;
    case 'gesture': { const r = doAct({ type: 'gesture', id: d.id, join: d.join }); if (r.ok) G.scene.emiTo(stationCol(C.items.get(C.joins.find((j) => j.id === d.join)?.item)?.station) + 1); return; }
    case 'shime': { const r = doAct({ type: 'offerShime', id: d.id }); if (r.ok) G.scene.emiTo(stationCol(C.items.get(G.M.closing.item)?.station) + 1); return; }
    case 'card': G.overlays.push({ kind: 'card', id: d.id }); renderOverlay(); return;
    case 'wait': waitAhead(N, C); G.dirty = true; drain(); return;
    case 'close': if (doAct({ type: 'close' }).ok) endNight(); return;
    case 'join': { const r = doAct({ type: 'join', join: d.join }); if (r.ok) { renderOverlay(); toast(plain(tx(C.joins.find((j) => j.id === d.join)))); } return; }
    case 'dlgNext': dlgNext(); return;
    case 'dlgChoose': dlgChoose(Number(d.i)); return;
    case 'dlgNote': dlgNote(); return;
    case 'sheetTemp': top().temp = d.temp; renderOverlay(); return;
    case 'sheetDish': top().dish = d.dish; renderOverlay(); return;
    case 'sheetCare': top().care = d.care; renderOverlay(); return;
    case 'sheetSend': sendOrder(); return;
    case 'sheetLater': G.overlays.pop(); renderOverlay(); G.dirty = true; return;
    case 'nextNight': startGame(G.game); return;
    case 'finish': startGame(G.game); return;
    case 'quickNight': quickNight(); return;
    case 'toTitle': G.overlays = []; showTitle(); return;
    case 'quit': G.overlays = []; showTitle(); return;
    case 'again': newRun(); return;
    case 'preset': G.settings = Set_.applyPreset(G.settings, d.preset); Set_.saveSettings(store, G.settings); applySettings(); renderOverlay(); return;
    case 'setReset': G.settings = { ...Set_.defaults(), lang: G.settings.lang }; Set_.saveSettings(store, G.settings); applySettings(); renderOverlay(); return;
    case 'saveSlot': { if (!G.game) { toast(t('sv.noGame')); return; } Saves.put(store, d.slot, G.game); toast(t('sv.saved')); renderOverlay(); return; }
    case 'loadSlot': { const r = Saves.load(store, d.slot); if (!r.ok) { toast(t('sv.err.' + r.why)); return; } G.overlays = []; Saves.put(store, 'auto', r.game); startGame(r.game); return; }
    case 'deleteSlot': Saves.remove(store, d.slot); renderOverlay(); return;
    case 'exportSlot': { const g = Saves.readAll(store)[d.slot]; if (g) download(`${G.M.storage}-${d.slot}.json`, Saves.exportText(g)); return; }
    case 'importFile': $('#import-file').click(); return;
    default:
      if (d.act.startsWith('sun')) { Sunday.click(ctx(), d); return; }
      if (d.act.startsWith('end')) { Ending.click(ctx(), d); return; }
      break;
  }
}

/** A quiet night (no story waiting) can run on its own: the guide-following player plays it, and the ledger shows how it went. */
function quickNight() {
  const N = G.N;
  G.overlays = []; G.sceneQueue = []; G.tipQueue = [];
  N.quietRun = true;
  const r = playNight(G.content, N.game, N.rules, { N, keepOpen: true, pick: () => 0 });
  N.phase = 'open';
  endNight();
}

/** What the Sunday and ending modules need from the page. */
function ctx() {
  return { G, t, tx, esc, $, money, cur, itemName, kanaOf, personName, show, setHTML, toast, startGame, openScene, renderOverlay, top,
    portraitCanvas, paintPortraits, iconHTML, paintIcons, store, Saves, showTitle, rich, plain, counterInfo };
}

function onChange(ev) {
  const el = ev.target;
  if (el.id === 'import-file' && el.files && el.files[0]) {
    el.files[0].text().then((text) => {
      const r = Saves.importText(text);
      if (!r.ok) { toast(t('sv.err.' + r.why)); return; }
      Saves.put(store, 'auto', r.game); G.overlays = []; startGame(r.game);
    });
    el.value = '';
    return;
  }
  if (el.dataset.setting) {
    const def = Set_.SETTINGS.find((s) => s.key === el.dataset.setting);
    G.settings = { ...G.settings, [def.key]: def.type === 'bool' ? el.checked : el.value };
    Set_.saveSettings(store, G.settings); applySettings();
    if (def.key === 'lang') refreshScreen();
    renderOverlay();
  }
}

function onKey(ev) {
  if (ev.key === 'Escape' && G.overlays.length) {
    const o = top();
    if (['dialog', 'nightCard', 'tip', 'order'].includes(o.kind)) return;
    G.overlays.pop(); renderOverlay(); G.dirty = true;
  }
  if ((ev.key === 'Enter' || ev.key === ' ') && top()?.kind === 'dialog' && !top().choices) { ev.preventDefault(); dlgNext(); }
}

function refreshScreen() { if (G.screen === 'title') showTitle(); else if (G.screen === 'ledger') renderLedger(); G.dirty = true; renderOverlay(); }

function newRun() {
  const g = newGame(G.content, Date.now());
  startGame(g);
}

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

// ---------------------------------------------------------------- orders

function takeOrder(id) {
  const r = act(G.N, G.content, { type: 'takeOrder', id });
  drain();
  if (!r.ok) return;
  G.scene.emiToSeat(G.N.custs[id].seat);
  if (r.scene) { const e = G.sceneQueue.find((x) => x.scene === r.scene); if (e) e.after = 'order'; return; }
  openSheet(id);
}

function openSheet(id) {
  const c = G.N.custs[id];
  const pend = c.pending;
  G.overlays.push({ kind: 'order', id, temp: pend.temp || null, dish: null, care: null, suggestTemp: pend.temp });
  renderOverlay();
}

function sendOrder() {
  const o = top(), N = G.N, C = G.content, c = N.custs[o.id];
  const needsTemp = c.pending.wants.some((w) => C.items.get(w)?.options);
  if (needsTemp && !o.temp) { toast(t('sheet.needTemp')); return; }
  if (c.pending.choose && !o.dish) { toast(t('sheet.needDish')); return; }
  const care = careCheck(N, C, c);
  if (care && !o.care) { toast(t('sheet.careTitle')); return; }
  const r = act(N, C, { type: 'placeOrder', id: o.id, temp: o.temp, dish: o.dish, swapToTea: o.care === 'tea' ? G.M.respect.careDrink : null });
  if (!r.ok) { toast(r.why); return; }
  G.overlays.pop(); drain(); renderOverlay(); G.dirty = true;
  const first = N.tickets.filter((k) => k.cust === o.id).pop();
  if (first) G.scene.emiTo(stationCol(first.station) + 1);
}

// ---------------------------------------------------------------- scenes (the dialogue box)

function envFor() {
  const N = G.N, game = N ? N.game : G.game;
  const extra = N ? { event: N.night.event || null, weather: N.night.weather, cold: !!N.night.cold, week: N.night.w || 1, season: N.night.season || firstSeason(), night: N.n } : {};
  return { ...envOf(G.content, game, extra),
    present: (who) => !!N && N.order.some((id) => N.custs[id].who === who && !['gone', 'leaving', 'door'].includes(N.custs[id].state)) };
}

function openScene(e) {
  const s = G.content.scenes.get(e.scene);
  if (!s) { if (e.onEnd) e.onEnd(null); return; }
  const runner = new Runner(s, envFor());
  const o = { kind: 'dialog', e, s, runner, step: null, noted: [], lines: [] };
  G.overlays.push(o);
  dlgAdvance(o);
}

function dlgAdvance(o) {
  const st = o.runner.next();
  o.step = st;
  o.choices = st.kind === 'choice' ? st.options : null;
  if (st.kind === 'line') {
    const l = st.line;
    o.html = rich(tx(l), true);
    o.prev = { who: l.who, html: o.html };
    o.lineNoted = false;
    if (l.note) {
      if (G.settings.autoNotes) { o.noted.push(l.note); G.sound.play('note'); o.lineNoted = true; }
    }
  }
  if (st.kind === 'end') { dlgEnd(o); return; }
  renderOverlay();
}

function dlgNext() { const o = top(); if (!o || o.kind !== 'dialog' || o.choices) return; dlgAdvance(o); }
function dlgChoose(i) { const o = top(); if (!o || !o.choices) return; o.runner.choose(o.choices[i]); G.sound.play('tap'); dlgAdvance(o); }
function dlgNote() { const o = top(); const l = o.step && o.step.line; if (l && l.note && !o.noted.includes(l.note)) { o.noted.push(l.note); o.lineNoted = true; G.sound.play('note'); renderOverlay(); } }

function dlgEnd(o) {
  G.overlays.pop();
  const N = G.N;
  if (N) {
    act(N, G.content, { type: 'sceneDone', scene: o.s.id, cust: o.e.cust, effects: o.runner.effects, notes: o.noted });
    drain();
    if (o.e.after === 'order' && o.e.cust) {
      const c = N.custs[o.e.cust];
      if (c && c.state === 'order') takeOrder(c.id);
    }
  } else if (o.e.onEnd) { o.e.onEnd(o.runner, o.noted); renderOverlay(); return; }
  renderOverlay(); G.dirty = true;
}

// ---------------------------------------------------------------- overlays

const top = () => G.overlays[G.overlays.length - 1];

function openOverlay(what) {
  G.overlays.push({ kind: what });
  renderOverlay();
}

function renderOverlay() {
  const el = $('#overlay');
  const o = top();
  if (!o) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  const f = { nightCard, tip: tipCard, dialog, order: orderSheet, card, notebook, glossary, settings: settingsPanel, saves: savesPanel,
    menu: menuPanel, help: helpPanel, credits: creditsPanel, regulars: regularsPanel, confirmNew, postcard: (x) => Ending.postcard(ctx(), x) }[o.kind];
  el.innerHTML = f ? f(o) : '';
  el.className = `overlay k-${o.kind}`;
  const focus = el.querySelector('[data-focus]') || el.querySelector('.term-focus');
  if (focus) focus.scrollIntoView({ block: 'center' });
}

const closeBtn = () => `<button class="btn dark x" data-act="closeOverlay" aria-label="${esc(t('btn.close'))}">✕</button>`;

function nightCard() {
  const N = G.N, C = G.content;
  const w = `${t('weather.' + N.night.weather, { deg: N.night.deg })}${N.night.cold ? ' · ' + t('weather.cold') : ''}`;
  const ev = N.night.event && C.events?.events?.[N.night.event];
  const evBox = ev ? `<div class="event"><b>${esc(plain(tx(ev.title)))}</b><br>${rich(tx(ev.summary))}</div>` : '';
  const who = (N.night.visitors || []).filter((x) => C.arcs[x]).map(personName);
  const expect = who.length ? `<p class="muted">${t('night.expect', { names: who.join(', ') })}</p>` : '';
  const board = N.board ? `<div class="tonight"><div class="lbl">${t('night.boardList')}</div><div class="stocklist">${N.board.map((id) => `<span>${esc(itemName(id))} <b>${N.portions[id] ?? 0}</b></span>`).join('')}</div></div>` : '';
  const quick = N.night.quiet && G.settings.quickNights && !N.night.tutorial
    ? `<p class="hint">${t('night.quietHint')}</p><button class="btn" data-act="quickNight">${t('night.quick')}</button>` : '';
  return `<div class="card-box night-card">
    <div class="kicker">${t('top.nightOf', { day: N.night.day, n: N.n, of: nightsIn(C) })} · ${esc(tx(N.night.label) || '')}</div>
    <h2>${t('night.card2', { day: N.night.day, weather: w, season: t('season.' + (N.night.season || firstSeason())) })}</h2>
    ${evBox}
    <p class="goal-big">${esc(goalText())}</p>
    ${expect}${board}
    <p class="muted">${t('top.hours')}${N.clock > 30 ? '<br>' + t('night.quiet', { time: clockLabel(N.clock, C) }) : ''}</p>
    <div class="row end">${quick}<button class="btn primary" data-act="nightGo" autofocus>${t('night.start')}</button></div></div>`;
}

/** The night's goal: the tutorial nights have their own; then who has a story ready, an event, or a quiet night. */
function goalText() {
  const N = G.N, C = G.content;
  if (C.nights.some((x) => x.n === N.n)) return t('goal.n' + N.n);
  const beats = (N.night.beats || []).map((id) => C.beats.get(id)).filter(Boolean);
  if (N.night.last) return t('goal.final');
  const names = [...new Set(beats.map((b) => personName(b.who)))];
  if (names.length === 1) return t('goal.story', { names: names[0] });
  if (names.length) return t('goal.storyMany', { names: names.slice(0, -1).join(', '), last: names[names.length - 1] });
  if (N.night.event) return t('goal.event');
  return t('goal.quiet');
}

function tipCard(o) {
  return `<div class="card-box tip"><h2>${t('tip.' + o.key + '.t')}</h2><p>${esc(t('tip.' + o.key + '.b'))}</p>
    <button class="btn primary" data-act="tipOk">${t('tip.ok')}</button></div>`;
}

/** A dish or drink's icon from the Japan Collection icons (packed), as a small canvas; nothing without the pack. */
function iconHTML(id, slot = false) { return G.art.hasIcon(id) ? `<canvas class="ico px" width="48" height="48" data-icon="${esc(id)}" aria-hidden="true"></canvas>` : slot && G.art.source === 'pak' ? '<span class="ico none" aria-hidden="true"></span>' : ''; }
function paintIcons(root) { for (const c of root.querySelectorAll('canvas.ico')) G.art.icon(c, c.dataset.icon); }

function portraitCanvas(who, size, cls = '', face = '') {
  return `<canvas class="portrait ${cls}" data-who="${who}"${face ? ` data-face="${face}"` : ''} width="${size}" height="${size}"></canvas>`;
}
function paintPortraits(root) {
  for (const c of root.querySelectorAll('canvas.portrait')) {
    const p = G.content.people[c.dataset.who];
    if (p) G.art.portrait(c, p, { face: c.dataset.face || null });
  }
}

function dialog(o) {
  const s = o.s, N = G.N;
  const st = o.step;
  const line = st && st.kind === 'line' ? st.line : null;
  const who = line ? line.who : null;
  const cast = (s.cast || []).filter((w) => G.content.people[w] && G.content.people[w].sprite);
  const speaking = who && G.content.people[who] && G.content.people[who].sprite ? who : null;
  const faces = cast.map((w) => `<div class="face${w === speaking ? ' on' : ''}">${portraitCanvas(w, 192, '', w === speaking && line.face ? line.face : '')}<span>${esc(personName(w))}${N && seatOf(w) ? ' · ' + t('card.seat', { seat: seatOf(w) }) : ''}</span></div>`).join('');
  let head = '';
  if (o.e.listening && N) { const ov = N.overheard.find((x) => x.conv === s.id); if (ov) head = `<div class="heard">${t('dlg.listening', { a: N.custs[ov.a].seat, b: N.custs[ov.b].seat })}${N.rules.listeningTime ? ' · ' + t('dlg.listenTime') : ''}</div>`; }
  let body = '';
  if (line) {
    const name = who === 'narr' ? '' : personName(who);
    const style = line.style === 'thought' ? ` <small>(${t('dlg.thought')})</small>` : line.style === 'memory' ? ` <small>(${t('dlg.memory')})</small>` : '';
    const note = line.note && !G.settings.autoNotes && !o.lineNoted ? `<button class="btn" data-act="dlgNote">${t('dlg.note')}</button>` : '';
    body = `${name ? `<div class="who">${esc(name)}${style}</div>` : ''}<div class="line ${who === 'narr' ? 'narr' : ''} ${line.style || ''}">${o.html}</div>
      ${line.note && o.lineNoted ? `<div class="noted">${t('dlg.noted', { note: plain(tx(G.content.notes.get(line.note))) })}</div>` : ''}
      <div class="dlg-actions">${note}<button class="btn primary" data-act="dlgNext" autofocus>${t('dlg.continue')}</button></div>`;
  } else if (o.choices) {
    const prev = o.prev ? `<div class="prev">${o.prev.who !== 'narr' ? `<b>${esc(personName(o.prev.who))}:</b> ` : ''}${o.prev.html}</div>` : '';
    body = `${prev}<div class="who">${esc(personName(G.M.people.host))}</div><div class="hint">${t('dlg.choose')}</div>` + o.choices.map((c, i) => `<button class="choice" data-act="dlgChoose" data-i="${i}"><span class="n">${i + 1}</span><span class="ct">${rich(tx(c))}</span><span class="kind">${esc(plain(tx(c.tag)))}</span></button>`).join('');
  }
  setTimeout(() => { paintPortraits($('#overlay')); paintIcons($('#overlay')); }, 0);
  return `<div class="dlg-wrap"><div class="faces">${faces}</div><div class="dbox">${head}${body}</div></div>`;
}

function seatOf(who) { const N = G.N; if (!N) return 0; const c = N.order.map((id) => N.custs[id]).find((x) => x.who === who && x.seat && x.state !== 'gone'); return c ? c.seat : 0; }

function itemRow(id, extra = '') {
  const it = G.content.items.get(id);
  const stName = it.station === 'counter' ? tx(counterInfo().name) : tx(G.content.stations.find((s) => s.id === it.station)?.name);
  return `<div class="dish">${iconHTML(id)}<div><span class="jp">${esc(kanaOf(id))}</span> ${esc(tx(it.name))} ${it.kind === 'drink' && !it.alcohol ? `<span class="tag">${t('sheet.noAlcohol')}</span>` : ''}${extra}</div><div class="pr">${cur()}${money(it.price)}</div><small>${esc(tx(it.sub))} · ${esc(t('sheet.station', { station: stName, mins: it.minutes, price: it.price }))}</small></div>`;
}

function orderSheet(o) {
  const N = G.N, C = G.content, c = N.custs[o.id];
  if (!c || !c.pending) { setTimeout(() => { G.overlays.pop(); renderOverlay(); }, 0); return ''; }
  const p = C.people[c.who];
  const wants = c.pending.wants;
  const needsTemp = wants.some((w) => C.items.get(w)?.options);
  const ob = p.kind === 'walkin' ? (p.barks.order || [])[c.round % (p.barks.order || [1]).length] : null;
  let html = `<div class="sheet"><h2>${t('sheet.title', { seat: c.seat, Who: c.who })}</h2>`;
  if (ob) html += `<p class="said">«${esc(tx(ob))}»</p>`;
  const leftTag = (w) => (N.night.stocked && N.portions[w] !== undefined && !C.items.get(w)?.pantry ? ` <small class="left">${t('sheet.left', { n: N.portions[w] })}</small>` : '');
  if (wants.length) html += `<div class="sec"><div class="lbl">${t('sheet.wants')}</div>${wants.map((w) => itemRow(w, ((c.pending.free || []).includes(w) ? ` <span class="tag">${t('sheet.free')}</span>` : '') + leftTag(w))).join('')}</div>`;
  if (needsTemp) {
    const pref = p.likes && p.likes.temp;
    const allowed = wants.map((w) => C.items.get(w)?.options).find(Array.isArray);
    const scale = C.options.every((T) => T.deg !== undefined);
    html += `<div class="sec"><div class="lbl">${t('sheet.temp')}</div><div class="temps">${C.options.filter((T) => !allowed || allowed.includes(T.id)).map((T) => {
      const g = C.glossary[T.id];
      const top = T.deg !== undefined ? `<b>${T.deg}°</b>` : '';
      return g ? `<button class="temp${o.temp === T.id ? ' sel' : ''}" data-act="sheetTemp" data-temp="${T.id}">${top}<span class="kana">${g.kana || ''}</span><span>${g.romaji}</span><small>${esc(g[L()])}</small></button>`
        : `<button class="temp${o.temp === T.id ? ' sel' : ''}" data-act="sheetTemp" data-temp="${T.id}">${top}<span>${esc(tx(T.name) || T.id)}</span><small>${esc(tx(T.sub) || '')}</small></button>`;
    }).join('')}</div>${scale ? `<div class="thermo"><i style="left:${o.temp ? (C.optIndex[o.temp] / Math.max(1, C.options.length - 1)) * 96 + 1 : -10}%"></i></div>` : ''}
      ${o.suggestTemp ? `<p class="hint">${t('sheet.suggest', { temp: tempLabel(o.suggestTemp) })}</p>` : ''}<p class="hint">${t('sheet.tempNote')}</p>${memoryBox(c, pref)}</div>`;
  }
  if (c.pending.choose) {
    const gest = C.joins.find((j) => j.kind === 'gesture' && j.who === c.who && N.game.joins.includes(j.id) && !N.game.used.includes(j.id) && (!j.when || N.night.cold));
    html += `<div class="sec"><div class="lbl">${t('sheet.choose')}</div><p class="hint">${t('sheet.likes', { x: tx(p.likesText) || '—', y: tx(p.dislikesText) || '—' })}</p><div class="dishes">${tonightsDishes(N, C).map((it) => {
      const out = !dishOk(N, C, it.id);
      const left = it.pantry ? ` <small class="left">${t('sheet.always')}</small>` : N.portions[it.id] !== undefined ? ` <small class="left">${t('sheet.left', { n: N.portions[it.id] })}</small>` : '';
      const loves = (p.likes?.items || []).includes(it.id), avoids = (p.dislikes?.items || []).includes(it.id) || (it.tags || []).some((x) => (p.dislikes?.tags || []).includes(x));
      const fromNotes = gest && gest.item === it.id;
      return `<button class="dish pick${o.dish === it.id ? ' sel' : ''}${fromNotes ? ' notes' : ''}" data-act="sheetDish" data-dish="${it.id}" ${out ? 'disabled' : ''}>${iconHTML(it.id)}<div><span class="jp">${esc(kanaOf(it.id))}</span> ${esc(tx(it.name))}${loves ? ` <span class="tag love">♥ ${t('sheet.loves')}</span>` : ''}${avoids ? ` <span class="tag">✗ ${t('sheet.avoids')}</span>` : ''}${fromNotes ? ` <span class="tag">✎ ${t('sheet.fromNotes')}</span>` : ''}</div><div class="pr">${out ? (N.off.has(it.station) ? t('sheet.noPower') : t('sheet.soldOut')) : cur() + money(it.price)}${left}</div><small>${esc(tx(it.sub))} · ${(it.tags || []).filter((x) => x !== 'shime').map((x) => t('tag.' + x)).join(', ')}${(it.shun || []).includes(N.night.season) ? ' · ' + t('sheet.shun') : ''}</small></button>`;
    }).join('')}</div>${memoryBox(c, null)}</div>`;
  }
  const care = careCheck(N, C, c);
  if (care) {
    html += `<div class="sec care"><div class="lbl">${t('sheet.careTitle')}</div><p>${t('sheet.careBody')}</p>
      <div class="row"><button class="btn${o.care === 'tea' ? ' sel' : ''}" data-act="sheetCare" data-care="tea">${t('sheet.careTea')}</button><button class="btn${o.care === 'pour' ? ' sel' : ''}" data-act="sheetCare" data-care="pour">${t('sheet.carePour')}</button></div></div>`;
  }
  html += `<div class="row end"><button class="btn" data-act="sheetLater">${t('sheet.later')}</button><button class="btn red" data-act="sheetSend">${t('sheet.send')}</button></div></div>`;
  setTimeout(() => paintIcons($('#overlay')), 0);
  return html;
}

function memoryBox(c, pref) {
  const r = G.N.game.regulars[c.who];
  if (!r) return '';
  const counts = {};
  for (const s of r.served) { const k = s.temp ? `${tempLabel(s.temp).split(' · ')[0]}` : itemName(s.item); counts[k] = (counts[k] || 0) + 1; }
  const list = Object.entries(counts).map(([k, n]) => `${k} ×${n}`).join(', ');
  const parts = [];
  const rem = G.content.people[c.who]?.remember;
  if (rem && rem.line && G.N.game.flags[rem.firstOption] === rem.is) parts.push(t('sheet.remember', { line: tx(rem.line) }));
  if (list) parts.push(t('sheet.memory', { list }));
  return parts.length ? `<div class="mem">${esc(parts.join(' '))}</div>` : '';
}

function card(o) {
  const N = G.N, C = G.content, c = N.custs[o.id];
  if (!c) return '';
  const p = C.people[c.who];
  const r = N.game.regulars[c.who];
  const topics = (p.topics || []).map((x) => `<span class="tag">${t('topic.' + x)}</span>`).join('');
  const acts = [];
  const need = needOf(c);
  if (c.state === 'door') acts.push(`<button class="btn red" data-act="greet" data-id="${c.id}">${t('bub.greet')}</button>`);
  if (need && need.act && need.act !== 'card') acts.push(`<button class="btn red" data-act="${need.act}" data-id="${c.id}" ${need.data ? Object.entries(need.data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ') : ''}>${need.html}</button>`);
  const served = r ? r.served.map((s) => itemName(s.item) + (s.temp ? ` (${tempShort(s.temp)})` : '')).join(', ') : c.served.map((s) => itemName(s.item)).join(', ');
  const owner = arcOwner(C, c.who);
  const beats = owner ? C.arcs[owner].beats.filter((b) => N.game.beats[b.id] !== undefined).length : 0;
  setTimeout(() => paintPortraits($('#overlay')), 0);
  return `<div class="card-box person">${closeBtn()}
    <div class="person-head">${portraitCanvas(c.who, 96)}<div>
      <h2>${esc(tx(p.full) || personName(c.who))}</h2><p class="muted">${esc(tx(p.role))}</p>
      <p>${r ? t('card.stage', { stage: stageOf(C, N.game, c.who) }) + ' · ' + t('reg.visits', { n: r.visits + 1 }) : t('card.walkin')}${c.seat ? ' · ' + t('card.seat', { seat: c.seat }) : ''}</p></div></div>
    <p><b>${t('card.topics')}:</b> ${topics}</p>
    ${p.likesText ? `<p><b>${t('card.likes')}:</b> ${esc(tx(p.likesText))} · <b>${t('card.dislikes')}:</b> ${esc(tx(p.dislikesText))}</p>` : ''}
    <p><b>${t('card.served')}:</b> ${esc(served || t('card.noneYet'))}</p>
    ${N.rules.patience ? `<p><b>${t('card.patience')}:</b> ${patiencePips(c)} <small>${t('legend.patience')}</small></p>` : ''}
    ${owner ? `<p>${t('card.story6', { n: beats })}</p>` : ''}
    <div class="lbl">${t('card.actions')}</div><div class="row">${acts.join('') || `<span class="muted">${t('card.nothing')}</span>`}</div></div>`;
}

function notebook() {
  const game = G.N ? G.N.game : G.game;
  const C = G.content;
  if (!game) return `<div class="card-box">${closeBtn()}<p>${t('nb.empty')}</p></div>`;
  const matches = joinable(game, C);
  const m = matches.map((j) => `<div class="match" data-focus>
      <div class="lbl">${t('nb.match', { subject: C.notes.get(j.notes[0]).subject })}</div>
      ${j.notes.map((id) => `<div class="note">${rich(tx(C.notes.get(id)))}</div>`).join('<div class="plus">+</div>')}
      <div class="row"><span class="muted">→ ${rich(tx(j))}</span><button class="btn red" data-act="join" data-join="${j.id}">${t('nb.join')}</button></div></div>`).join('');
  const joins = C.joins.filter((j) => game.joins.includes(j.id)).map((j) => {
    const used = game.used.includes(j.id);
    const when = used ? `<span class="tag">${t('nb.used')}</span>` : `<small>${j.kind === 'question' ? t('nb.whenQuestion', { who: j.who }) : t('nb.whenGesture', { who: j.who })}${j.when === 'cold' ? ' ' + t('nb.whenCold') : ''}${j.stage && C.stages.indexOf(game.regulars[j.who].stage) < C.stages.indexOf(j.stage) ? ' ' + t('nb.needStage', { who: j.who }) : ''}</small>`;
    return `<div class="join${used ? ' used' : ''}"><div class="lbl">${t(j.kind === 'question' ? 'nb.question' : 'nb.gesture')}</div>${rich(tx(j))} ${when}</div>`;
  }).join('');
  const joinedIds = new Set(C.joins.filter((j) => game.joins.includes(j.id)).flatMap((j) => j.notes));
  const byWho = {};
  for (const id of game.notes) { const n = C.notes.get(id); (byWho[n.about] = byWho[n.about] || []).push(n); }
  const notes = Object.entries(byWho).map(([who, ns]) => `<div class="lbl">${t('nb.about', { who: personName(who) })}</div>` + ns.map((n) => {
    const waits = !joinedIds.has(n.id) && !matches.some((j) => j.notes.includes(n.id)) && C.joins.some((j) => j.notes.includes(n.id));
    return `<div class="note${G.newNotes.has(n.id) ? ' new' : ''}">${rich(tx(n))}<small>${t('nb.subject', { subject: n.subject })}${joinedIds.has(n.id) ? ' · ✓' : waits ? ' · ' + t('nb.waiting') : ''}</small></div>`;
  }).join('')).join('');
  return `<div class="card-box wide">${closeBtn()}<h2>${t('nb.title')}</h2><p class="muted">${t('nb.help')}</p>
    ${m}${joins ? `<h3>${t('nb.joins')}</h3>${joins}` : ''}
    <h3>${t('nb.notes')}</h3>${notes || `<p class="muted">${t('nb.empty')}</p>`}</div>`;
}

function glossary(o) {
  const terms = Object.entries(G.content.glossary);
  return `<div class="card-box wide">${closeBtn()}<h2>${t('gl.title')}</h2><p class="muted">${t('gl.help')}</p>
    <dl class="gloss-list">${terms.map(([id, g]) => `<div class="${o.focus === id ? 'term-focus' : ''}"><dt>${g.kana ? `<span class="kana">${g.kana}</span> ` : ''}${esc(g.romaji)} · <i>${esc(g[L()])}</i></dt><dd>${rich(tx(g.note))}</dd></div>`).join('')}</dl></div>`;
}

function settingsPanel() {
  const s = G.settings;
  const preset = Set_.presetOf(s);
  const groups = ['general', 'play', 'rules', 'help'];
  const row = (def) => {
    const label = t('set.' + def.key);
    const help = uiEntry('set.' + def.key + '.h') ? `<small>${t('set.' + def.key + '.h')}</small>` : '';
    if (def.type === 'bool') return `<label class="set"><input type="checkbox" data-setting="${def.key}" ${s[def.key] ? 'checked' : ''}><span>${label}${help}</span></label>`;
    return `<label class="set"><span>${label}${help}</span><select data-setting="${def.key}">${def.choices.map((c) => `<option value="${c}" ${s[def.key] === c ? 'selected' : ''}>${t('choice.' + c)}</option>`).join('')}</select></label>`;
  };
  return `<div class="card-box wide">${closeBtn()}<h2>${t('set.title')}</h2>
    <div class="lbl">${t('set.preset')}: ${t('preset.' + preset)}</div>
    <div class="row">${Object.keys(Set_.PRESETS).map((p) => `<button class="btn${preset === p ? ' on' : ''}" data-act="preset" data-preset="${p}">${t('preset.' + p)}</button>`).join('')}</div>
    <p class="muted">${t('set.presetHelp')}</p>
    ${groups.map((g) => `<h3>${t('group.' + g)}</h3>${Set_.SETTINGS.filter((d) => d.group === g).map(row).join('')}`).join('')}
    <div class="row"><button class="btn" data-act="setReset">${t('set.reset')}</button></div></div>`;
}

function savesPanel() {
  const all = Saves.readAll(store);
  const fmtDate = (n) => (n ? new Date(n).toLocaleString(G.M.money.locales?.[L()] || L(), { dateStyle: 'short', timeStyle: 'short' }) : '');
  const rows = Saves.SLOTS.map((slot) => {
    const g = all[slot];
    const name = slot === 'auto' ? t('sv.auto') : t('sv.slot', { n: slot });
    const desc = g ? (g.done ? t('sv.descDone', { money: money(g.money), date: fmtDate(g.updated) }) : t('sv.desc', { n: g.night, money: money(g.money), date: fmtDate(g.updated) })) : t('sv.empty');
    return `<div class="saveslot"><div><b>${name}</b><small>${esc(desc)}</small></div><div class="row">
      ${slot !== 'auto' && G.game && G.screen !== 'game' ? `<button class="btn" data-act="saveSlot" data-slot="${slot}">${t('sv.save')}</button>` : ''}
      ${g ? `<button class="btn" data-act="loadSlot" data-slot="${slot}">${t('sv.load')}</button><button class="btn" data-act="exportSlot" data-slot="${slot}">${t('sv.export')}</button>` : ''}
      ${g && slot !== 'auto' ? `<button class="btn dark" data-act="deleteSlot" data-slot="${slot}">${t('sv.delete')}</button>` : ''}</div></div>`;
  }).join('');
  return `<div class="card-box wide">${closeBtn()}<h2>${t('sv.title')}</h2><p class="muted">${t('sv.when')}</p>${rows}
    <div class="row"><button class="btn" data-act="importFile">${t('sv.import')}</button><input type="file" id="import-file" accept="application/json,.json" hidden></div></div>`;
}

function menuPanel() {
  return `<div class="card-box menu">${closeBtn()}<h2>${t('menu.title')}</h2>
    <button class="btn primary" data-act="closeOverlay">${t('menu.resume')}</button>
    ${['notebook', 'regulars', 'glossary', 'settings', 'help', 'saves'].map((w) => `<button class="btn" data-act="open" data-what="${w}">${t('menu.' + w)}</button>`).join('')}
    <button class="btn dark" data-act="quit">${t('menu.quit')}</button></div>`;
}

function helpPanel() {
  return `<div class="card-box wide">${closeBtn()}<h2>${t('help.title')}</h2><ol class="help">${numbered('help.', 1).map((k) => `<li>${esc(t(k))}</li>`).join('')}</ol></div>`;
}
/** The keys prefix1, prefix2, … that exist (help lines, credit lines). */
function numbered(prefix, from) { const out = []; for (let i = from; uiEntry(prefix + i); i++) out.push(prefix + i); return out; }
function creditsPanel() {
  // Every bought pack the game uses; the packed index (dist/pak.json) lists the ones in this build.
  const packs = (G.art.index && G.art.index.packs) || [];
  const used = packs.length ? `<h3>${t('cr.packs')}</h3><ul>${packs.map((p) => `<li>${esc(p.name)} — ${esc(p.author)}${p.note ? ` <small>(${esc(tx(p.note))})</small>` : ''}</li>`).join('')}</ul>` : `<p class="muted">${t('cr.noPacks')}</p>`;
  return `<div class="card-box wide">${closeBtn()}<h2>${t('cr.title')}</h2><p>${esc(t('cr.1'))}</p>${used}${numbered('cr.', 2).map((k) => `<p>${esc(t(k))}</p>`).join('')}</div>`;
}
function confirmNew() {
  return `<div class="card-box"><p>${t('title.newConfirm')}</p><div class="row end"><button class="btn" data-act="closeOverlay">${t('title.no')}</button><button class="btn red" data-act="newYes">${t('title.yes')}</button></div></div>`;
}

function regularsPanel() {
  const game = G.N ? G.N.game : G.game;
  const C = G.content;
  if (!game) return `<div class="card-box">${closeBtn()}<p>${t('reg.none')}</p></div>`;
  const list = Object.entries(C.arcs).filter(([who]) => (game.regulars[who]?.visits || 0) > 0 || (G.N && G.N.order.some((id) => G.N.custs[id].who === who)));
  setTimeout(() => paintPortraits($('#overlay')), 0);
  const shelf = `<p class="muted">${t('reg.shelf', { n: (game.shelf || []).length, of: shelfSize(game, C) })}${(game.shelf || []).length ? ': ' + game.shelf.map((b) => esc(personName(b.who))).join(', ') : ''}</p>`;
  return `<div class="card-box wide">${closeBtn()}<h2>${t('reg.title')}</h2>${shelf}${list.length ? list.map(([who, a]) => {
    const p = C.people[who];
    const r = game.regulars[who];
    const partner = a.partnerId ? ` & ${esc(personName(a.partnerId))}` : '';
    const served = r.served.slice(-8).map((x) => itemName(x.item) + (x.temp ? ` (${tempShort(x.temp)})` : '')).join(', ');
    const beats = a.beats.map((b) => {
      const done = game.beats?.[b.id] !== undefined;
      const missed = !done && weekOfNight(C, game.night) > b.weeks[1];
      return `<li class="${done ? 'done' : missed ? 'missed' : 'todo'}">${done ? '✓' : missed ? '–' : '·'} ${done ? `<b>${esc(plain(tx(b.title)))}</b> <small>${rich(tx(b.summary))}</small>` : missed ? `<small>${t('reg.missed')}</small>` : `<small>${t('reg.ahead')}</small>`}</li>`;
    }).join('');
    const out = game.outcomes?.[who];
    return `<div class="reg">${portraitCanvas(who, 96)}<div><h3>${esc(tx(p.full))}${partner}</h3><p class="muted">${esc(tx(p.role))}</p>
      <p>${t('card.stage', { stage: stageOf(C, game, who) })} · ${t('reg.visits', { n: r.visits })}${out === 'drifted' ? ' · ' + t('reg.drifted') : ''}</p>
      <p><b>${t('card.likes')}:</b> ${esc(tx(p.likesText))} · <b>${t('card.dislikes')}:</b> ${esc(tx(p.dislikesText))}</p>
      <p><b>${t('card.served')}:</b> ${esc(served || t('card.noneYet'))}</p>
      <div class="lbl">${t('reg.story')}</div><ol class="beats">${beats}</ol></div></div>`;
  }).join('') : `<p class="muted">${t('reg.none')}</p>`}</div>`;
}

// ---------------------------------------------------------------- the end of the night

function endNight() {
  const { ledger: Lg, game } = closeNight(G.N, G.content, Date.now());
  G.game = game; G.ledger = Lg;
  Saves.put(store, 'auto', game);
  G.N = null;
  renderLedger();
  show('ledger');
}

function renderLedger() {
  const Lg = G.ledger, C = G.content;
  if (!Lg) return;
  const lines = Lg.lines.map((x) => `<tr><td>${esc(kanaOf(x.item))} ${esc(itemName(x.item))}${x.temp ? ' · ' + esc(tempShort(x.temp)) : ''} × ${x.n}${x.free ? ` <small>(${t('led.free', { n: x.free })})</small>` : ''}</td><td>${cur()}${money(x.total)}</td></tr>`).join('');
  const what = [];
  for (const e of Lg.log) {
    if (e.kind === 'care') what.push(t('led.care', { Who: e.who }));
    else if (e.kind === 'poured') what.push(t('led.poured', { Who: e.who }));
    else if (e.kind === 'clash') what.push(t('led.clash', { A: e.a, B: e.b }));
    else if (e.kind === 'leftImpatient') what.push(t('led.left', { who: e.who, Who: e.who }));
    else if (e.kind === 'turnedAway') what.push(t('led.turnedAway', { who: e.who, Who: e.who }));
    else if (e.kind === 'draught') what.push(t('led.draught', { Who: e.who }));
    else if (e.kind === 'full') what.push(t('led.full', { Who: e.who }));
  }
  for (const conv of Lg.missed) { const s = C.scenes.get(conv); if (s && s.pair) what.push(t('led.missed', { a: s.pair[0], b: s.pair[1] })); }
  if (Lg.shimes) what.push(t('led.shime', { n: Lg.shimes }));
  for (const who of Lg.bottles || []) what.push(t('led.bottle', { Who: who }));
  for (const who of Lg.shelfFull || []) what.push(t('led.shelfFull', { Who: who }));
  if (Lg.quietRun) what.unshift(t('led.quietRun'));
  const seenP = new Set();
  const people = Lg.people.filter((p) => { if (p.kind !== 'regular') return true; if (seenP.has(p.who)) return false; seenP.add(p.who); return true; })
    .map((p) => `<li>${esc(personName(p.who))} · ${t('feel.' + p.feel)}${p.kind === 'regular' && Lg.stages?.[p.who] ? ` · ${t('led.stage', { who: p.who, to: t('stage.' + Lg.stages[p.who]) })}` : ''}</li>`).join('');
  const stories = (Lg.beats || []).map((id) => C.beats.get(id)).filter(Boolean).map((b) => `<li><b>${esc(personName(b.who))}</b> · ${esc(plain(tx(b.title)))}<small> — ${rich(tx(b.summary))}</small></li>`).join('');
  const notes = Lg.notes.map((id) => `<li>${rich(tx(C.notes.get(id)))}</li>`).join('');
  $('#ledger').innerHTML = `<div class="ledger">
    <div class="kicker">${t('led.nightOf', { day: dayOf(Lg.n), n: Lg.n, of: nightsIn(C) })}</div>
    <h1>${t('led.title')}</h1>
    <div class="cols">
      <section class="panel"><h3>${t('led.money')}</h3><table class="money-table">
        <tr><td>${t('led.otoshi', { n: Lg.otoshi.n })}</td><td>${cur()}${money(Lg.otoshi.total)}</td></tr>${lines}
        ${Lg.early ? `<tr><td>${t('led.early')}</td><td>${cur()}${money(Lg.early)}</td></tr>` : ''}
        <tr class="sum"><td>${t('led.takings')}</td><td>${cur()}${money(Lg.takings)}</td></tr>
        <tr><td>${t(Lg.fromPantry ? 'led.costsDrinks' : 'led.costs')}</td><td>−${cur()}${money(Lg.costs)}</td></tr>
        ${Lg.fromPantry ? `<tr><td colspan="2"><small>${t('led.pantry', { n: Lg.fromPantry })}</small></td></tr>` : ''}
        <tr class="sum"><td>${t('led.net')}</td><td>${cur()}${money(Lg.net)}</td></tr></table>
        ${Lg.stock && G.game.board && weekOfNight(C, Lg.n) > 1 ? `<p class="small">${t('led.left')}: ${G.game.board.map((id) => `${esc(itemName(id))} ${Lg.stock[id] ?? 0}`).join(' · ')}</p>` : ''}
        <p>${t('led.till', { a: money(Lg.moneyBefore), b: money(Lg.moneyAfter) })}</p><p class="muted">${t(weekOfNight(C, Lg.n) === 1 ? 'led.rent' : 'led.rentSunday')}</p></section>
      <section class="panel">${stories ? `<h3>${t('led.stories')}</h3><ul class="stories">${stories}</ul>` : ''}<h3>${t('led.guests')}</h3><ul>${people}</ul>
        <h3>${t('led.notes')}</h3>${notes ? `<ul>${notes}</ul>` : `<p class="muted">${t('led.noNotes')}</p>`}
        <p>${t('led.joins', { n: Lg.joins.length })}</p>
        ${what.length ? `<h3>${t('led.what')}</h3><ul>${what.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}</section>
    </div>
    <div class="next"><b>${t('led.next')}</b> ${t(Lg.next)}</div>
    <p class="muted">${t('led.saved')}</p>
    <div class="row end"><button class="btn" data-act="toTitle">${t('led.toTitle')}</button>
      ${Lg.last ? `<button class="btn primary" data-act="finish">${t('led.finishYear')}</button>` : Lg.saturday ? `<button class="btn primary" data-act="nextNight">${t('led.toSunday')}</button>` : `<button class="btn primary" data-act="nextNight">${t('led.continue')}</button>`}</div></div>`;
}
const dayOf = (n) => (G.content.nights.find((x) => x.n === n)?.day || nightInfo(G.content, n).day);
/** The counter's name and line for the kitchen panel (menu.counter, else the engine's words). */
function counterInfo() { return G.content.menu.counter || { name: uiEntry('station.counter') || { en: 'Counter' }, sub: uiEntry('station.counter.sub') || {} }; }

// ---------------------------------------------------------------- test hook

Object.assign(HOOK, {
  state: () => {
    const N = G.N;
    return { screen: G.screen, overlay: top() ? top().kind : null, pending: G.sceneQueue.length + G.tipQueue.length, scene: top() && top().kind === 'dialog' ? top().s.id : null,
      choices: top() && top().choices ? top().choices.length : 0, sheet: top() && top().kind === 'order' ? top().id : null,
      night: N ? N.n : null, clock: N ? N.clock : null, guide: N && G.screen === 'game' && !G.overlays.length && !G.sceneQueue.length ? guide(N, G.content) : null, art: G.art.source,
      custs: N ? N.order.map((id) => ({ id, who: N.custs[id].who, state: N.custs[id].state, seat: N.custs[id].seat })) : [],
      notes: (N ? N.game : G.game || { notes: [] }).notes.length, joins: (N ? N.game : G.game || { joins: [] }).joins, ledger: G.ledger };
  },
  wait: () => { if (G.N) { waitAhead(G.N, G.content); drain(); G.dirty = true; } },
  skip: (min) => { if (G.N) { tick(G.N, G.content, min); drain(); G.dirty = true; } },
});

/** Boots, and shows a boot error on the page instead of a blank screen. */
export function start(opts) {
  return boot(opts).catch((err) => {
    console.error(err);
    document.body.insertAdjacentHTML('beforeend', `<p class="fatal">${esc(err.message)}</p>`);
  });
}
