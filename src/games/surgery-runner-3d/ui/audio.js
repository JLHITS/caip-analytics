import { SONGS } from './songs.js';

/** All sound is synthesised: no audio files to download. */
const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = (n) => 12 * (Number(n.at(-1)) + 1) + NAMES[n[0]] + (n[1] === '#' ? 1 : n[1] === 'b' ? -1 : 0);
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const CHORD = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  7: [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  M7: [0, 4, 7, 11],
  dim: [0, 3, 6],
  sus: [0, 5, 7],
  add9: [0, 4, 7, 14],
};
const chord = (name) => {
  const m = /^([A-G][#b]?)(.*)$/.exec(name);
  const root = midi(`${m[1]}3`);
  return { root, notes: (CHORD[m[2]] || CHORD['']).map((i) => root + i) };
};

/** "G4:3 C5:2 -:4 | ..." becomes notes with a start step and a length. */
export function parseLead(text, steps) {
  const notes = [];
  text.split('|').forEach((bar, b) => {
    let at = b * steps;
    bar
      .trim()
      .split(/\s+/)
      .forEach((tok) => {
        const [n, len] = tok.split(':');
        if (n !== '-') notes.push({ at, m: midi(n), len: Number(len) });
        at += Number(len);
      });
  });
  return notes;
}
export function parseSong(s) {
  const steps = s.steps || 16;
  const chords = s.chords.split(/\s*\|\s*/).map((bar) => bar.trim().split(/\s+/).map(chord));
  return {
    ...s,
    steps,
    bars: chords.length,
    chords,
    notes: parseLead(s.lead, steps),
    counter: s.counter ? parseLead(s.counter, steps) : null,
  };
}

/**
 * Hard mode's arrangement. Songs in a major key drop to the minor on the same
 * root, everything sinks and slows, and most of the drums stay in bed.
 */
export function gloomier(song) {
  const key = song.chords[0][0];
  const major = key.notes[1] - key.root === 4;
  const flat = (m) => ([4, 9, 11].includes((((m - key.root) % 12) + 12) % 12) ? m - 1 : m) - 3;
  const sink = major ? flat : (m) => m - 3;
  const lower = (notes) => notes?.map((n) => ({ ...n, m: sink(n.m) })) ?? null;
  return {
    ...song,
    bpm: song.bpm * 0.84,
    wet: Math.min(1, (song.wet ?? 0.5) + 0.3),
    comp: song.comp === 'stab' ? 'pad' : song.comp,
    harmony: 0,
    drums: song.drums && { k: song.drums.k, s: song.drums.s },
    chords: song.chords.map((bar) => bar.map((c) => ({ root: sink(c.root), notes: c.notes.map(sink) }))),
    notes: lower(song.notes),
    counter: lower(song.counter),
  };
}

export class Sound {
  constructor({ music = true, sfx = true } = {}) {
    this.on = { music, sfx };
    this.rate = 1;
    this.songs = {};
  }

  /** Browsers only allow sound after a click or a key press. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      this.ctx = new Ctx();
    } catch {
      return;
    }
    const c = this.ctx;
    const out = c.createDynamicsCompressor();
    out.threshold.value = -16;
    out.ratio.value = 5;
    out.connect(c.destination);
    this.musicBus = c.createGain();
    this.musicBus.gain.value = this.on.music ? 0.34 : 0;
    this.dull = c.createBiquadFilter();
    this.dull.type = 'lowpass';
    this.musicBus.connect(this.dull);
    this.dull.connect(out);
    this.sfxBus = c.createGain();
    this.sfxBus.gain.value = this.on.sfx ? 0.5 : 0;
    this.sfxBus.connect(out);
    const len = c.sampleRate * 1.6;
    const ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    }
    this.reverb = c.createConvolver();
    this.reverb.buffer = ir;
    const wet = c.createGain();
    wet.gain.value = 0.22;
    this.reverb.connect(wet);
    wet.connect(this.musicBus);
    const n = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const nd = n.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.noise = n;
    // A steady rain, silent until hard mode asks for it.
    this.rain = c.createGain();
    this.rain.gain.value = 0;
    this.rain.connect(this.sfxBus);
    [
      ['lowpass', 520, 0.5],
      ['highpass', 3800, 0.16],
    ].forEach(([type, f, gain], i) => {
      const s = c.createBufferSource();
      s.buffer = n;
      s.loop = true;
      s.playbackRate.value = 0.93 + i * 0.11;
      const q = c.createBiquadFilter();
      q.type = type;
      q.frequency.value = f;
      const g = c.createGain();
      g.gain.value = gain;
      s.connect(q);
      q.connect(g);
      g.connect(this.rain);
      s.start();
    });
    this.weather();
    this.timer = setInterval(() => this.schedule(), 60);
    if (this.want) this.play(this.want);
  }

  set(kind, on) {
    this.on[kind] = on;
    const bus = kind === 'music' ? this.musicBus : this.sfxBus;
    if (bus) bus.gain.setTargetAtTime(on ? (kind === 'music' ? 0.34 : 0.5) : 0, this.ctx.currentTime, 0.05);
  }
  duck(on) {
    if (this.musicBus && this.on.music) this.musicBus.gain.setTargetAtTime(on ? 0.12 : 0.34, this.ctx.currentTime, 0.12);
  }

  /** Hard mode on or off. Whatever is playing picks up again in the new mood. */
  setGloom(on) {
    if (on === this.gloom) return;
    this.gloom = on;
    this.songs = {};
    this.weather();
    if (this.want) this.play(this.want);
  }
  weather() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.dull.frequency.setTargetAtTime(this.gloom ? 2300 : 20000, t, 0.2);
    this.rain.gain.setTargetAtTime(this.gloom ? 0.2 : 0, t, 0.6);
  }

  // ----- Music -----
  play(key) {
    this.want = key;
    this.rate = 1;
    if (!this.ctx) return;
    this.voice?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.09);
    this.song = null;
    if (!key) return;
    this.song = this.songs[key] ||= this.gloom ? gloomier(parseSong(SONGS[key])) : parseSong(SONGS[key]);
    this.voice = this.ctx.createGain();
    this.voice.connect(this.musicBus);
    const send = this.ctx.createGain();
    send.gain.value = this.song.wet ?? 0.5;
    this.voice.connect(send);
    send.connect(this.reverb);
    this.step = 0;
    this.next = this.ctx.currentTime + 0.12;
  }

  schedule() {
    const s = this.song;
    if (!s || !this.ctx || this.ctx.state !== 'running') return;
    if (this.next < this.ctx.currentTime - 0.4) this.next = this.ctx.currentTime + 0.05; // the tab was asleep
    while (this.next < this.ctx.currentTime + 0.22) {
      const len = 60 / (s.bpm * this.rate) / 4;
      const swing = s.swing && this.step % 2 ? len * s.swing : 0;
      this.tick(s, this.step, this.next + swing, len);
      this.next += len;
      this.step += 1;
      if (this.step >= s.steps * s.bars * 2) this.step = 0;
    }
  }

  tick(s, step, t, len) {
    const total = s.steps * s.bars;
    const pos = step % total;
    const second = step >= total;
    const at = pos % s.steps;
    const bar = s.chords[Math.floor(pos / s.steps)];
    const c = bar[Math.min(bar.length - 1, Math.floor((at / s.steps) * bar.length))];
    s.notes.forEach((n) => {
      if (n.at === pos) {
        this.tone(second && s.voice2 ? s.voice2 : s.voice, n.m + (s.shift || 0), t, n.len * len * 0.94, 0.2 * (s.vol || 1));
        if (second && s.harmony) this.tone(s.voice, n.m + s.harmony, t, n.len * len * 0.9, 0.08);
      }
    });
    if (s.counter && second)
      s.counter.forEach((n) => {
        if (n.at === pos) this.tone('flute', n.m, t, n.len * len * 0.94, 0.12);
      });
    // Bass
    const half = s.steps / 2;
    const low = c.root - 12;
    const b = (m, l, v = 0.26) => this.tone('bass', m, t, l * len * 0.9, v);
    if (s.bass === 'oom' && at % half === 0) b(at ? low + (c.notes[2] - c.root) - (low > 41 ? 12 : 0) : low, 3);
    if (s.bass === 'drive' && at % 2 === 0) b(at % 8 === 6 ? low + 12 : low, 1.7, 0.22);
    if (s.bass === 'gallop' && at % 4 !== 1) b(low, 1, 0.22);
    if (s.bass === 'long' && at === 0) b(low, s.steps, 0.24);
    if (s.bass === 'walk' && at % 4 === 0)
      b(low + [0, c.notes[1] - c.root, c.notes[2] - c.root, c.notes[1] - c.root][(at / 4) % 4], 3.2, 0.24);
    if (s.bass === 'pulse' && at % 4 === 2) b(low, 1.6, 0.24);
    // Chords
    if (s.comp === 'stab' && at % 4 === 2) c.notes.forEach((m) => this.tone('pluck', m + 12, t, len * 1.4, 0.055));
    if (s.comp === 'arp' && at % 2 === 0)
      this.tone('pluck', c.notes[(at / 2) % c.notes.length] + 12 + (at % 8 >= 6 ? 12 : 0), t, len * 2, 0.09);
    if (s.comp === 'pad' && at % (s.steps / bar.length) === 0)
      c.notes.forEach((m) => this.tone('pad', m + 12, t, (len * s.steps) / bar.length, 0.05));
    if (s.comp === 'organ' && at % (s.steps / bar.length) === 0)
      c.notes.forEach((m) => this.tone('organ', m, t, (len * s.steps) / bar.length, 0.05));
    if (s.comp === 'bells' && at % 4 === 0) this.tone('bell', c.notes[(at / 4) % c.notes.length] + 24, t, len * 4, 0.05);
    // Drums, one character per step
    const d = s.drums || {};
    if (d.k?.[at] === 'x') this.drum('kick', t, 0.5);
    if (d.s?.[at] === 'x') this.drum('snare', t, 0.22);
    if (d.h?.[at] === 'x') this.drum('hat', t, 0.07);
    if (d.w?.[at] === 'x') this.drum('wood', t, 0.12);
    if (d.c?.[at] === 'x') this.drum('clank', t, 0.07);
  }

  osc(type, f, t, dur, gain, { to, detune = 0, attack = 0.006, release = 0.05, dest, filter } = {}) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
    o.detune.value = detune;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.setValueAtTime(gain, Math.max(t + attack, t + dur - release));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
    let node = o;
    if (filter) {
      const q = c.createBiquadFilter();
      q.type = 'lowpass';
      q.frequency.setValueAtTime(filter[0], t);
      q.frequency.exponentialRampToValueAtTime(filter[1], t + (filter[2] || dur));
      q.Q.value = filter[3] || 1;
      node.connect(q);
      node = q;
    }
    node.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + release + 0.03);
    return { o, g };
  }

  tone(voice, m, t, dur, v) {
    const f = hz(m);
    const dest = this.voice;
    const decay = (type, ff, vol, life) => {
      const c = this.ctx;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type;
      o.frequency.value = ff;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + life);
      o.connect(g);
      g.connect(dest);
      o.start(t);
      o.stop(t + life + 0.02);
    };
    switch (voice) {
      case 'bass':
        this.osc('triangle', f, t, dur, v, { dest });
        this.osc('square', f, t, dur * 0.7, v * 0.14, { dest, filter: [900, 200] });
        break;
      case 'pluck':
        decay('triangle', f, v * 1.4, 0.28);
        decay('square', f, v * 0.2, 0.09);
        break;
      case 'marimba':
        decay('sine', f, v * 1.6, 0.42);
        decay('sine', f * 3.98, v * 0.45, 0.09);
        break;
      case 'bell':
        decay('sine', f, v * 1.3, 1.1);
        decay('sine', f * 2.76, v * 0.45, 0.5);
        decay('sine', f * 5.4, v * 0.16, 0.2);
        break;
      case 'brass':
        for (const d of [-7, 7])
          this.osc('sawtooth', f, t, dur, v * 0.42, {
            dest,
            detune: d,
            attack: 0.02,
            filter: [700 + f * 1.4, 1800 + f * 1.5, 0.09, 1.4],
          });
        break;
      case 'flute': {
        const { o } = this.osc('sine', f, t, dur, v * 0.95, { dest, attack: 0.035, release: 0.07 });
        this.vibrato(o, t, dur, f * 0.008);
        this.osc('triangle', f * 2, t, dur, v * 0.12, { dest, attack: 0.04 });
        break;
      }
      case 'pad':
        for (const d of [-6, 6])
          this.osc('sawtooth', f, t, dur, v * 0.6, { dest, detune: d, attack: dur * 0.25, release: 0.25, filter: [500, 1100] });
        break;
      case 'organ':
        [1, 2, 3, 4].forEach((k, i) =>
          this.osc('sine', f * k, t, dur, (v * 0.9) / (i + 1), { dest, attack: 0.02, release: 0.06 }),
        );
        break;
      default: {
        const { o } = this.osc('square', f, t, dur, v * 0.42, {
          dest,
          attack: 0.008,
          filter: [Math.min(9000, f * 7), Math.min(6000, f * 3)],
        });
        if (dur > 0.25) this.vibrato(o, t, dur, f * 0.007);
        this.osc('triangle', f, t, dur, v * 0.5, { dest });
      }
    }
  }

  vibrato(o, t, dur, depth) {
    const l = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    l.frequency.value = 5.6;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(depth, t + Math.min(dur, 0.3));
    l.connect(g);
    g.connect(o.frequency);
    l.start(t);
    l.stop(t + dur + 0.1);
  }

  hiss(t, dur, gain, { type = 'highpass', from = 6000, to, dest = this.sfxBus, q = 0.7 } = {}) {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(dest);
    s.start(t, Math.random() * 0.8);
    s.stop(t + dur + 0.02);
  }

  drum(kind, t, v) {
    const dest = this.voice;
    if (kind === 'kick') {
      const c = this.ctx;
      const o = c.createOscillator();
      const g = c.createGain();
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(44, t + 0.12);
      g.gain.setValueAtTime(v, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g);
      g.connect(dest);
      o.start(t);
      o.stop(t + 0.22);
    } else if (kind === 'snare') {
      this.hiss(t, 0.13, v, { from: 1700, dest });
      this.osc('triangle', 210, t, 0.05, v * 0.6, { to: 150, dest });
    } else if (kind === 'hat') this.hiss(t, 0.035, v, { from: 8500, dest });
    else if (kind === 'wood') this.osc('sine', 920, t, 0.025, v, { to: 700, dest });
    else this.osc('square', 1480, t, 0.03, v, { to: 1300, dest });
  }

  // ----- Effects -----
  sfx(name, o = {}) {
    if (!this.ctx || !this.on.sfx || this.ctx.state !== 'running') return;
    // Two identical sounds in the same instant are just a louder click.
    const now = this.ctx.currentTime;
    this.last ||= {};
    if (now - (this.last[name] || 0) < 0.03) return;
    this.last[name] = now;
    const t = now + 0.003;
    const d = { dest: this.sfxBus };
    const T = (type, f, at, dur, g, x) => this.osc(type, f, t + at, dur, g, { ...d, ...x });
    const run = (notes, gap, type, g, dur = 0.09) => notes.forEach((m, i) => T(type, hz(m), i * gap, dur, g));
    switch (name) {
      case 'jump':
        T('square', 300, 0, 0.13, 0.1, { to: 640, filter: [2600, 1600] });
        break;
      case 'doubleJump':
        T('square', 420, 0, 0.14, 0.1, { to: 980, filter: [3000, 2000] });
        break;
      case 'wallJump':
        T('square', 360, 0, 0.1, 0.1, { to: 760, filter: [2600, 1600] });
        this.hiss(t, 0.05, 0.1, { from: 1800 });
        break;
      case 'swim':
        T('sine', 230, 0, 0.13, 0.22, { to: 480 });
        break;
      case 'land':
        this.hiss(t, 0.05, 0.1, { type: 'lowpass', from: 700 });
        break;
      case 'skid':
        this.hiss(t, 0.06, 0.07, { type: 'bandpass', from: 2600, q: 3 });
        break;
      case 'poundStart':
        T('triangle', 700, 0, 0.16, 0.18, { to: 260 });
        break;
      case 'pound':
        T('sine', 130, 0, 0.2, 0.6, { to: 40 });
        this.hiss(t, 0.16, 0.32, { type: 'lowpass', from: 1300, to: 200 });
        break;
      case 'stomp':
        T('square', 210 + (o.combo || 1) * 45, 0, 0.08, 0.14, { to: 90 });
        T('sine', 520 + (o.combo || 1) * 90, 0.02, 0.09, 0.2, { to: 880 + (o.combo || 1) * 90 });
        break;
      case 'foe':
        T('square', 480, 0, 0.13, 0.12, { to: 110 });
        break;
      case 'kick':
        T('triangle', 620, 0, 0.07, 0.24, { to: 240 });
        break;
      case 'coin':
        T('square', 988, 0, 0.05, 0.085);
        T('square', 1319, 0.055, 0.2, 0.085, { release: 0.14 });
        break;
      case 'rx':
        run([72, 76, 79, 84], 0.045, 'triangle', 0.18, 0.07);
        break;
      case 'crate':
        this.hiss(t, 0.14, 0.3, { type: 'bandpass', from: 1300, to: 380, q: 0.9 });
        T('square', 160, 0, 0.06, 0.12, { to: 80 });
        break;
      case 'bump':
        T('triangle', 170, 0, 0.07, 0.3, { to: 110 });
        break;
      case 'power':
        run([67, 71, 74, 79, 83, 86], 0.055, 'square', 0.085, 0.08);
        break;
      case 'powerHour':
        run([60, 64, 67, 72, 76, 79, 84, 88], 0.045, 'square', 0.1, 0.09);
        break;
      case 'life':
        run([76, 79, 88, 84, 86, 91], 0.085, 'square', 0.095, 0.08);
        break;
      case 'card':
        run([79, 83, 86, 91], 0.075, 'triangle', 0.24, 0.13);
        break;
      case 'hurt':
        T('sawtooth', 420, 0, 0.26, 0.17, { to: 120, filter: [2200, 500] });
        break;
      case 'death':
        [71, 77, 77, 76, 74, 72].forEach((m, i) => T('square', hz(m), 0.3 + i * 0.14, 0.13, 0.11));
        T('sawtooth', 500, 0, 0.25, 0.15, { to: 90 });
        break;
      case 'spring':
        T('sine', 240, 0, 0.26, 0.3, { to: 1000 });
        T('triangle', 480, 0.02, 0.2, 0.12, { to: 1500 });
        break;
      case 'check':
        run([72, 76, 79], 0.09, 'triangle', 0.25, 0.12);
        break;
      case 'goal':
        run([67, 72, 76, 79, 84, 88, 91], 0.07, 'square', 0.1, 0.1);
        break;
      case 'warp':
        T('sine', 640, 0, 0.5, 0.22, { to: 110 });
        this.hiss(t, 0.5, 0.1, { type: 'bandpass', from: 1600, to: 300, q: 2 });
        break;
      case 'ring':
        [0, 0.07, 0.14].forEach((a) => T('square', a === 0.07 ? 1050 : 1320, a, 0.05, 0.045));
        break;
      case 'fax':
        [0, 0.06, 0.12, 0.18].forEach((a, i) => T('square', 700 + i * 170, a, 0.045, 0.05));
        break;
      case 'fire':
        T('triangle', 900, 0, 0.09, 0.2, { to: 1500 });
        break;
      case 'pillPop':
        T('sine', 1200, 0, 0.05, 0.14, { to: 500 });
        break;
      case 'chip':
        T('square', 900, 0, 0.05, 0.08, { to: 600 });
        break;
      case 'slam':
        T('sine', 95, 0, 0.28, 0.7, { to: 34 });
        this.hiss(t, 0.22, 0.34, { type: 'lowpass', from: 900, to: 140 });
        break;
      case 'creak':
        T('sawtooth', 130, 0, 0.16, 0.08, { to: 96, filter: [900, 500] });
        break;
      case 'roar':
        T('sawtooth', 95, 0, 0.7, 0.36, { to: 52, filter: [900, 260], attack: 0.05 });
        T('sawtooth', 143, 0, 0.6, 0.18, { to: 70, filter: [1200, 300], attack: 0.05 });
        this.hiss(t, 0.6, 0.14, { type: 'bandpass', from: 700, to: 240, q: 0.8 });
        break;
      case 'bossHit':
        T('square', 190, 0, 0.28, 0.24, { to: 60 });
        run([67, 74, 79], 0.05, 'square', 0.11);
        this.hiss(t, 0.2, 0.28, { from: 1200 });
        break;
      case 'boom':
        T('sine', 110, 0, 0.26, 0.5, { to: 36 });
        this.hiss(t, 0.3, 0.3, { type: 'lowpass', from: 1700, to: 200 });
        break;
      case 'bossGone':
        T('sine', 160, 0, 0.8, 0.7, { to: 30 });
        this.hiss(t, 0.9, 0.42, { type: 'lowpass', from: 3600, to: 120 });
        break;
      case 'heart':
        [60, 64, 67, 72, 76, 79, 84].forEach((m, i) => {
          T('triangle', hz(m), i * 0.07, 1.2 - i * 0.07, 0.13, { release: 0.5 });
          T('sine', hz(m + 12), i * 0.07, 1 - i * 0.07, 0.07, { release: 0.5 });
        });
        break;
      case 'win':
        [
          [67, 0],
          [67, 0.13],
          [67, 0.26],
          [72, 0.4],
          [76, 0.62],
          [79, 0.84],
          [84, 1.06],
        ].forEach(([m, a]) => {
          T('square', hz(m), a, a > 1 ? 0.7 : 0.12, 0.1);
          T('triangle', hz(m - 8), a, a > 1 ? 0.7 : 0.12, 0.14);
        });
        break;
      case 'over':
        [67, 63, 60, 55].forEach((m, i) => T('triangle', hz(m), i * 0.26, 0.3, 0.25));
        break;
      case 'step':
        T('triangle', 520, 0, 0.03, 0.09, { to: 340 });
        break;
      case 'move':
        T('triangle', 700, 0, 0.035, 0.14);
        break;
      case 'select':
        T('square', 660, 0, 0.05, 0.08);
        T('square', 990, 0.05, 0.11, 0.08);
        break;
      case 'back':
        T('square', 620, 0, 0.05, 0.07);
        T('square', 415, 0.05, 0.1, 0.07);
        break;
      case 'locked':
        T('square', 170, 0, 0.09, 0.1);
        T('square', 140, 0.1, 0.13, 0.1);
        break;
      case 'enter':
        run([60, 67, 72, 79, 84], 0.06, 'triangle', 0.24, 0.1);
        break;
      case 'tally':
        T('square', 1175, 0, 0.03, 0.06);
        break;
      case 'star':
        run([79, 84, 91], 0.05, 'square', 0.1, 0.09);
        break;
      case 'charged':
        run([79, 83, 86, 91, 95], 0.05, 'triangle', 0.2, 0.09);
        break;
      case 'powerEmpty':
        T('square', 190, 0, 0.06, 0.08);
        T('square', 160, 0.07, 0.09, 0.08);
        break;
      case 'powerEnd':
        T('sine', 700, 0, 0.18, 0.14, { to: 280 });
        break;
      case 'powerUse':
        this.powerSound(o.kind, t, T, run);
        break;
      case 'pulse':
        // Lub-dub, bigger each time.
        T('sine', 92 - (o.n || 0) * 8, 0, 0.16, 0.6, { to: 40 });
        T('sine', 74 - (o.n || 0) * 6, 0.14, 0.2, 0.5, { to: 34 });
        break;
      case 'shock':
        this.hiss(t, 0.35, 0.34, { from: 3200, to: 900 });
        T('sawtooth', 1400, 0, 0.22, 0.14, { to: 90 });
        T('sine', 70, 0.02, 0.3, 0.5, { to: 32 });
        break;
      case 'audit':
        T('square', 1320, 0, 0.03, 0.06);
        T('square', 1760, 0.035, 0.07, 0.06);
        break;
      case 'bubbleHit':
        T('sine', 190, 0, 0.22, 0.34, { to: 420 });
        T('sine', 300, 0.09, 0.16, 0.18, { to: 210 });
        break;
      case 'bubblePop':
        this.hiss(t, 0.09, 0.4, { from: 1400 });
        T('sine', 900, 0, 0.07, 0.24, { to: 140 });
        this.hiss(t + 0.08, 0.5, 0.12, { type: 'bandpass', from: 2400, to: 500, q: 2 });
        break;
      case 'horde':
        // A shuffle of wet shoes. A rush brings the bell for the doors.
        [0, 0.09, 0.17, 0.27, 0.34].forEach((a) => this.hiss(t + a, 0.05, 0.09, { type: 'lowpass', from: 480 }));
        if (o.rush) [0, 0.22, 0.44].forEach((a) => T('square', 880, a, 0.14, 0.05, { filter: [2400, 1800] }));
        break;
      case 'memo':
        T('square', 520, 0, 0.09, 0.07);
        T('square', 390, 0.1, 0.14, 0.07);
        break;
      case 'thunder':
        this.hiss(t, 2.6, 0.5, { type: 'lowpass', from: 420, to: 60 });
        this.hiss(t + 0.35, 1.9, 0.3, { type: 'lowpass', from: 260, to: 50 });
        T('sine', 52, 0.05, 1.3, 0.3, { to: 28, attack: 0.2, release: 0.6 });
        break;
      case 'shatter':
        this.hiss(t, 0.9, 0.4, { from: 2600, to: 7000 });
        T('sine', 180, 0, 0.9, 0.6, { to: 28 });
        run([91, 86, 82, 77, 72], 0.07, 'square', 0.08);
        break;
      default:
        break;
    }
  }

  powerSound(kind, t, T, run) {
    switch (kind) {
      case 'heartbeat':
        this.hiss(t, 0.3, 0.14, { type: 'bandpass', from: 500, to: 1500, q: 1.2 }); // the deep breath
        break;
      case 'jab':
        T('sawtooth', 240, 0, 0.42, 0.13, { to: 1500, filter: [1800, 5200] });
        this.hiss(t, 0.45, 0.26, { type: 'bandpass', from: 900, to: 4200, q: 1.4 });
        break;
      case 'storm':
        for (let i = 0; i < 9; i++) T('triangle', 900 + ((i * 7) % 5) * 180, i * 0.045, 0.03, 0.14, { to: 1500 });
        break;
      case 'shock':
        T('sine', 500, 0, 0.2, 0.16, { to: 2400 }); // charging
        break;
      case 'hold':
        // Every hold tune ever written, all at once.
        [72, 76, 79, 76, 74, 77, 81, 77, 72, 76, 79, 84].forEach((m, i) =>
          T('triangle', hz(m), i * 0.17, 0.15, 0.13, { filter: [1900, 1500] }),
        );
        break;
      case 'stretch':
        T('sawtooth', 130, 0, 0.3, 0.14, { to: 520, filter: [900, 2600] });
        T('triangle', 640, 0.3, 0.22, 0.22, { to: 210 });
        break;
      case 'bubble':
        [0, 0.12, 0.24].forEach((a, i) => this.hiss(t + a, 0.1, 0.22, { type: 'bandpass', from: 700 + i * 300, q: 1.6 }));
        T('sine', 200, 0.05, 0.4, 0.2, { to: 520 });
        break;
      case 'books':
        run([84, 88, 91, 96, 91, 96, 100], 0.05, 'square', 0.075, 0.05);
        T('triangle', 2093, 0.38, 0.4, 0.16);
        break;
      default:
        break;
    }
  }

  dispose() {
    clearInterval(this.timer);
    this.song = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
