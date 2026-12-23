// OpenIzakaya: sound. Everything goes through Web Audio from bytes in memory (the audio pak), so
// there is never a file URL to save. Without the pak, short tones stand in for the interface
// sounds and there is no music. The rain is made here, from filtered noise.

// Music: sets of four stems of one loop, each set in its own small pak, fetched only when music is
// on and its season comes (module.json web.music: season → set). The stems start together and loop
// together; their volumes follow how full the counter is: the first alone in an empty bar, then
// the others as people sit down (setting "musicLayers"; off, all four play softly together).
const LAYER_AT = [0, 2, 4, 6]; // seated customers for each stem to come in
const LAYER_VOL = [0.22, 0.16, 0.16, 0.12];

export class Sound {
  configure(sets) { this.setOf = sets || {}; this.set = Object.values(this.setOf)[0] || null; }

  constructor() { this.setOf = {}; this.ctx = null; this.buffers = new Map(); this.music = null; this.rainNode = null; this.settings = {}; this.set = null; this.seated = 0; this.mode = 'night'; this.sets = new Map(); }

  /** Call from a user gesture (browsers only allow audio after one). */
  async unlock(art) {
    this.art = art;
    if (!this.ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.8; this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') { try { await this.ctx.resume(); } catch { /* ignore */ } }
    if (art && !this.loading) {
      this.loading = art.loadAudio().then(async (entries) => {
        if (!entries) return;
        for (const [name, e] of entries) {
          try { this.buffers.set(name, await this.ctx.decodeAudioData(e.bytes.slice().buffer)); } catch { /* skip */ }
        }
        this.apply(this.settings);
      });
    }
  }

  apply(s) {
    this.settings = s;
    if (!this.ctx) return;
    this.setMusic(!!s.music && this.wantMusic);
    this.setRain(!!s.rain && this.wantRain);
    this.mix();
  }

  play(name) {
    if (!this.ctx || !this.settings.sound) return;
    const b = this.buffers.get('sfx/' + name);
    if (b) {
      const src = this.ctx.createBufferSource(); src.buffer = b;
      const gn = this.ctx.createGain(); gn.gain.value = 0.5;
      src.connect(gn).connect(this.master); src.start();
      return;
    }
    const tones = { tap: [660, 0.05], cup: [990, 0.12], ready: [784, 0.25], note: [523, 0.3], coin: [1320, 0.1], door: [392, 0.2] };
    const [f, d] = tones[name] || [600, 0.05];
    const o = this.ctx.createOscillator(), gn = this.ctx.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    gn.gain.setValueAtTime(0.12, this.ctx.currentTime); gn.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + d);
    o.connect(gn).connect(this.master); o.start(); o.stop(this.ctx.currentTime + d + 0.02);
  }

  wantBoth(music, rain) { this.wantMusic = music; this.wantRain = rain; this.apply(this.settings); }

  /** The season decides the set; mode 'sunday' keeps it to piano and pads. */
  season(season, mode = 'night') {
    const set = this.setOf[season] || Object.values(this.setOf)[0] || null;
    this.mode = mode;
    if (set !== this.set) { this.set = set; if (this.music) { this.stopMusic(); } }
    this.apply(this.settings);
  }

  /** How many people sit at the counter: the music thickens as it fills. */
  layers(seated) {
    if (seated === this.seated) return;
    this.seated = seated;
    this.mix();
  }

  async loadSet(set) {
    if (this.sets.has(set)) return this.sets.get(set);
    const p = (async () => {
      const entries = this.art && await this.art.loadMusic(set);
      if (!entries) return null;
      const out = [];
      for (let i = 1; i <= 4; i++) {
        const e = entries.get(`music/${set}/${i}`);
        if (!e) return null;
        try { out.push(await this.ctx.decodeAudioData(e.bytes.slice().buffer)); } catch { return null; }
      }
      return out;
    })();
    this.sets.set(set, p);
    return p;
  }

  async setMusic(on) {
    if (!on) { this.stopMusic(); return; }
    if (this.music || this.starting) return;
    this.starting = true;
    const want = this.set;
    const bufs = await this.loadSet(want);
    this.starting = false;
    if (!bufs || want !== this.set || this.music || !(this.settings.music && this.wantMusic)) return;
    const len = Math.min(...bufs.map((b) => b.duration));
    const t0 = this.ctx.currentTime + 0.1;
    const nodes = bufs.map((b) => {
      const src = this.ctx.createBufferSource(); src.buffer = b; src.loop = true; src.loopStart = 0; src.loopEnd = len;
      const gn = this.ctx.createGain(); gn.gain.value = 0;
      src.connect(gn).connect(this.master); src.start(t0);
      return { src, gn };
    });
    this.music = { set: want, nodes };
    this.mix();
  }

  stopMusic() {
    if (!this.music) return;
    for (const n of this.music.nodes) { try { n.gn.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4); n.src.stop(this.ctx.currentTime + 2); } catch { /* ignore */ } }
    this.music = null;
  }

  mix() {
    if (!this.music || !this.ctx) return;
    const layered = this.settings.musicLayers !== false;
    this.music.nodes.forEach((n, i) => {
      let v = LAYER_VOL[i];
      if (layered) {
        const need = this.mode === 'sunday' ? (i <= 1 ? 0 : 99) : LAYER_AT[i];
        if (this.seated < need) v = 0;
      } else v *= 0.8;
      n.gn.gain.setTargetAtTime(v, this.ctx.currentTime, 1.5);
    });
  }

  setRain(on) {
    if (on && !this.rainNode) {
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
      const gn = this.ctx.createGain(); gn.gain.value = 0.05;
      src.connect(f).connect(gn).connect(this.master); src.start();
      this.rainNode = src;
    } else if (!on && this.rainNode) { try { this.rainNode.stop(); } catch { /* ignore */ } this.rainNode = null; }
  }
}
