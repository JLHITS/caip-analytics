/** Keyboard, touch and gamepad, merged into one set of held buttons. */
const KEYS = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowUp: 'up',
  KeyW: 'up',
  Space: 'jump',
  KeyK: 'jump',
  KeyZ: 'jump',
  ShiftLeft: 'run',
  ShiftRight: 'run',
  KeyX: 'fire',
  KeyJ: 'fire',
  KeyF: 'fire',
  KeyC: 'power',
  KeyE: 'power',
  KeyQ: 'power',
  Enter: 'enter',
  Escape: 'pause',
  KeyP: 'pause',
  KeyM: 'mute',
};
const PAD = {
  0: 'jump',
  1: 'down',
  2: 'fire',
  3: 'power',
  4: 'run',
  5: 'run',
  6: 'run',
  7: 'run',
  9: 'pause',
  12: 'up',
  13: 'down',
  14: 'left',
  15: 'right',
};
const typing = (el) => el?.tagName === 'INPUT' || el?.tagName === 'SELECT' || el?.tagName === 'TEXTAREA';

export class Input {
  /** onPress(action, event) returns true when the key was used up. */
  constructor(onPress) {
    this.onPress = onPress;
    this.keys = new Set();
    this.touch = new Set();
    this.pad = new Set();
    this.touchSince = 0;
    this.down = (e) => {
      const action = KEYS[e.code];
      if (!action || e.ctrlKey || e.metaKey || e.altKey) return;
      if (typing(e.target) && e.code !== 'Escape') return;
      const first = !e.repeat;
      if (first) this.keys.add(e.code);
      if (this.onPress(action, { repeat: !first, key: true })) e.preventDefault();
    };
    this.up = (e) => {
      this.keys.delete(e.code);
    };
    this.clear = () => {
      this.keys.clear();
      this.touch.clear();
    };
    window.addEventListener('keydown', this.down, true);
    window.addEventListener('keyup', this.up, true);
    window.addEventListener('blur', this.clear);
  }

  setTouch(action, on) {
    if (on === this.touch.has(action)) return;
    if (on) {
      this.touch.add(action);
      if (action === 'left' || action === 'right') this.touchSince = performance.now();
      this.onPress(action, { repeat: false });
    } else this.touch.delete(action);
  }

  pollPad() {
    const pads = navigator.getGamepads?.() || [];
    const now = new Set();
    for (const p of pads) {
      if (!p?.connected) continue;
      p.buttons.forEach((b, i) => {
        if (b.pressed && PAD[i]) now.add(PAD[i]);
      });
      const [x = 0, y = 0] = p.axes;
      if (x < -0.4) now.add('left');
      if (x > 0.4) now.add('right');
      if (y > 0.55) now.add('down');
      if (y < -0.55) now.add('up');
      if (Math.abs(x) > 0.85) now.add('run');
    }
    now.forEach((a) => {
      if (!this.pad.has(a)) this.onPress(a, { repeat: false, pad: true });
    });
    this.pad = now;
  }

  held(action) {
    if (this.touch.has(action) || this.pad.has(action)) return true;
    for (const code of this.keys) if (KEYS[code] === action) return true;
    return false;
  }

  /** What the simulation wants to know this tick. */
  state() {
    const h = (a) => this.held(a);
    // On a touch screen there is no room for a run button: keep pushing to run.
    const push = (this.touch.has('left') || this.touch.has('right')) && performance.now() - this.touchSince > 260;
    return {
      left: h('left'),
      right: h('right'),
      down: h('down'),
      jump: h('jump') || (h('up') && !this.padUp()),
      run: h('run') || push,
      fire: h('fire'),
      power: h('power'),
    };
  }

  /** The stick's "up" should not make a gamepad player jump by accident. */
  padUp() {
    return this.pad.has('up') && !this.keys.has('ArrowUp') && !this.keys.has('KeyW');
  }

  dispose() {
    window.removeEventListener('keydown', this.down, true);
    window.removeEventListener('keyup', this.up, true);
    window.removeEventListener('blur', this.clear);
  }
}
