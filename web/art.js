// OpenIzakaya: where the pictures come from.
//
// With a module's packs built (its own build tool writes <pak base>/pak.json and the paks it lists)
// the bar, the door curtain and the people are the module's pixel art, unpacked in memory
// (web/pak.js) and never given a URL. Without them, every tile and sprite has a drawn stand-in,
// so the game still runs and reads.
//
// Portraits are swappable: each person's data (cast.json, people/*.json) says where the face comes from.
//   { "kind": "image", "name": "portrait/<id>" } — a picture in the pak;
//   { "kind": "bust", "sprite": "<sprite>" } — cut from the walking sprite, scaled up by whole pixels.
// A missing image falls back to the bust, and a missing sprite to the drawn stand-in.

import { unpak } from './pak.js';

export const TILE = 32;

/** Where the paks live: ?pak=<base> or ?pak=none, else <meta name="<module web.pakMeta>">, else dist/. */
export function pakBase(loc = globalThis.location, doc = globalThis.document, meta = 'pak-base') {
  const q = loc && new URLSearchParams(loc.search).get('pak');
  if (q) return q === 'none' ? null : (q.endsWith('/') ? q : q + '/');
  const m = doc && doc.querySelector(`meta[name="${meta || 'pak-base'}"]`);
  const v = m && m.getAttribute('content');
  return v === 'none' ? null : (v || 'dist/');
}

export class Art {
  constructor() { this.images = new Map(); this.stand = new Map(); this.source = 'standin'; this.audio = null; this.index = null; }

  has(name) { return this.images.has(name); }

  /** Loads the index and the art pak. Never throws: on any problem the stand-ins stay. opts: { magic, key } (module.json web.pak). */
  async load(base, opts = {}) {
    this.key = opts.key; this.magic = opts.magic;
    if (!base) return this;
    try {
      const r = await fetch(base + 'pak.json', { cache: 'no-cache' });
      if (!r.ok) return this;
      this.index = await r.json();
      this.base = base;
      if (!this.index.art) return this;
      const buf = await (await fetch(base + this.index.art.file)).arrayBuffer();
      const entries = await unpak(buf, undefined, this.key, this.magic);
      await Promise.all([...entries].map(async ([name, e]) => {
        if (!e.type.startsWith('image/')) return;
        const bmp = await decode(e.bytes, e.type);
        if (bmp) this.images.set(name, bmp);
      }));
      if (this.images.size) this.source = 'pak';
    } catch (err) {
      console.warn('OpenIzakaya: art pak not loaded, using stand-ins.', err && err.message);
    }
    return this;
  }

  /** The audio pak's entries (Map name → { type, bytes }), fetched on demand. */
  async loadAudio() {
    if (this.audio) return this.audio;
    if (!this.index || !this.index.audio) return null;
    try {
      const buf = await (await fetch(this.base + this.index.audio.file)).arrayBuffer();
      this.audio = await unpak(buf, undefined, this.key, this.magic);
    } catch (err) { console.warn('OpenIzakaya: audio pak not loaded.', err && err.message); this.audio = null; }
    return this.audio;
  }

  /** A music set's pak (music/<set>/1…4), fetched on demand. */
  async loadMusic(set) {
    this.music = this.music || new Map();
    if (this.music.has(set)) return this.music.get(set);
    const info = this.index && this.index.music && this.index.music[set];
    if (!info) return null;
    const p = fetch(this.base + info.file).then((r) => r.arrayBuffer()).then((b) => unpak(b, undefined, this.key, this.magic)).catch((err) => { console.warn('OpenIzakaya: music not loaded.', err && err.message); return null; });
    this.music.set(set, p);
    return p;
  }

  tile(name) { return this.images.get('tile/' + name) || this.standin('tile', name); }
  anim(name) { return this.images.get('anim/' + name) || this.standin('anim', name); }
  noren(side, frame) { return this.images.get(`noren/${side}${frame}`) || this.standin('noren', side + (frame % 4)); }

  /** A person's sprite frame: dir s/n/w/e, or walk frames we1…we8, ww1…ww8. A person with a
   *  "recolor" list ([[from, to], …] hex colours) gets the pack's sprite with those colours swapped,
   *  so one sprite can be two people (one regular's coat, another's grey temples, a walk-in's jacket). */
  sprite(person, frame) {
    if (person.sprite) {
      const img = this.images.get(`spr/${person.sprite}/${frame}`);
      if (img) return person.recolor && person.recolor.length ? this.recolored(img, person.recolor, `spr/${person.sprite}/${frame}`) : img;
    }
    return this.standin('person', frame, person);
  }

  recolored(img, pairs, key) {
    const k = key + ':' + JSON.stringify(pairs);
    let c = this.stand.get(k);
    if (c) return c;
    c = canvas32(img.width, img.height);
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    try {
      const d = g.getImageData(0, 0, img.width, img.height);
      const map = new Map(pairs.map(([a, b]) => [parseInt(a.slice(1), 16), parseInt(b.slice(1), 16)]));
      for (let i = 0; i < d.data.length; i += 4) {
        const v = (d.data[i] << 16) | (d.data[i + 1] << 8) | d.data[i + 2];
        const to = map.get(v);
        if (to !== undefined) { d.data[i] = to >> 16; d.data[i + 1] = (to >> 8) & 255; d.data[i + 2] = to & 255; }
      }
      g.putImageData(d, 0, 0);
    } catch { /* a tainted canvas cannot happen here: the images come from memory */ }
    this.stand.set(k, c);
    return c;
  }

  hasIcon(id) { return this.images.has('icon/' + id); }
  /** Draws a dish or drink icon (Japan Collection: Icons, 48 px) into a canvas, by whole pixels. */
  icon(canvas, id) {
    const img = this.images.get('icon/' + id);
    if (!img) return;
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, canvas.width, canvas.height);
    const k = Math.max(1, Math.floor(Math.min(canvas.width / img.width, canvas.height / img.height)));
    g.drawImage(img, Math.round((canvas.width - img.width * k) / 2), Math.round((canvas.height - img.height * k) / 2), img.width * k, img.height * k);
  }

  standin(kind, name, person) {
    const key = `${kind}:${name}:${person ? person.sprite || person.name?.en : ''}`;
    let c = this.stand.get(key);
    if (!c) { c = drawStandin(kind, name, person); this.stand.set(key, c); }
    return c;
  }

  /** Draws a person's portrait into a canvas (whole-pixel scaling only). The portrait pack has one
   *  expression per person, so a line's "face" (happy, sad, surprised, worried) only tints the
   *  background and the frame a little. */
  portrait(canvas, person, opts = {}) {
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const W = canvas.width, H = canvas.height;
    const tint = { happy: '#7a5a2c', sad: '#2c3f5a', surprised: '#6a5a6a', worried: '#4a3a5a' }[opts.face] || (opts.warm === false ? '#3a3346' : '#6a4a3a');
    const g = ctx.createRadialGradient(W / 2, H * 0.72, 4, W / 2, H * 0.72, W * 0.7);
    g.addColorStop(0, tint); g.addColorStop(1, '#2a2233');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const pr = person.portrait || { kind: 'bust' };
    if (pr.kind === 'image' && this.images.has(pr.name)) {
      let img = this.images.get(pr.name);
      if (pr.recolor && pr.recolor.length) img = this.recolored(img, pr.recolor, pr.name);
      const k = Math.max(1, Math.floor(Math.min(W / img.width, H / img.height)));
      ctx.drawImage(img, Math.round((W - img.width * k) / 2), H - img.height * k, img.width * k, img.height * k);
      if (opts.face && opts.face !== 'neutral') { ctx.strokeStyle = { happy: '#e9b45a', sad: '#7aa0d0', surprised: '#f1e6cc', worried: '#a08ad0' }[opts.face] || '#e9b45a'; ctx.lineWidth = Math.max(2, Math.floor(W / 48)); ctx.strokeRect(1, 1, W - 2, H - 2); }
      return;
    }
    if (pr.sprite && !person.sprite) person = { ...person, sprite: pr.sprite };
    // The bust: columns 4–28 and rows 0–26 of the 32 px sprite, scaled by whole pixels.
    const src = this.sprite(person, 's');
    const k = Math.max(1, Math.floor(Math.min(W / 24, H / 26)));
    ctx.drawImage(src, 4, 0, 24, 26, Math.round((W - 24 * k) / 2), H - 26 * k, 24 * k, 26 * k);
  }
}

async function decode(bytes, type) {
  const blob = new Blob([bytes], { type });
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(blob); } catch { /* fall through */ }
  }
  return null;
}

// ---------------------------------------------------------------- stand-ins (our own drawings)

export function canvas32(w = TILE, h = TILE) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return c;
}

function drawStandin(kind, name, person) {
  const c = canvas32();
  const g = c.getContext('2d');
  const R = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  if (kind === 'person') { drawPerson(g, name, person.standin || {}); return c; }
  if (kind === 'noren') {
    const sway = Number(String(name).slice(1)) % 4;
    R(0, 0, 32, 3, '#2b2230');
    for (let i = 0; i < 3; i++) R(2 + i * 10 + (i === 1 ? sway % 2 : 0), 3, 9, 22 - (i % 2) * 2, '#2c4d8a');
    R(6, 9, 20, 2, '#e8e0d0');
    return c;
  }
  if (kind === 'anim') {
    if (name.startsWith('Heater')) { R(8, 6, 16, 22, '#6c6f78'); R(10, 9, 12, 8, Number(name.slice(6) || 0) % 2 ? '#f0a35a' : '#e07b39'); return c; }
    R(0, 12, 32, 1, '#3a2a1a');
    const on = name.endsWith('1');
    for (let i = 0; i < 4; i++) R(3 + i * 8, 13, 3, 3, (i + (on ? 1 : 0)) % 2 ? '#f6d66b' : '#e9805a');
    return c;
  }
  // tiles
  const n = name;
  if (n.startsWith('Darkwood')) { R(0, 0, 32, 32, '#4a3020'); for (let y = 0; y < 32; y += 8) R(0, y, 32, 1, '#3a2416'); R((n.length * 7) % 28, 3, 1, 5, '#3a2416'); return c; }
  if (n.startsWith('Stonefloor')) { R(0, 0, 32, 32, '#4c5466'); R(0, 15, 32, 1, '#3a4152'); R(15, 0, 1, 15, '#3a4152'); R(7, 16, 1, 16, '#3a4152'); if (n.includes('top')) R(0, 0, 32, 2, '#2c3140'); return c; }
  if (n.startsWith('Paperwall')) { R(0, 0, 32, 32, '#e8dcc0'); for (let x = 0; x < 32; x += 8) R(x, 0, 1, 32, '#7a6248'); for (let y = 0; y < 32; y += 10) R(0, y, 32, 1, '#7a6248'); return c; }
  if (n.startsWith('Brickwall') || n === 'Posterwall' || n === 'Clockwall') {
    R(0, 0, 32, 32, '#7a3d2c');
    for (let y = 0; y < 32; y += 6) { R(0, y, 32, 1, '#5a2a1e'); for (let x = (y / 6) % 2 ? 4 : 0; x < 32; x += 8) R(x, y, 1, 6, '#5a2a1e'); }
    R(0, 26, 32, 6, '#4a2a1a');
    if (n.includes('window')) { const w = n.includes('large') ? 22 : 14; R((32 - w) / 2, 5, w, 14, '#1b2440'); R((32 - w) / 2, 11, w, 1, '#3a4a70'); }
    if (n === 'Posterwall') { R(9, 4, 14, 18, '#e8dcc0'); R(11, 7, 10, 2, '#c4432f'); R(11, 12, 10, 1, '#7a6248'); R(11, 15, 7, 1, '#7a6248'); }
    if (n === 'Clockwall') { R(11, 6, 10, 10, '#e8dcc0'); R(15, 8, 1, 4, '#222'); R(15, 11, 4, 1, '#222'); }
    return c;
  }
  if (n.startsWith('Rackbottle')) { R(4, 4, 24, 26, '#3b2616'); for (let y = 8; y < 30; y += 8) { R(5, y, 22, 1, '#5a3a24'); for (let x = 7; x < 26; x += 5) R(x, y - 5, 3, 5, ['#3f7a4a', '#c9c4b8', '#8e2a1f'][(x + y) % 3]); } return c; }
  if (n === 'Chair') { R(10, 10, 3, 13, '#3b2616'); R(10, 19, 12, 3, '#5a3a24'); R(11, 22, 2, 9, '#3b2616'); R(19, 22, 2, 9, '#3b2616'); return c; }
  if (n === 'Barstool') { R(10, 20, 12, 3, '#8e2a1f'); R(11, 19, 10, 1, '#c4432f'); R(15, 23, 2, 8, '#2b2230'); return c; }
  if (n.startsWith('Counter')) {
    // the top of the tile stays clear so seated people show above the counter, as in the pack's tile
    R(0, 18, 32, 7, '#8a6440'); R(0, 18, 32, 2, '#b08458'); R(0, 25, 32, 7, '#5a3a24'); R(0, 25, 32, 1, '#3b2616');
    if (n === 'Counterleft') R(0, 18, 2, 14, '#3b2616'); if (n === 'Counterright') R(30, 18, 2, 14, '#3b2616'); return c;
  }
  if (n === 'Bottleandcup') { R(10, 6, 5, 10, '#e8e0d0'); R(11, 3, 3, 3, '#e8e0d0'); R(18, 12, 5, 4, '#e8e0d0'); return c; }
  if (n === 'Cups') { R(8, 12, 5, 4, '#e8e0d0'); R(16, 12, 5, 4, '#e8e0d0'); return c; }
  if (n === 'Bottlegreen') { R(14, 4, 5, 12, '#3f7a4a'); R(15, 1, 3, 3, '#3f7a4a'); return c; }
  if (n === 'Sink') { R(3, 8, 26, 16, '#9aa3b5'); R(6, 11, 20, 10, '#6c7488'); return c; }
  if (n === 'Cratemilk') { R(4, 8, 24, 20, '#c4432f'); R(4, 14, 24, 1, '#8e2a1f'); R(4, 21, 24, 1, '#8e2a1f'); return c; }
  if (n === 'Umbrellareceptacle') { R(11, 10, 10, 18, '#6c7488'); R(13, 2, 2, 9, '#2c4d8a'); R(18, 4, 2, 7, '#8e2a1f'); return c; }
  if (n === 'Vasepurple') { R(12, 14, 8, 12, '#6a4a8a'); R(14, 6, 1, 8, '#3f7a4a'); R(17, 4, 1, 10, '#3f7a4a'); return c; }
  if (n === 'Welcomemat') { R(4, 16, 24, 10, '#3a3346'); return c; }
  return c;
}

/** A stand-in person: frame s/n/w/e or walk frames. */
function drawPerson(g, frame, s) {
  const skin = s.skin || '#e9c29b', hair = s.hair || '#2b2230', coat = s.coat || '#3a3346', band = s.band || '#c4432f';
  const R = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const walking = frame.startsWith('w') && frame.length > 1 && frame !== 'w';
  const step = walking ? Number(frame.slice(2)) % 4 : 0;
  const dir = walking ? (frame[1] === 'e' ? 'e' : 'w') : frame;
  // outline-ish body
  R(10, 15, 12, 12, '#15121d'); R(11, 16, 10, 11, coat); R(11, 16, 10, 2, band);
  // legs
  const l = step === 1 ? 1 : step === 3 ? -1 : 0;
  R(12, 27, 3, 4 + l, '#2b2230'); R(17, 27, 3, 4 - l, '#2b2230');
  // head
  R(10, 3, 12, 12, '#15121d'); R(11, 4, 10, 10, skin);
  if (dir === 'n') R(11, 4, 10, 10, hair);
  else {
    R(11, 4, 10, 4, hair);
    if (dir === 'w') R(17, 4, 4, 9, hair); else if (dir === 'e') R(11, 4, 4, 9, hair); else { R(11, 4, 2, 7, hair); R(19, 4, 2, 7, hair); }
    if (dir === 's') { R(13, 9, 2, 2, '#15121d'); R(17, 9, 2, 2, '#15121d'); }
    if (dir === 'e') R(18, 9, 2, 2, '#15121d');
    if (dir === 'w') R(12, 9, 2, 2, '#15121d');
  }
}
