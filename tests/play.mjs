// Plays a module through the web host, as a player would: reads the "Now:" target and taps it, to
// the end of its year (or --until=N nights). Any module: it only reads the host's test hook
// (window.__openizakaya) and the host's own buttons.
// Fails on console errors, sideways scroll, and text with "undefined", "NaN", "[object" or a raw {key}.
// Run in the Playwright image (see README, Tests):
//   node tests/play.mjs <url> <desktop|phone> <lang> <shots dir> --storage=<module storage> [--until=N]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const [url = 'http://127.0.0.1:8790/', device = 'desktop', lang = 'it', out = 'shots'] = process.argv.slice(2);
const standin = process.argv.includes('--standin');
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1];
const until = Number(arg('until') || 999);
const storage = arg('storage') || 'module';
const saveFile = arg('save');
import { readFileSync } from 'node:fs';
const saved = saveFile ? readFileSync(saveFile, 'utf8') : null;
const phone = device === 'phone';
mkdirSync(out, { recursive: true });
const tag = `${device}-${lang}${standin ? '-standin' : ''}${saveFile ? '-' + saveFile.split('/').pop().replace('.json', '') : ''}`;
const problems = [];
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, deviceScaleFactor: 1, locale: lang === 'it' ? 'it-IT' : 'en-GB' });
await ctx.addInitScript(([l, sv, st]) => { try { localStorage.setItem(st + '.settings', JSON.stringify({ lang: l, music: false })); if (sv && !localStorage.getItem(st + '.loaded')) { localStorage.setItem(st + '.saves', JSON.stringify({ auto: JSON.parse(sv).save })); localStorage.setItem(st + '.loaded', '1'); } } catch {} }, [lang, saved, storage]);
const p = await ctx.newPage();
p.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
p.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
p.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()}`));
const S = () => p.evaluate(() => window.__openizakaya.state());
let shotN = 0;
const shot = async (name) => { const f = `${out}/${tag}-${String(++shotN).padStart(2, '0')}-${name}.png`; await p.screenshot({ path: f }); return f; };
async function checkPage(where) {
  const r = await p.evaluate(() => {
    const sw = document.documentElement.scrollWidth, iw = window.innerWidth;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const bad = [];
    while (walker.nextNode()) { const v = walker.currentNode.nodeValue; if (/undefined|NaN|\[object |\{\w+\}|\[\[|\]\]/.test(v)) bad.push(v.trim().slice(0, 80)); }
    return { sideways: sw > iw + 1 ? `${sw} > ${iw}` : null, bad };
  });
  if (r.sideways) problems.push(`${where}: sideways scroll ${r.sideways}`);
  for (const x of r.bad) problems.push(`${where}: bad text "${x}"`);
}
async function tap(sel, opts = {}) {
  const el = p.locator(sel).first();
  await el.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  if (phone) await el.tap({ timeout: opts.timeout || 4000 }); else await el.click({ timeout: opts.timeout || 4000 });
  // let the page draw what the tap changed before reading its state again
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
const firstMiss = [];
/** Taps if the element is there; a player who misses re-taps once, so one retry after a short pause. */
async function tryTap(sel) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (await p.locator(sel).count()) { await tap(sel, { timeout: 2500 }); return true; }
      if (attempt === 0) firstMiss.push(`${sel}: not on the page yet`);
    } catch (e) { if (attempt === 0) firstMiss.push(`${sel}: ${String(e.message).split('\n').find((l) => /intercept|not stable|detached|outside|visible/.test(l)) || String(e.message).split('\n')[0]}`); }
    await p.waitForTimeout(350);
  }
  return false;
}

await p.goto(url + (standin ? (url.includes('?') ? '&' : '?') + 'pak=none' : ''));
await p.waitForSelector('body[data-ready]', { timeout: 60000 });
await shot('title');
await checkPage('title');
if (saved) await tap('[data-act="continue"]'); else await tap('[data-act="new"]');
const startNight = saved ? JSON.parse(saved).save.night : 1;
let sundays = 0, endShots = 0;
const shots = { };
const wantShot = new Set(['n1-greet', 'n1-seat', 'n1-order-scene', 'n1-sheet', 'n1-ready', 'n1-overheard', 'n1-listen', 'n1-bill', 'n1-close', 'n1-ledger',
  'n2-seat', 'n2-ask', 'n2-ledger', 'notebook', 'closing', 'end']);
const once = async (name) => { if (wantShot.has(name) && !shots[name]) { await p.waitForTimeout(150); shots[name] = await shot(name); } };
let steps = 0, lastKey = '', same = 0;
const choicePick = {};
for (;;) {
  if (++steps > 6000) { problems.push('too many steps'); break; }
  const s = await S();
  const night = s.night || (s.ledger ? s.ledger.n : 0);
  const key = JSON.stringify([s.screen, s.overlay, s.scene, s.guide && s.guide.key, s.clock && Math.floor(s.clock), s.custs.map((c) => c.state).join()]);
  if (key === lastKey) { if (++same > 25) { problems.push(`stuck at ${key}`); await shot('stuck'); break; } } else same = 0;
  lastKey = key;
  if (s.screen === 'end' && !s.overlay) {
    await p.waitForTimeout(300); await shot('end-shelf'); await checkPage('end');
    if (!endShots++ && await p.locator('[data-act="endCard"]').count()) { await tap('[data-act="endCard"]'); await p.waitForTimeout(150); await shot('end-postcard'); await checkPage('postcard'); await tap('[data-act="closeOverlay"]'); }
    break;
  }
  if (s.screen === 'ledger') {
    await once(`n${s.ledger.n}-ledger`); await checkPage('ledger');
    if (s.ledger.n === 4 || (saved && s.ledger.n === startNight)) await shot(`n${s.ledger.n}-ledger`);
    if (s.ledger.n >= until && !s.ledger.saturday && !s.ledger.last) break;
    if (s.ledger.last) await tap('[data-act="finish"]'); else await tap('[data-act="nextNight"]');
    continue;
  }
  if (s.screen === 'sunday' && !s.overlay) {
    const step = await p.evaluate(() => window.__openizakaya.G.sun && window.__openizakaya.G.sun.step);
    if (sundays === 0) { await p.waitForTimeout(150); await shot(`sunday-${step}`); }
    await checkPage(`sunday ${step}`);
    if (step === 'letter' && !(await p.evaluate(() => window.__openizakaya.G.sun.read))) { await tap('[data-act="sunLetter"]'); continue; }
    if (step === 'board' && sundays === 0) {
      // swap one dish, as a curious player would
      const on = p.locator('.dish.board.sel').first();
      if (await on.count()) { await on.click(); await tap('.dish.board:not(.sel):not([disabled])'); }
    }
    if (step === 'market' && sundays === 0) await tryTap('[data-act="sunBuy"]:last-child');
    if (await p.locator('[data-act="sunOpen"]').count()) { sundays++; await tap('[data-act="sunOpen"]'); }
    else await tap('[data-act="sunNext"]');
    continue;
  }
  if (s.overlay === 'nightCard') {
    if (night <= 2 || (saved && night === startNight)) await shot(`n${night}-card`);
    if (night > until && !saved) break;
    await tap('[data-act="nightGo"]'); continue;
  }
  if (s.overlay === 'tip') { if (steps < 40) await once('n1-tip'); await tap('[data-act="tipOk"]'); continue; }
  if (s.overlay === 'dialog') {
    if (s.scene && !shots[s.scene]) { await p.waitForTimeout(120); shots[s.scene] = await shot(s.scene); }
    if (s.choices) { const i = choicePick[s.scene] ?? 0; await tap(`[data-act="dlgChoose"][data-i="${Math.min(i, s.choices - 1)}"]`); }
    else await tap('[data-act="dlgNext"]');
    await checkPage(`dialog ${s.scene}`);
    continue;
  }
  if (s.overlay === 'order') {
    await once('n1-sheet'); await checkPage('sheet');
    if (night >= 5 && !shots['w2-sheet'] && await p.locator('[data-act="sheetDish"]').count()) { await p.waitForTimeout(120); shots['w2-sheet'] = await shot('w2-sheet'); }
    const temp = await p.locator('[data-act="sheetTemp"]').count();
    if (temp && !(await p.locator('.temp.sel').count())) await tap('[data-act="sheetTemp"]');
    if (await p.locator('[data-act="sheetDish"]').count() && !(await p.locator('.dish.pick.sel').count())) {
      if (!(await tryTap('.dish.pick.notes:not([disabled])'))) { if (!(await tryTap('.dish.pick:has(.love):not([disabled])'))) await tap('[data-act="sheetDish"]:not([disabled])'); }
    }
    if (await p.locator('[data-act="sheetCare"]').count() && !(await p.locator('.care .btn.sel').count())) await tap('[data-act="sheetCare"][data-care="tea"]');
    await tap('[data-act="sheetSend"]');
    continue;
  }
  if (s.overlay === 'notebook') {
    await once('notebook');
    if (!(await tryTap('[data-act="join"]'))) await tap('[data-act="closeOverlay"]');
    continue;
  }
  if (s.overlay) { await tryTap('[data-act="closeOverlay"]') || await tryTap('[data-act="sheetLater"]'); continue; }
  if (s.screen !== 'game' || !s.guide || s.pending) { await p.waitForTimeout(120); continue; }
  const g = s.guide, t = g.target;
  if (night >= 5 && !shots['w2-bar']) { await p.waitForTimeout(150); shots['w2-bar'] = await shot('w2-bar'); }
  if (night >= 5 && g.key.startsWith('guide.seat') && !shots['w2-seat']) { await p.waitForTimeout(150); shots['w2-seat'] = await shot('w2-seat'); }
  if (night >= 5 && g.key === 'guide.listen' && !shots['w2-overheard']) { await p.waitForTimeout(150); shots['w2-overheard'] = await shot('w2-overheard'); }
  if (night >= 5 && g.key === 'guide.serve' && phone && !shots['w2-kitchen']) { await tryTap('[data-act="tab"][data-tab="kitchen"]'); await p.waitForTimeout(150); shots['w2-kitchen'] = await shot('w2-kitchen'); await tryTap('[data-act="tab"][data-tab="orders"]'); }
  if (night === 1 && g.key === 'guide.greet') await once('n1-greet');
  if (night === 1 && g.key.startsWith('guide.seat')) await once('n1-seat');
  if (night === 2 && g.key.startsWith('guide.seat') && s.custs.some((c) => c.who === 'student' && c.state === 'seating')) await once('n2-seat');
  if (night === 1 && g.key === 'guide.serve') await once('n1-ready');
  if (night === 1 && g.key === 'guide.listen') await once('n1-overheard');
  if (night === 3 && g.key === 'guide.listen') await once('n3-overheard');
  if (night === 1 && g.key === 'guide.bill') await once('n1-bill');
  if (night === 1 && g.key === 'guide.close') await once('n1-close');
  await checkPage(`night ${night} ${g.key}`);
  let ok = false;
  switch (t.kind) {
    case 'door': ok = await tryTap('#marks .bubble.door[data-act="greet"]'); if (!ok) ok = await tryTap(`[data-act="greet"]`); break;
    case 'seat':
      if (g.key.startsWith('guide.seat')) { ok = await tryTap(`.seatpick[data-seat="${t.seat}"]`); break; }
      ok = await tryTap(`#marks .bubble[data-id="${t.id}"]`);
      if (!ok) { if (phone) await tryTap('[data-act="tab"][data-tab="orders"]'); ok = await tryTap(`.slip [data-id="${t.id}"][data-act]:not([data-act="card"])`); }
      break;
    case 'overheard': ok = await tryTap(`.over[data-conv="${t.conv}"]`); break;
    case 'notebook': ok = await tryTap('#btn-notebook'); break;
    case 'wait': ok = await tryTap('#btn-wait:not([disabled])'); if (!ok) await p.waitForTimeout(700); ok = true; break;
    case 'noren': ok = await tryTap('#marks [data-act="close"]'); break;
    default: break;
  }
  if (!ok) {
    // a tip or a scene may have opened between reading the state and the tap: that's the game moving on, not a miss
    const after = await S();
    const moved = after.overlay || after.screen !== 'game' || !after.guide || JSON.stringify(after.guide.target) !== JSON.stringify(t);
    if (!moved) { problems.push(`could not tap the target of ${g.key} (${JSON.stringify(t)})`); await shot('miss'); }
    await p.waitForTimeout(300);
  }
}
const final = await S();
const why = {}; for (const m of firstMiss) { const k = m.replace(/\d+/g, '#').slice(0, 160); why[k] = (why[k] || 0) + 1; }
console.log(JSON.stringify({ tag, steps, screen: final.screen, art: final.art, problems, retriedTaps: why, shots: Object.values(shots) }, null, 1));
await b.close();
process.exit(problems.length ? 1 : 0);
