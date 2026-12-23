import { DT, FOE_NAMES } from '../engine/constants.js';
import { createSim, step } from '../engine/sim.js';
import { BOSS_NAMES } from '../engine/bosses.js';
import { LEVELS, WORLDS, levelById } from '../engine/levels.js';
import { heroById } from '../engine/heroes.js';
import {
  cafeReady,
  addCoin,
  addLife,
  afterBurnout,
  careerScore,
  drink,
  freshSave,
  kitFor,
  loseLife,
  readSave,
  recordClear,
  restartRun,
  SAVE_KEY,
  switchMode,
} from '../engine/save.js';
import { neighbours, nodeById, route, step as mapStep, unlocked } from '../engine/worldMap.js';
import { OUTCOMES, playRecord } from '../playStats.js';
import { Stage, webglAvailable } from '../render/stage.js';
import { LevelView } from '../render/levelView.js';
import { MapView } from '../render/mapView.js';
import { disposeKit } from '../render/kit.js';
import { disposeTextures } from '../render/textures.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { BOSS_LINES, POWERS, STORY, TIPS, signsFor } from './text.js';
import {
  BLAME,
  EMPTY_LINES,
  HARD_BLURBS,
  HARD_BOSS_LINES,
  HARD_BURNOUT,
  HARD_CAFE,
  HARD_RESULTS,
  HARD_SIGNS,
  HARD_STORY,
  HARD_TIPS,
  HORDE_LINES,
  MAP_LINES,
  NEWS,
  OVERTIME,
  RUSH_LINES,
  pick,
} from './quips.js';

const DIR = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1], jump: null };
/** The world holds its breath for a moment on the big hits. */
const FREEZE = { stomp: 0.045, bossHit: 0.13, hurt: 0.09, crate: 0.02, foe: 0.02, powerUse: 0.07, bubbleHit: 0.05 };
const NEWS_EVERY = 9;
const SOUNDS = new Set([
  'jump',
  'doubleJump',
  'wallJump',
  'swim',
  'land',
  'skid',
  'poundStart',
  'pound',
  'stomp',
  'kick',
  'coin',
  'rx',
  'crate',
  'bump',
  'power',
  'powerHour',
  'life',
  'card',
  'hurt',
  'death',
  'spring',
  'check',
  'goal',
  'warp',
  'ring',
  'fax',
  'fire',
  'pillPop',
  'chip',
  'slam',
  'creak',
  'roar',
  'bossHit',
  'boom',
  'bossGone',
  'heart',
  'charged',
  'powerEmpty',
  'powerUse',
  'powerEnd',
  'pulse',
  'shock',
  'audit',
  'bubbleHit',
  'bubblePop',
  'horde',
  'memo',
]);
const OVERLAYS = ['title', 'heroes', 'story', 'cafe', 'paused', 'results', 'gameover', 'ending', 'scores', 'settings', 'confirm'];

const storage = {
  load() {
    try {
      return readSave(localStorage.getItem(SAVE_KEY));
    } catch {
      return freshSave();
    }
  },
  save(data) {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch {
      /* private browsing: play on, unsaved */
    }
  },
};

/** Runs the whole game outside React, and tells React what to show on top. */
export class Game {
  constructor({ host, iris, pops, onChange, onQuit }) {
    this.host = host;
    this.iris = iris;
    this.pops = pops;
    this.onChange = onChange;
    this.onQuit = onQuit;
    this.save = storage.load();
    this.timers = [];
    this.acc = 0;
    this.freeze = 0;
    this.bannerId = 0;
    this.reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    this.touch = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    this.state = {
      screen: 'loading',
      back: null,
      save: this.save,
      hud: null,
      level: null,
      node: null,
      banner: null,
      results: null,
      touch: this.touch,
      tier: null,
      piece: null,
      storyPage: 0,
      cafe: null,
      cause: '',
      tip: '',
      blurb: '',
      quip: '',
      news: null,
    };
    this.sound = new Sound(this.save.settings);
    this.sound.setGloom(this.save.hard);
    this.taught = 0; // how often we have said which button the power is on
    this.deck = {};
    this.input = new Input((a, e) => this.press(a, e));
  }

  patch(p) {
    if (this.dead) return;
    this.state = { ...this.state, ...p };
    this.onChange(this.state);
  }
  store(save) {
    this.save = save;
    storage.save(save);
    this.patch({ save });
  }
  /** Deals from a shuffled list, so no joke comes round twice in a row. */
  deal(name, list) {
    if (!this.deck[name]?.length) {
      this.deck[name] = list
        .map((v) => [Math.random(), v])
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => v);
    }
    return this.deck[name].pop();
  }
  after(sec) {
    return new Promise((resolve) => {
      this.timers.push({ t: sec, resolve });
    });
  }
  frame() {
    return new Promise((r) => {
      requestAnimationFrame(() => requestAnimationFrame(r));
    });
  }

  // ----- Start and stop -----
  async boot() {
    if (!webglAvailable()) {
      this.patch({ screen: 'unsupported' });
      return;
    }
    // The canvas belongs to this run, so opening the game twice never shares a context.
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'sr3-canvas';
    this.host.prepend(this.canvas);
    try {
      await Promise.race([
        document.fonts?.load("20px 'Lilita One'"),
        new Promise((r) => {
          setTimeout(r, 2500);
        }),
      ]);
    } catch {
      /* the fallback font will do */
    }
    await this.frame();
    if (this.dead) return;
    try {
      this.stage = new Stage(this.canvas, { quality: this.save.settings.quality, onTier: (tier) => this.patch({ tier }) });
      this.makeMap();
      this.measure();
      this.stage.useView(this.map);
      this.map.update(0.016);
      await this.compile(this.map);
    } catch (error) {
      console.error('Surgery Runner 3D could not start', error);
      this.patch({ screen: 'unsupported' });
      return;
    }
    if (this.dead) return;
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(this.host);
    this.canvas.addEventListener('pointerdown', (e) => this.click(e));
    this.canvas.addEventListener('pointermove', (e) => this.hover(e));
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (this.state.screen === 'play') this.pause();
    });
    this.onHide = () => {
      if (document.hidden) {
        if (this.state.screen === 'play') this.pause();
        this.sound.ctx?.suspend();
      } else if (this.sound.ctx) this.sound.ctx.resume().catch(() => {});
    };
    document.addEventListener('visibilitychange', this.onHide);
    this.onBlur = () => {
      if (this.state.screen === 'play') this.pause();
    };
    window.addEventListener('blur', this.onBlur);
    this.onGesture = () => this.sound.unlock();
    ['pointerdown', 'keydown', 'touchend'].forEach((n) => window.addEventListener(n, this.onGesture, true));
    this.sound.play('title');
    this.patch({ screen: 'title' });
    this.wipe(false, 0.7);
    this.last = performance.now();
    const loop = (now) => {
      if (this.dead) return;
      this.raf = requestAnimationFrame(loop);
      this.tick(now);
    };
    this.raf = requestAnimationFrame(loop);
  }

  makeMap() {
    this.map = new MapView(this.stage, {
      hero: heroById(this.save.hero),
      save: this.save,
      reduced: this.reduced,
      onThunder: () => this.sound.sfx('thunder'),
    });
    this.map.place('start');
    this.map.mode = 'title';
  }

  async compile(view) {
    try {
      await Promise.race([
        this.stage.renderer.compileAsync(view.scene, view.camera),
        new Promise((r) => {
          setTimeout(r, 4000);
        }),
      ]);
    } catch {
      /* it will compile on first draw instead */
    }
  }
  measure() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (w && h) {
      this.w = w;
      this.h = h;
      this.stage.resize(w, h);
      this.drawIris();
    }
  }

  dispose() {
    this.logPlay(OUTCOMES.LEFT);
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.observer?.disconnect();
    this.input.dispose();
    this.sound.dispose();
    document.removeEventListener('visibilitychange', this.onHide);
    window.removeEventListener('blur', this.onBlur);
    ['pointerdown', 'keydown', 'touchend'].forEach((n) => window.removeEventListener(n, this.onGesture, true));
    this.view?.dispose();
    this.map?.dispose();
    disposeTextures();
    disposeKit();
    if (this.stage) {
      this.stage.dispose();
      this.stage.renderer.forceContextLoss();
    }
    this.canvas?.remove();
    this.pops.replaceChildren();
  }

  // ----- The loop -----
  tick(now) {
    const ms = now - this.last;
    this.last = now;
    const dt = Math.min(0.05, ms / 1000);
    this.input.pollPad();
    this.timers = this.timers.filter((t) => {
      t.t -= dt;
      if (t.t > 0) return true;
      t.resolve();
      return false;
    });
    if (this.dead) return;
    this.stepIris(dt);
    const { screen } = this.state;
    if (this.view) {
      if (screen === 'paused' || this.state.back === 'paused') {
        this.idle = (this.idle || 0) + 1;
        if (this.idle % 6) return;
        this.stage.render(dt);
        return;
      }
      if (this.running) this.play(dt);
      else this.view.sync(this.sim, 1, dt);
    } else if (this.map) {
      if (screen === 'map') this.walkKeys();
      this.map.update(dt);
    }
    if (this.reduced) {
      this.stage.flash = 0;
      this.stage.split = 0;
    }
    this.stage.render(dt);
    if (screen === 'play' || screen === 'map' || screen === 'title') this.stage.measure(ms);
  }

  play(dt) {
    const { sim, view } = this;
    this.run.seconds += dt;
    if (this.freeze > 0) this.freeze -= dt;
    else {
      this.acc = Math.min(0.1, this.acc + dt);
      const inp = this.input.state();
      while (this.acc >= DT && !sim.done) {
        this.acc -= DT;
        LevelView.remember(sim);
        step(sim, inp);
        this.drain(sim);
        if (this.freeze > 0) {
          this.acc = 0;
          break;
        }
      }
    }
    view.sync(sim, this.freeze > 0 ? 1 : this.acc / DT, dt);
    this.updateHud(sim);
    if (sim.hard) {
      this.newsT = (this.newsT || 0) - dt;
      if (this.newsT <= 0) {
        this.newsT = NEWS_EVERY;
        this.patch({ news: this.deal('news', NEWS) });
      }
    }
    if (sim.p.state === 'dead' && sim.p.t > 1 && !this.closing) {
      this.closing = true;
      this.wipe(true, 0.6);
    }
    if (sim.done) {
      this.running = false;
      if (sim.done === 'died') this.died();
      else this.cleared();
    }
  }

  drain(sim) {
    for (const ev of sim.events.splice(0)) {
      this.view.react(ev);
      if (SOUNDS.has(ev.type)) this.sound.sfx(ev.type, ev);
      if (FREEZE[ev.type] && !this.reduced) this.freeze = Math.max(this.freeze, FREEZE[ev.type]);
      switch (ev.type) {
        case 'coin': {
          const r = addCoin(this.save);
          this.save = r.save;
          this.run.coins += 1;
          if (r.life) {
            this.sound.sfx('life');
            this.pop(ev.x, ev.y + 1, '+1 LOCUM', 'life');
          }
          break;
        }
        case 'life':
          this.save = addLife(this.save);
          this.pop(ev.x, ev.y + 1, '+1 LOCUM', 'life');
          break;
        case 'score':
          this.pop(ev.x, ev.y, ev.label ? `${ev.label} ${ev.points}` : ev.points, ev.points >= 1000 ? 'big' : '');
          break;
        case 'foe':
          if (ev.how === 'stomp') this.sound.sfx('foe');
          break;
        case 'card':
          this.banner('Thank-you card', `${sim.cards.filter(Boolean).length} of 3 found`, 'card');
          break;
        case 'check':
          this.banner('Checkpoint', sim.hard ? 'No tea. Keep moving' : 'Tea break taken', 'good');
          break;
        case 'charged':
          this.pop(ev.x, ev.y + 1.6, 'READY!', 'ready');
          if (this.taught < 3 && !this.state.banner) {
            this.taught += 1;
            this.banner(
              this.hero.power.name,
              this.touch ? 'Ready. Tap the glowing button' : 'Ready. Press C to use it',
              'good',
              2.6,
            );
          }
          break;
        case 'powerUse':
          this.taught = 3;
          this.pop(ev.x, ev.y + 2, `${this.hero.power.name}${/[!?]$/.test(this.hero.power.name) ? '' : '!'}`, 'ready');
          break;
        case 'powerEmpty':
          this.pop(ev.x, ev.y + 1.6, `${ev.need} more points`, '');
          break;
        case 'rx':
          if (ev.what === 'empty') this.pop(ev.cx + 0.5, ev.cy + 1.6, this.deal('empty', EMPTY_LINES), 'grim');
          break;
        case 'horde': {
          const late = ev.overtime && !this.run.overtime;
          if (late) this.run.overtime = true;
          const lines = late
            ? OVERTIME
            : ev.rush
              ? this.deal('rush', RUSH_LINES)
              : sim.hordes === 1
                ? this.deal('horde', HORDE_LINES)
                : null;
          if (lines) this.banner(lines[0], lines[1], 'grim', 2.6);
          break;
        }
        case 'power':
          if (POWERS[ev.suit])
            this.banner(
              POWERS[ev.suit].name,
              this.touch && ev.suit === 'pills' ? 'Throw pills with the pill button' : POWERS[ev.suit].text,
              'good',
            );
          break;
        case 'powerHour':
          this.banner('POWER HOUR!', 'Nothing can touch you', 'rainbow');
          this.sound.rate = 1.28;
          break;
        case 'powerHourEnd':
          this.sound.rate = 1;
          break;
        case 'bossIntro':
          this.banner(BOSS_NAMES[ev.kind] || 'Boss', (sim.hard ? HARD_BOSS_LINES : BOSS_LINES)[ev.kind], 'boss', 3.4);
          this.sound.sfx('roar');
          break;
        case 'bossDown':
          this.sound.play(null);
          break;
        case 'heart':
          this.sound.play(null);
          this.after(0.7).then(() => this.sound.sfx('win'));
          break;
        case 'death':
          this.sound.play(null);
          this.run.by = ev.by;
          break;
        case 'goal':
          this.sound.play(null);
          this.after(1.3).then(() => this.sound.sfx('win'));
          break;
        default:
          break;
      }
    }
  }

  updateHud(sim) {
    const { p } = sim;
    const boss = sim.bossId ? sim.ents.find((e) => e.id === sim.bossId && !e.gone) : null;
    const awake = boss && boss.st !== 'sleep' && boss.st !== 'dying';
    const hud = {
      score: sim.score,
      lives: this.save.lives,
      coins: this.save.coins,
      time: Math.max(0, Math.ceil(this.run.meta.par - sim.clock)),
      cards: sim.cards.join(),
      suit: p.suit,
      hour: Math.ceil(p.powerHour),
      magnet: Math.ceil(p.magnet),
      charge: p.powT > 0 ? 0 : p.charge,
      cost: p.cost,
      left: Math.ceil(p.powT),
      boss: awake ? `${boss.hp}/${boss.maxHp}/${boss.kind}` : '',
    };
    const key = Object.values(hud).join('|');
    if (key !== this.hudKey) {
      this.hudKey = key;
      this.patch({ hud });
    }
  }

  banner(title, text, tone = '', time = 1.9) {
    const id = ++this.bannerId;
    this.patch({ banner: { id, title, text, tone, time } });
    this.after(time).then(() => {
      if (this.state.banner?.id === id) this.patch({ banner: null });
    });
  }

  /** Little numbers that float up from whatever was hit. */
  pop(x, y, text, tone) {
    if (!text || this.pops.childElementCount > 22) return;
    const [sx, sy] = this.view.project(x, y);
    if (sx < -40 || sx > this.w + 40) return;
    const el = document.createElement('span');
    el.className = `sr3-pop ${tone}`;
    el.textContent = text;
    el.style.left = `${Math.min(this.w - 30, Math.max(30, sx))}px`;
    el.style.top = `${Math.max(34, sy)}px`;
    el.addEventListener('animationend', () => el.remove());
    this.pops.append(el);
  }

  // ----- Iris wipe -----
  wipe(close, sec) {
    const sim = this.sim;
    const at = this.view && sim ? this.view.project(sim.p.x, Math.max(0.5, sim.p.y + 0.8)) : null;
    this.wipeAt = at
      ? [Math.min(this.w * 0.9, Math.max(this.w * 0.1, at[0])), Math.min(this.h * 0.85, Math.max(this.h * 0.15, at[1]))]
      : [(this.w || 0) / 2, (this.h || 0) / 2];
    return new Promise((resolve) => {
      this.irisMove = { close, t: 0, sec, resolve };
    });
  }
  stepIris(dt) {
    const m = this.irisMove;
    if (!m) return;
    m.t += dt;
    const k = Math.min(1, m.t / m.sec);
    this.shown = m.close ? 1 - k : k;
    this.drawIris();
    if (k >= 1) {
      this.irisMove = null;
      m.resolve();
    }
  }
  drawIris() {
    const k = this.shown ?? 0;
    const s = this.iris.style;
    if (k >= 1) {
      s.display = 'none';
      return;
    }
    s.display = 'block';
    if (this.reduced) {
      s.background = '#07142b';
      s.opacity = 1 - k;
      return;
    }
    const [x, y] = this.wipeAt || [this.w / 2, this.h / 2];
    const r = k ** 1.6 * Math.hypot(Math.max(x, this.w - x), Math.max(y, this.h - y));
    s.background = `radial-gradient(circle at ${x}px ${y}px, transparent ${r}px, #07142b ${r + 1.5}px)`;
  }

  // ----- Buttons -----
  press(action, { repeat, key, pad } = {}) {
    const { screen, back } = this.state;
    if (action === 'mute') {
      if (!repeat) this.setSetting('music', !(this.save.settings.music || this.save.settings.sfx), 'both');
      return true;
    }
    if (action === 'pause') {
      if (repeat) return true;
      return this.escape();
    }
    if (screen === 'play') return true;
    if (screen === 'map' && !back) {
      if (['enter', 'jump', 'fire'].includes(action) && !repeat && !this.onButton(key)) {
        this.enterNode();
        return true;
      }
      return Boolean(DIR[action]);
    }
    if (OVERLAYS.includes(screen)) {
      if (pad && action === 'jump') {
        const el = document.activeElement;
        if (this.host.parentElement.contains(el)) el.click();
        return true;
      }
      if (DIR[action]) {
        this.onMenu?.(action);
        return true;
      }
    }
    return false;
  }
  /** Enter on a focused button should press that button, not start the level. */
  onButton(key) {
    return (
      key &&
      document.activeElement?.closest?.('.sr3') &&
      document.activeElement.tagName === 'BUTTON' &&
      document.activeElement.matches(':focus-visible')
    );
  }

  escape() {
    const { screen, back } = this.state;
    if (back) {
      this.closePanel();
      return true;
    }
    if (screen === 'play') {
      this.pause();
      return true;
    }
    if (screen === 'paused') {
      this.resume();
      return true;
    }
    if (screen === 'cafe') {
      this.patch({ screen: 'map', cafe: null });
      return true;
    }
    if (screen === 'heroes') {
      this.sound.sfx('back');
      this.patch({ screen: 'title' });
      return true;
    }
    if (screen === 'story') {
      this.endStory();
      return true;
    }
    if (screen === 'map') {
      if (!this.busy && !this.map.cinema) this.toTitle();
      return true;
    }
    if (screen === 'results') {
      this.leaveResults();
      return true;
    }
    if (['title', 'unsupported', 'loading'].includes(screen)) {
      this.onQuit();
      return true;
    }
    return true;
  }

  openPanel(name) {
    this.sound.sfx('select');
    this.patch({ back: this.state.screen, screen: name });
  }
  closePanel() {
    this.sound.sfx('back');
    this.patch({ screen: this.state.back, back: null });
  }
  setSetting(k, v, both) {
    const settings = { ...this.save.settings, [k]: v };
    if (both) {
      settings.music = v;
      settings.sfx = v;
    }
    this.store({ ...this.save, settings });
    this.sound.set('music', settings.music);
    this.sound.set('sfx', settings.sfx);
    if (k === 'quality') this.stage.setQuality(v);
  }

  // ----- Title and story -----
  start() {
    this.sound.sfx('select');
    if (!this.save.started) {
      this.patch({ screen: 'heroes' });
      return;
    }
    this.cut(() => this.toMap());
  }
  /** Swap scenes behind the iris. */
  cut(change) {
    if (this.busy) return;
    this.busy = true;
    this.wipe(true, 0.3).then(() => {
      this.busy = false;
      change();
      this.map.update(0.016);
      this.wipe(false, 0.45);
    });
  }
  chooseHero(id) {
    this.store({ ...this.save, hero: id });
    this.map.setHero(heroById(id));
    this.map.cheer = true;
    this.after(0.9).then(() => {
      if (this.map) this.map.cheer = false;
    });
    this.sound.sfx('power');
  }
  get hero() {
    return heroById(this.save.hero);
  }
  /** Hard mode is its own journey: each keeps its place while the other is on. */
  setHard(on) {
    if (this.busy || on === this.save.hard || this.state.screen !== 'title') return;
    this.sound.sfx(on ? 'thunder' : 'power');
    this.cut(() => {
      this.store(switchMode(this.save, on));
      this.map.dispose();
      this.makeMap();
      this.stage.useView(this.map);
      this.sound.setGloom(on);
    });
  }
  heroDone() {
    this.sound.sfx('select');
    if (this.save.started) this.patch({ screen: 'title' });
    else this.beginStory();
  }
  beginStory() {
    this.map.broken = false;
    this.map.mode = 'story';
    this.sound.play('title');
    this.patch({ screen: 'story', storyPage: 0 });
  }
  nextStory() {
    const page = this.state.storyPage + 1;
    const pages = this.save.hard ? HARD_STORY : STORY;
    if (page >= pages.length) {
      this.endStory();
      return;
    }
    this.sound.sfx('select');
    this.patch({ storyPage: page });
    if (pages[page].shatter) {
      this.map.shatter();
      this.sound.sfx('shatter');
      this.sound.play('boss');
    } else this.sound.play('map');
  }
  endStory() {
    this.map.shatter();
    this.store({ ...this.save, started: true });
    this.toMap();
    this.after(0.9).then(() =>
      this.banner(
        'Your first patient is waiting',
        this.touch ? 'Tap a level to walk there, tap again to play' : 'Arrow keys to walk, Enter to play',
        'good',
        4.5,
      ),
    );
  }
  newGame() {
    this.store({ ...restartRun(this.save), started: false });
    this.map.broken = false;
    this.map.setSave(this.save);
    this.map.place('start');
    this.patch({ screen: 'heroes', back: null });
  }
  toTitle() {
    this.sound.sfx('back');
    this.cut(() => {
      this.map.place('start');
      this.map.mode = 'title';
      this.map.zoom = 0.42;
      this.map.pitch = 0.36;
      this.sound.play('title');
      this.patch({ screen: 'title', node: null, banner: null });
    });
  }

  // ----- Map -----
  toMap() {
    this.map.mode = 'map';
    if (!this.map.whole) this.map.broken = true;
    this.map.setSave(this.save, { animate: true });
    this.map.place(this.save.at);
    this.sound.play('map');
    this.patch({
      screen: 'map',
      node: this.save.at,
      banner: null,
      hud: null,
      level: null,
      news: null,
      quip: this.deal('map', MAP_LINES),
    });
  }
  get mapBusy() {
    return this.busy || this.map.walk || this.map.cinema || this.state.screen !== 'map';
  }
  walkKeys() {
    if (this.mapBusy) return;
    const dx = (this.input.held('right') ? 1 : 0) - (this.input.held('left') ? 1 : 0);
    const dz = (this.input.held('down') ? 1 : 0) - (this.input.held('up') ? 1 : 0);
    if (!dx && !dz) {
      this.blocked = false;
      return;
    }
    const len = Math.hypot(dx, dz);
    const to = mapStep(this.map.at, dx / len, dz / len, this.save.done);
    if (to) this.walk([this.map.at, to]);
    else if (!this.blocked) {
      this.blocked = true;
      this.sound.sfx('locked');
    }
  }
  walk(path) {
    this.sound.sfx('move');
    this.patch({ node: null });
    this.map.go(path, {
      onArrive: (id) => {
        this.save = { ...this.save, at: id };
        storage.save(this.save);
        this.patch({ node: id, save: this.save });
        this.sound.sfx('step');
      },
    });
  }
  goTo(id) {
    if (this.mapBusy) return;
    if (id === this.map.at) {
      this.enterNode();
      return;
    }
    const path = route(this.map.at, id, this.save.done);
    if (path) this.walk(path);
    else {
      this.sound.sfx('locked');
      this.banner('Not open yet', 'Clear the levels before it first', '', 1.6);
    }
  }
  click(e) {
    if (this.state.screen !== 'map') return;
    const b = this.canvas.getBoundingClientRect();
    const id = this.map.pick(e.clientX - b.left, e.clientY - b.top);
    if (id) this.goTo(id);
  }
  hover(e) {
    if (this.state.screen !== 'map' || e.pointerType === 'touch') {
      this.canvas.style.cursor = '';
      return;
    }
    const b = this.canvas.getBoundingClientRect();
    this.canvas.style.cursor = this.map.pick(e.clientX - b.left, e.clientY - b.top) ? 'pointer' : '';
  }
  enterNode() {
    if (this.mapBusy) return;
    const n = nodeById(this.map.at);
    if (n.kind === 'start') {
      const next = neighbours(n.id, this.save.done)[0];
      if (next) this.walk([n.id, next]);
      return;
    }
    if (n.kind === 'cafe') {
      this.openCafe(n.id);
      return;
    }
    if (unlocked(n.id, this.save.done)) this.enterLevel(n.id);
  }

  openCafe(id) {
    this.sound.sfx('select');
    if (!cafeReady(this.save, id)) {
      this.banner(nodeById(id).name, this.save.hard ? HARD_CAFE.shut : 'The kettle is on. Clear a level and come back', '', 2.4);
      return;
    }
    const prizes = ['pills', 'boots', 'locum'];
    for (let i = 2; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [prizes[i], prizes[j]] = [prizes[j], prizes[i]];
    }
    this.patch({ screen: 'cafe', cafe: { id, prizes, pick: null } });
  }
  pickMug(i) {
    const { cafe } = this.state;
    if (!cafe || cafe.pick !== null) return;
    const prize = cafe.prizes[i];
    this.store(drink(this.save, cafe.id, prize));
    this.map.save = this.save;
    this.sound.sfx(prize === 'locum' ? 'life' : 'power');
    this.patch({ cafe: { ...cafe, pick: i } });
  }
  leaveCafe() {
    this.sound.sfx('back');
    this.patch({ screen: 'map', cafe: null });
  }

  // ----- Levels -----
  async enterLevel(id) {
    if (this.busy) return;
    this.busy = true;
    const meta = levelById(id);
    this.store({ ...this.save, at: id });
    this.sound.play(null);
    this.sound.sfx('enter');
    await this.wipe(true, 0.55);
    this.patch({
      screen: 'card',
      level: meta,
      node: null,
      banner: null,
      news: null,
      blurb: this.save.hard ? HARD_BLURBS[id] : meta.blurb,
      tip: pick(this.save.hard ? HARD_TIPS : TIPS, this.save.wins + LEVELS.indexOf(meta)),
    });
    this.newsT = 4;
    const shown = this.after(1.9);
    await this.frame();
    if (this.dead) return;
    this.run = { meta, id, level: meta.build(), deaths: 0, coins: 0, by: '', seconds: 0, lostTo: [], logged: false };
    this.view = new LevelView(this.stage, this.run.level, {
      hero: heroById(this.save.hero),
      // Anyone starting on hard still gets told which button jumps.
      signs: this.save.hard && (this.save.wins || this.save.parked?.wins) ? HARD_SIGNS : signsFor(this.touch),
      reduced: this.reduced,
      hard: this.save.hard,
      onThunder: () => this.sound.sfx('thunder'),
    });
    this.begin({ suit: this.save.suit });
    this.stage.useView(this.view);
    this.view.sync(this.sim, 1, 0.016);
    await this.compile(this.view);
    await shown;
    if (this.dead) return;
    this.openUp();
  }
  begin(options) {
    this.sim = createSim(this.run.level, {
      seed: Math.floor(Math.random() * 1e9),
      hard: this.save.hard,
      ...kitFor(this.save),
      ...options,
    });
    this.acc = 0;
    this.freeze = 0;
    this.closing = false;
    this.hudKey = '';
    this.updateHud(this.sim);
  }
  openUp() {
    this.input.clear();
    this.busy = false;
    this.running = true;
    this.sound.play(this.run.meta.music);
    this.patch({ screen: 'play' });
    this.wipe(false, 0.5);
  }

  died() {
    const save = loseLife(this.save);
    this.run.deaths += 1;
    this.run.lostTo.push(this.run.by || 'other');
    const cause = FOE_NAMES[this.run.by] || 'the job';
    if (save.lives <= 0) {
      this.logPlay(OUTCOMES.BURNOUT);
      this.store(afterBurnout(save));
      this.sound.sfx('over');
      this.patch({ screen: 'gameover', cause, quip: this.deal('burnout', HARD_BURNOUT) });
      return;
    }
    this.store(save);
    const { sim, run } = this;
    const back = sim.checkpoint;
    this.view.reset(back || run.level.spawn);
    this.begin(
      back
        ? {
            spawn: back,
            taken: sim.taken,
            cards: sim.cards,
            score: sim.score,
            clock: sim.clock,
            suit: save.hard ? 'none' : 'coffee',
            charge: sim.p.charge,
          }
        : { suit: 'none', charge: sim.p.charge },
    );
    this.view.sync(this.sim, 1, 0.016);
    this.after(0.25).then(() => {
      this.openUp();
      if (save.hard)
        this.banner(this.deal('blame', BLAME), save.lives === 1 ? 'Last life' : `${save.lives} lives left`, 'grim', 2.8);
    });
  }
  restart() {
    this.sound.sfx('select');
    this.sound.duck(false);
    this.running = false;
    this.busy = true;
    this.wipe(true, 0.35).then(() => {
      this.view.reset(this.run.level.spawn);
      this.run.coins = 0;
      this.begin({ suit: this.save.suit });
      this.view.sync(this.sim, 1, 0.016);
      this.openUp();
    });
    this.patch({ screen: 'card' });
  }

  pause() {
    if (this.state.screen !== 'play' || !this.running) return;
    this.running = false;
    this.sound.sfx('back');
    this.sound.duck(true);
    this.input.clear();
    this.patch({ screen: 'paused' });
  }
  resume() {
    if (this.state.screen !== 'paused') return;
    this.sound.sfx('select');
    this.sound.duck(false);
    this.input.clear();
    this.acc = 0;
    this.running = true;
    this.patch({ screen: 'play' });
  }

  cleared() {
    const { sim, run } = this;
    this.logPlay(OUTCOMES.CLEARED);
    const cards = sim.cards.map(Boolean);
    const out = recordClear({ ...this.save, charge: sim.p.charge }, run.id, {
      score: sim.score,
      time: sim.clock,
      cards,
      deaths: run.deaths,
      suit: sim.p.suit,
    });
    this.store(out.save);
    this.out = out;
    this.patch({
      screen: 'results',
      banner: null,
      quip: this.deal('results', HARD_RESULTS),
      results: {
        ...out,
        save: undefined,
        score: sim.score,
        timeBonus: sim.timeBonus,
        time: sim.clock,
        cards,
        deaths: run.deaths,
        coins: run.coins,
        boss: run.meta.mode === 'boss',
        career: careerScore(out.save),
      },
    });
  }
  leaveResults() {
    if (this.busy) return;
    this.sound.sfx('select');
    this.leaveLevel(this.out);
  }
  quitLevel() {
    this.logPlay(OUTCOMES.LEFT);
    if (this.state.screen === 'paused') this.store({ ...this.save, charge: this.sim.p.charge });
    this.sound.sfx('back');
    this.running = false;
    this.sound.duck(false);
    this.leaveLevel(null);
  }

  /** One anonymous record for each visit to a level, for the admin page. */
  logPlay(outcome) {
    const { run, sim } = this;
    if (!run || run.logged || !run.seconds) return;
    run.logged = true;
    const record = playRecord({
      level: run.id,
      outcome,
      score: sim.score,
      seconds: run.seconds,
      cards: sim.cards,
      lostTo: run.lostTo,
      newVisit: !this.counted,
      hard: sim.hard,
    });
    this.counted = true;
    import('./plays.js').then(({ recordPlay }) => recordPlay(record)).catch(() => {});
  }

  async leaveLevel(out) {
    if (this.busy) return;
    this.busy = true;
    this.sound.play(null);
    await this.wipe(true, 0.45);
    this.view.dispose();
    this.view = null;
    this.sim = null;
    this.pops.replaceChildren();
    this.running = false;
    const before = out?.first
      ? { ...out.save, done: Object.fromEntries(Object.entries(out.save.done).filter(([id]) => id !== this.run.id)) }
      : this.save;
    this.map.mode = 'map';
    this.map.setSave(before);
    if (!this.map.whole) this.map.broken = true;
    this.map.place(this.save.at);
    this.stage.useView(this.map);
    this.map.update(0.016);
    this.busy = false;
    this.patch({
      screen: 'map',
      node: this.save.at,
      results: null,
      hud: null,
      level: null,
      banner: null,
      news: null,
      quip: this.deal('map', MAP_LINES),
    });
    this.sound.play('map');
    await this.wipe(false, 0.6);
    if (!out?.first || this.dead) return;
    this.map.setSave(this.save, { animate: true });
    this.map.reveal(this.save.at);
    if (out.piece === null) {
      this.sound.sfx('star');
      return;
    }
    // A boss is down: its piece comes home and the colour floods back.
    this.patch({ piece: { world: out.piece, ...WORLDS[out.piece] }, node: null });
    this.sound.sfx('heart');
    this.map.confetti();
    this.map.cheer = true;
    this.map.celebrate(out.piece, () => {
      this.map.cheer = false;
      this.patch({ piece: null });
      if (out.piece === WORLDS.length - 1) this.finale();
      else this.patch({ node: this.map.at });
    });
  }

  finale() {
    this.map.mode = 'story';
    this.map.broken = false;
    this.sound.play('ending');
    this.sound.sfx('win');
    this.patch({ screen: 'ending' });
    const party = () => {
      if (this.dead || this.state.screen !== 'ending') return;
      this.map.fireworks();
      this.after(0.55).then(party);
    };
    party();
  }
  leaveEnding() {
    this.sound.sfx('select');
    this.toMap();
  }
  setName(name) {
    this.store({ ...this.save, name });
  }
}
