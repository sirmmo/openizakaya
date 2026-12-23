// OpenIzakaya: the bar, drawn on a canvas in source pixels (tiles of 32 px, 4.5 rows), scaled by a
// whole number so the pixel art stays crisp. Rows: 0 the back wall with the door, 1–2 the guests'
// side (stools or chairs, then the counter or the tables), 3–4 the kitchen where the host works.
//
// The module's web.scene says what to draw (docs/FORMAT.md, "The scene"): the columns, where each
// seat is, the counter or the tables, the wall and floor tiles, the props, how upgrades show, each
// station's look and column, the plates' colours. Without it, a row counter with one stool per seat.
// Tile names are keys in the module's art pak; any name the pak lacks is drawn as a stand-in
// (web/art.js), so a module with no art at all still has a bar.

import { TILE } from './art.js';

const LANE_Y = 34, ROW_SEAT_Y = 58, HOST_Y = 100;

/** The scene description, with every default filled in. */
export function layoutOf(content) {
  const S = content.M.web.scene && typeof content.M.web.scene === 'object' ? content.M.web.scene : {};
  const n = content.venue.seats;
  const cols = S.cols || n + 4;
  const seats = S.seats || Array.from({ length: n }, (_, i) => ({ x: (i + 2) * TILE, y: ROW_SEAT_Y }));
  const stations = S.stations || {};
  const auto = {};
  const kitchen = [...content.stations.map((s) => s.id)];
  kitchen.forEach((id, i) => { auto[id] = stations[id] ?? 2 + i * 2; });
  auto.counter = stations.counter ?? Math.floor(cols / 2) - 1;
  const wall = S.wall || Array.from({ length: cols }, (_, c) => (c === 0 ? 'Paperwallleft' : c === 1 ? 'Paperwallright' : c === cols - 1 ? 'Brickwallrightedge' : c === 2 ? 'Brickwalllargewindow' : c === cols - 4 ? 'Brickwallsmallwindow' : 'Brickwallmiddle'));
  return {
    cols, W: cols * TILE, H: 4.5 * TILE, seats,
    counter: S.tables ? null : (S.counter || { from: 2, to: n + 1 }),
    tables: S.tables || null, // [{ c, r, w }]: table tops drawn with the counter tiles
    stools: S.stools ?? 'Barstool',
    stations: auto, looks: S.looks || {},
    wall, floor: S.floor || { row1: Array(cols).fill(''), row2: Array(cols).fill('') },
    windows: S.windows || [[2 * TILE + 5, 5, 22, 14], [(cols - 4) * TILE + 9, 5, 14, 14]],
    props: S.props || [], kitchenProps: S.kitchenProps || [], lights: S.lights || null,
    upgrades: S.upgrades || {}, plates: S.plates || {}, cups: S.cups || {}, door: { x: 4, bx: 28, by: 34, ...(S.door || {}) },
    hostCol: S.hostCol ?? 5, grillFish: S.grillFish || null,
  };
}

export class BarScene {
  constructor(canvas, art, content) {
    this.canvas = canvas; this.art = art; this.k = 3;
    this.L = layoutOf(content);
    this.W = this.L.W; this.H = this.L.H;
    this.door = this.L.door;
    this.actors = new Map(); this.emi = { x: this.L.hostCol * TILE, tx: this.L.hostCol * TILE, walk: 0 };
    this.t = 0; this.steam = [];
  }

  setScale(k) {
    this.k = k;
    this.canvas.width = this.W * k; this.canvas.height = Math.ceil(this.H * k);
  }

  seatPos(s) { return this.L.seats[s - 1] || { x: 0, y: ROW_SEAT_Y }; }
  stationCol(st) { return this.L.stations[st] ?? this.L.hostCol; }
  emiTo(col) { this.emi.tx = Math.max(1, Math.min(this.L.cols - 2, col)) * TILE; }
  emiToSeat(s) { this.emiTo(Math.round(this.seatPos(s).x / TILE)); }
  emiToDoor() { this.emiTo(2); }

  /** Keeps one actor per customer and gives it where it should be. */
  sync(N, content) {
    const seen = new Set();
    for (const id of N.order) {
      const c = N.custs[id];
      seen.add(id);
      let a = this.actors.get(id);
      if (!a) { a = { id, person: content.people[c.who], x: -TILE, y: LANE_Y, path: [], walk: 0, dir: 'e', alive: true }; this.actors.set(id, a); }
      const goal = this.goalOf(c);
      if (!a.goal || a.goal.x !== goal.x || a.goal.y !== goal.y) {
        a.goal = goal;
        a.path = [];
        if (Math.abs(a.y - LANE_Y) > 1) a.path.push({ x: a.x, y: LANE_Y });
        a.path.push({ x: goal.x, y: LANE_Y });
        if (goal.y !== LANE_Y) a.path.push(goal);
      }
      a.hidden = c.state === 'gone';
    }
    for (const id of [...this.actors.keys()]) if (!seen.has(id)) this.actors.delete(id);
  }

  goalOf(c) {
    const D = this.L.door.x;
    if (c.state === 'door') return { x: D, y: LANE_Y };
    if (c.state === 'seating') return { x: D + 18, y: LANE_Y };
    if (c.state === 'leaving' || c.state === 'gone' || c.state === 'out') return { x: -TILE, y: LANE_Y };
    const p = this.seatPos(c.seat);
    return { x: p.x, y: p.y };
  }

  /** Moves the actors; dt in seconds. */
  update(dt, reduced) {
    this.t += dt;
    const speed = reduced ? 1e6 : 70; // source px per second
    for (const a of this.actors.values()) {
      let budget = speed * dt;
      a.moving = false;
      while (budget > 0 && a.path.length) {
        const p = a.path[0];
        const dx = p.x - a.x, dy = p.y - a.y, d = Math.hypot(dx, dy);
        if (d <= budget) { a.x = p.x; a.y = p.y; a.path.shift(); budget -= d; }
        else { a.x += (dx / d) * budget; a.y += (dy / d) * budget; budget = 0; }
        a.moving = true;
        if (Math.abs(dx) > 0.5) a.dir = dx > 0 ? 'e' : 'w';
      }
      if (a.moving) a.walk += dt * 10;
    }
    const e = this.emi, dx = e.tx - e.x;
    if (Math.abs(dx) > 0.5) { const m = Math.sign(dx) * Math.min(Math.abs(dx), (reduced ? 1e6 : 90) * dt); e.x += m; e.walk += dt * 10; e.dir = dx > 0 ? 'e' : 'w'; e.moving = true; }
    else { e.x = e.tx; e.moving = false; }
  }

  draw(N, content, opts = {}) {
    const L = this.L;
    const COLS = L.cols, W = L.W, H = L.H;
    const g = this.canvas.getContext('2d');
    const k = this.k;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#0d0b14'; g.fillRect(0, 0, W, H);
    const art = this.art;
    const put = (img, c, r, dx = 0, dy = 0) => g.drawImage(img, Math.round(c * TILE + dx), Math.round(r * TILE + dy), TILE, TILE);
    const prop = (p) => put(p.anim ? art.anim(p.anim + (p.frames ? (Math.floor(slow * (p.fps || 5)) % p.frames || '') : '')) : art.tile(p.tile), p.c, p.r, p.dx || 0, p.dy || 0);
    const slow = opts.reduced ? 0 : this.t;
    const ups = opts.upgrades || [];
    const U = L.upgrades;
    // floors
    for (let c = 0; c < COLS; c++) {
      put(art.tile('Darkwoodmiddle' + (L.floor.row1[c] || '')), c, 1);
      put(art.tile('Darkwoodmiddle' + (L.floor.row2[c] || '')), c, 2);
      put(art.tile(c === 0 ? 'Stonefloortopleft' : c === COLS - 1 ? 'Stonefloortopright' : 'Stonefloortop'), c, 3);
      put(art.tile(c === 0 ? 'Stonefloorbottomleft' : c === COLS - 1 ? 'Stonefloorbottomright' : 'Stonefloorbottom'), c, 4);
    }
    // back wall; upgrades can change a wall tile (when the pak has it) or draw a mark
    const wall = [...L.wall];
    for (const [id, u] of Object.entries(U)) if (ups.includes(id) && u.wall !== undefined && art.has('tile/' + u.tile)) wall[u.wall] = u.tile;
    wall.forEach((w, c) => put(art.tile(w), c, 0));
    for (const [id, u] of Object.entries(U)) if (ups.includes(id) && u.mark && !(u.tile && art.has('tile/' + u.tile))) for (const [x, y, w, h, col] of u.mark) { g.fillStyle = col; g.fillRect(x, y, w, h); }
    if (opts.rain) this.drawRain(g, slow);
    if (opts.snow) this.drawSnow(g, slow);
    const nf = 1 + (Math.floor(slow * 6) % 15);
    if (!opts.closed) { put(art.noren('l', nf), 0, 0); put(art.noren('r', nf), 1, 0); }
    for (const p of L.props.filter((x) => x.r === 0 && !x.upgrade)) prop(p);
    const lit = Math.floor(slow * 1.5) % 2 ? '1' : '';
    const lights = L.lights || { from: 2, to: COLS - 2 };
    for (let c = lights.from; c < lights.to; c++) put(art.anim((c % 2 ? 'Rightlights' : 'Leftlights') + lit), c, 0, 0, -10);
    for (const p of L.props.filter((x) => x.r !== 0 || x.upgrade)) if (!p.upgrade || ups.includes(p.upgrade) || (p.title && !opts.upgrades)) prop(p);
    // stools, then people (sorted by y), then the counter hides their legs
    if (L.stools) for (const s of L.seats) put(art.tile(L.stools), s.x / TILE, 1, 0, 26 + (s.y - ROW_SEAT_Y));
    const actors = [...this.actors.values()].filter((a) => !a.hidden && a.x > -TILE + 1).sort((a, b) => a.y - b.y);
    for (const a of actors) {
      const seated = L.seats.some((s) => Math.abs(a.y - s.y) < 1 && Math.abs(a.x - s.x) < 1);
      const frame = a.moving ? `w${a.dir}${1 + (Math.floor(a.walk) % 8)}` : seated ? 's' : a.dir;
      g.drawImage(art.sprite(a.person, frame), Math.round(a.x), Math.round(a.y), TILE, TILE);
    }
    if (L.counter) {
      const { from, to } = L.counter;
      put(art.tile('Counterleft'), from, 2); for (let c = from + 1; c < to; c++) put(art.tile('Countermiddle'), c, 2); put(art.tile('Counterright'), to, 2);
    }
    for (const tb of L.tables || []) {
      put(art.tile('Counterleft'), tb.c, tb.r ?? 2); for (let c = tb.c + 1; c < tb.c + tb.w - 1; c++) put(art.tile('Countermiddle'), c, tb.r ?? 2); put(art.tile('Counterright'), tb.c + tb.w - 1, tb.r ?? 2);
    }
    // what is on the counter in front of each seat
    for (let s = 1; s <= L.seats.length; s++) {
      const c = N && N.custs[N.seats[s]];
      if (!c || !c.served.length) continue;
      const sp = this.seatPos(s);
      const drink = c.served.find((x) => content.items.get(x.item)?.kind === 'drink');
      const dish = [...c.served].reverse().find((x) => content.items.get(x.item)?.kind === 'dish');
      const dy = sp.y - ROW_SEAT_Y;
      if (drink) { const cup = L.cups[drink.item]; put(art.tile(cup ? cup.tile : 'Cups'), sp.x / TILE, 2, cup ? cup.dx ?? 0 : -6, 4 + dy); }
      if (dish) this.drawPlate(g, sp.x + 16, 2 * TILE + 13 + dy, dish.item);
    }
    // kitchen
    for (const p of L.kitchenProps) prop(p);
    this.drawStations(g, N, slow, content);
    // the host, from behind, facing the counter
    const e = this.emi;
    const ef = e.moving ? `w${e.dir}${1 + (Math.floor(e.walk) % 8)}` : 'n';
    g.drawImage(art.sprite(opts.emi, ef), Math.round(e.x), HOST_Y, TILE, TILE);
    this.drawSteam(g, N, slow, opts.reduced);
  }

  drawRain(g, t) {
    g.save();
    g.fillStyle = 'rgba(160,190,230,0.55)';
    for (const [x0, y0, w, h] of this.L.windows) {
      for (let i = 0; i < 7; i++) {
        const x = x0 + ((i * 7) % w);
        const y = y0 + ((t * 40 + i * 13) % h);
        g.fillRect(x, y, 1, 2);
      }
    }
    g.restore();
  }

  drawSnow(g, t) {
    g.save();
    g.fillStyle = 'rgba(240,244,255,0.85)';
    for (const [x0, y0, w, h] of this.L.windows) for (let i = 0; i < 6; i++) g.fillRect(x0 + ((i * 5 + Math.floor(t * 3)) % w), y0 + ((t * 9 + i * 11) % h), 1, 1);
    g.restore();
  }

  drawPlate(g, cx, cy, item) {
    g.fillStyle = '#15121d'; g.fillRect(cx - 6, cy - 1, 12, 5);
    g.fillStyle = '#e8e0d0'; g.fillRect(cx - 5, cy, 10, 3);
    g.fillStyle = this.L.plates[item] || '#c9a27a'; g.fillRect(cx - 3, cy - 1, 6, 2);
  }

  /** Each station drawn by its look: bath (flasks in hot water), grill, fryer, pot, machine (an espresso machine), tap, box. */
  drawStations(g, N, t, content) {
    const L = this.L;
    const by = (st) => N ? N.tickets.filter((k) => k.station === st && (k.state === 'cooking' || k.state === 'ready')) : [];
    const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    const y = 4 * TILE - 12;
    for (const st of content.stations) {
      const look = this.L.looks[st.id] || (['bath', 'grill', 'fryer', 'pot', 'machine', 'tap'].includes(st.id) ? st.id : 'box');
      const x = this.stationCol(st.id) * TILE + 4;
      const on = by(st.id);
      if (look === 'bath') {
        // a steel bath with flasks standing in it
        R(x - 1, y - 1, 58, 22, '#15121d'); R(x, y, 56, 20, '#8a93a6'); R(x + 3, y + 3, 50, 7, '#2c4d6a');
        on.forEach((k, i) => { R(x + 8 + i * 16, y - 7, 7, 11, '#15121d'); R(x + 9 + i * 16, y - 6, 5, 10, '#f1e6cc'); R(x + 10 + i * 16, y - 9, 3, 3, '#f1e6cc'); });
      } else if (look === 'grill') {
        R(x - 1, y - 1, 58, 22, '#15121d'); R(x, y, 56, 20, '#2b2230');
        R(x + 3, y + 3, 50, 8, on.length ? (Math.floor(t * 3) % 2 ? '#e9805a' : '#c4432f') : '#3a3346');
        for (let i = 0; i < 6; i++) R(x + 4 + i * 9, y + 3, 1, 8, '#15121d');
        on.forEach((k, i) => { if (L.grillFish ? L.grillFish.includes(k.item) : content.items.get(k.item)?.tags?.includes('fish')) { R(x + 8 + i * 22, y + 4, 16, 5, '#9aa3b5'); R(x + 8 + i * 22, y + 4, 16, 1, '#6c7488'); } else { R(x + 8 + i * 22, y + 5, 18, 1, '#e3c98f'); R(x + 11 + i * 22, y + 4, 4, 3, '#b0703a'); R(x + 17 + i * 22, y + 4, 4, 3, '#b0703a'); } });
      } else if (look === 'fryer') {
        R(x + 7, y - 1, 42, 22, '#15121d'); R(x + 8, y, 40, 20, '#9aa3b5'); R(x + 11, y + 3, 34, 8, '#d9b44a');
        if (on.length) for (let i = 0; i < 4; i++) R(x + 14 + ((i * 9 + Math.floor(t * 8)) % 30), y + 4 + (i % 2) * 3, 2, 2, '#fff3c4');
      } else if (look === 'pot') {
        R(x + 3, y - 1, 50, 22, '#15121d'); R(x + 4, y, 48, 20, '#6c7488'); R(x + 7, y + 3, 42, 9, '#b08458');
        for (let i = 0; i < 5; i++) R(x + 10 + i * 8, y + 5 + (i % 2) * 2, 5, 4, ['#f6f1e4', '#e3c98f', '#9aa3b5', '#f6f1e4', '#c9a27a'][i]);
        R(x + 28, y + 3, 1, 9, '#15121d');
      } else if (look === 'machine') {
        // an espresso machine: a chrome box, two group heads, cups under the ones working
        R(x + 3, y - 9, 50, 30, '#15121d'); R(x + 4, y - 8, 48, 28, '#b9c0cc'); R(x + 4, y - 8, 48, 4, '#e6e9ef');
        for (let i = 0; i < 2; i++) { R(x + 12 + i * 22, y + 2, 8, 4, '#2b2230'); if (on[i]) { R(x + 13 + i * 22, y + 10, 6, 5, '#f1e6cc'); R(x + 14 + i * 22, y + 7, 1, 3, '#7a4a1c'); } }
        R(x + 44, y - 6, 4, 4, on.length ? '#c4432f' : '#5a3a24');
      } else if (look === 'tap') {
        // a cask on its cradle with a brass tap
        R(x + 8, y - 6, 40, 26, '#15121d'); R(x + 9, y - 5, 38, 24, '#7a4a28'); R(x + 9, y + 1, 38, 2, '#3b2616'); R(x + 9, y + 11, 38, 2, '#3b2616');
        R(x + 26, y + 6, 4, 6, '#e9b45a'); if (on.length) R(x + 27, y + 12, 2, 4, '#9fae5a');
      } else {
        R(x + 3, y - 1, 50, 22, '#15121d'); R(x + 4, y, 48, 20, '#5a3a24'); R(x + 7, y + 3, 42, 6, on.length ? '#e9b45a' : '#3b2616');
      }
    }
  }

  drawSteam(g, N, t, reduced) {
    if (!N) return;
    const cooking = new Set(N.tickets.filter((k) => k.state === 'cooking').map((k) => k.station));
    g.save();
    for (const st of cooking) {
      const x0 = this.stationCol(st) * TILE + 28;
      for (let i = 0; i < 4; i++) {
        const ph = reduced ? i / 4 : ((t * 0.7 + i / 4) % 1);
        g.globalAlpha = 0.5 * (1 - ph);
        g.fillStyle = '#f1e6cc';
        g.fillRect(Math.round(x0 + Math.sin(ph * 6 + i) * 4 - 6 + i * 4), Math.round(4 * TILE - 16 - ph * 22), 2, 2);
      }
    }
    g.restore();
  }
}
