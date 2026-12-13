// Pointer input for the stage canvas, sampled once per movie frame.
//
// The game polls `the mouseDown` every frame, so a quick tap must stay "down" for at least one
// frame: transitions are queued and released one per frame. Each frame produces a sample
// {h, v, down}; online play records and replays these samples.
//
// Mouse and pen-with-hover behave exactly like the original. Touch is translated into the same
// mouse samples, because fingers can't hover:
//  - a finger on the glass is "hover"; lifting it is a click (down, then up). So tee placement
//    previews under the finger, menu help bubbles appear while resting on a hole, and buttons
//    show their rollover before you commit.
//  - while it's your putt ("aim, then hold"): dragging on the course aims and the aim stays where
//    you leave it; holding the PUTT button (or a second finger) draws the putter back, and
//    releasing putts. An interrupted touch releases too, as the original would.
//    The aim is always right under the finger: a quick tap aims exactly where you tapped. Holding
//    (or dragging) raises a magnifying loupe above the finger showing what's underneath it, like
//    the iPhone's text-selection loupe, so you can see what you're aiming at. Holding still there
//    for half a second enters precision mode: the aim moves at half the finger's speed (like
//    turning down mouse speed - it still only ever points where a mouse could). Lifting the finger
//    leaves the aim where it is.
//    `aimView` describes all this for the on-screen crosshair/loupe.

// Where touch aiming may point, in stage pixels. Mini golf ignores presses left of x 91 (its
// sidebar); other games pass their own with `new PointerInput(canvas, { playfield })`.
const PLAYFIELD = { left: 91, top: 1, right: Infinity, bottom: Infinity };
// Touch aiming ("tap to aim, hold for the loupe"):
const LOUPE_LIFT_CSS = 64;  // the loupe floats this far from the fingertip (CSS px)
const LOUPE_RADIUS = 28;    // its radius in stage px (drawn by online-ui.js)
const HOLD_MS = 200;        // a touch longer than this (or one that drags) becomes the loupe
const DRAG_CSS = 10;        // movement that counts as a drag
const LIFT_MS = 150;        // how long the loupe takes to rise out from under the finger
const STILL_MS = 500;       // holding still this long in the loupe switches to precision mode...
const STILL_CSS = 3;        // ...(movement under this many px counts as still)
const PRECISION = 0.5;      // ...where the aim moves at half the finger's speed

export class PointerInput {
  constructor(canvas, { playfield = PLAYFIELD } = {}) {
    this.canvas = canvas;
    this.playfield = { ...PLAYFIELD, ...playfield };
    this.h = 0;
    this.v = 0;
    this.down = false;
    this.queue = [];
    this.hold = false;
    this.touchMode = false;   // the last interaction was a finger
    this.aiming = false;      // a finger is currently aiming
    this.puttHeld = false;
    this.finger = null;       // {h, v} of an aiming fingertip, in stage coordinates
    this.aimTouch = null;     // {downAt, x, y, mode: 'tap'|'loupe', loupeAt} while a finger aims
    this.aimView = null;      // {mode: 'touching'|'loupe'|'placed', since, lift} for drawing
    // Hooks set by main.js
    this.onPointer = null;    // (type, h, v, event) -> true to consume (online overlay)
    this.onScroll = null;
    this.onKey = null;
    this.onGesture = null;    // a user activation (to unlock audio / request fullscreen)
    this.getPhase = () => 'other'; // 'aim' when it's this player's putt, otherwise 'other'

    this.touches = new Map(); // touch pointerId -> {startY, scrolled, kind}

    window.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerdown', (e) => this.press(e));
    window.addEventListener('pointerup', (e) => this.release(e, false));
    window.addEventListener('pointercancel', (e) => this.release(e, true));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      const [x, y] = this.toStage(e);
      if (this.onScroll?.(x, y, e.deltaY * 0.5)) e.preventDefault();
    }, { passive: false });
    window.addEventListener('keydown', (e) => this.onKey?.(e));
    // Touch activation only counts on release, so audio unlock / fullscreen happen on the way up.
    window.addEventListener('pointerup', () => this.onGesture?.());
    window.addEventListener('touchend', () => this.onGesture?.());
  }

  toStage(e) {
    const r = this.canvas.getBoundingClientRect();
    return [Math.round((e.clientX - r.left) * this.canvas.width / r.width),
            Math.round((e.clientY - r.top) * this.canvas.height / r.height)];
  }

  isTouch(e) { return e.pointerType === 'touch' || (e.pointerType === 'pen' && !this.penHovers); }

  press(e) {
    e.preventDefault();
    const [h, v] = this.toStage(e);
    if (!this.isTouch(e)) {
      this.touchMode = false;
      this.h = h; this.v = v;
      this.canvas.setPointerCapture?.(e.pointerId);
      if (this.onPointer?.('down', h, v, e)) { this.consumed = true; return; }
      this.queue.push('down');
      return;
    }
    this.touchMode = true;
    if (this.onPointer?.('down', h, v, e)) { this.touches.set(e.pointerId, { kind: 'ui' }); return; }
    this.canvas.setPointerCapture?.(e.pointerId);
    const aimingNow = this.getPhase() === 'aim';
    if (aimingNow && this.touches.size > 0 && [...this.touches.values()].some((t) => t.kind === 'aim')) {
      // second finger while aiming: hold to draw back
      this.touches.set(e.pointerId, { kind: 'hold' });
      this.startPutt();
      return;
    }
    if (this.touches.size > 0) return; // ignore extra fingers otherwise
    const pf = this.playfield;
    if (aimingNow && h >= pf.left && h <= pf.right && v >= pf.top && v <= pf.bottom) {
      this.touches.set(e.pointerId, { kind: 'aim' });
      this.aiming = true;
      const now = performance.now();
      this.loupePos = null;
      this.aimTouch = { downAt: now, x: e.clientX, y: e.clientY, mode: 'tap', loupeAt: 0, lastMoveAt: now, lastX: e.clientX, lastY: e.clientY, precise: null };
      this.finger = { h, v };
      this.updateAim();
      return;
    }
    // everything else: hover now, click on lift
    this.touches.set(e.pointerId, { kind: 'tap', startY: e.clientY, scrolled: false });
    this.h = h; this.v = v;
  }

  move(e) {
    const [h, v] = this.toStage(e);
    if (e.pointerType === 'pen' && e.buttons === 0) this.penHovers = true; // a hovering pen acts as a mouse
    if (!this.isTouch(e)) {
      this.h = h; this.v = v;
      this.onPointer?.('move', h, v, e);
      return;
    }
    const t = this.touches.get(e.pointerId);
    // a finger that went down on the overlay keeps reporting to it (dragging in a private view)
    if (t?.kind === 'ui') { this.onPointer?.('move', h, v, e); return; }
    if (!t || t.kind === 'hold') return;
    if (t.kind === 'tap') {
      // dragging long text (the help screen) scrolls it instead of clicking
      const lastV = t.lastV ?? v;
      if (Math.abs(e.clientY - t.startY) > 8 && this.onScroll?.(h, v, lastV - v)) t.scrolled = true;
      t.lastV = v;
    }
    if (t.kind === 'aim') {
      this.finger = { h, v };
      const a = this.aimTouch;
      if (a && a.mode === 'tap' && Math.hypot(e.clientX - a.x, e.clientY - a.y) > DRAG_CSS) this.startLoupe();
      if (a && Math.hypot(e.clientX - a.lastX, e.clientY - a.lastY) > STILL_CSS) {
        a.lastMoveAt = performance.now(); a.lastX = e.clientX; a.lastY = e.clientY;
      }
      this.updateAim();
    } else { this.h = h; this.v = v; }
    this.onPointer?.('move', this.h, this.v, e);
  }

  release(e, cancelled) {
    if (!this.isTouch(e)) {
      if (this.consumed) { this.consumed = false; this.onPointer?.('up', ...this.toStage(e), e); return; }
      this.queue.push('up');
      return;
    }
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    this.touches.delete(e.pointerId);
    if (t.kind === 'ui') { this.onPointer?.('up', ...this.toStage(e), e); return; }
    if (t.kind === 'hold') { this.endPutt(); return; }
    if (t.kind === 'aim') {
      // a tap aims exactly where it landed; a loupe leaves the aim wherever it had glided to
      this.aiming = false;
      this.finger = null;
      const wasLoupe = this.aimView?.mode === 'loupe';
      this.aimView = { mode: 'placed', since: performance.now(), from: wasLoupe ? this.aimView.bubble : null };
      this.aimTouch = null;
      return;
    }
    if (t.kind === 'tap' && !t.scrolled && !cancelled) this.queue.push('down', 'up');
  }

  startLoupe() {
    if (this.aimTouch.mode === 'loupe') return;
    this.aimTouch.mode = 'loupe';
    this.aimTouch.loupeAt = this.aimTouch.lastMoveAt = performance.now();
    navigator.vibrate?.(8); // a small tick where supported (Android)
  }

  // Called every animation frame: a touch held long enough becomes the loupe, and the aim point
  // glides up out from under the finger.
  update(now = performance.now()) {
    const a = this.aimTouch;
    if (!a || !this.finger) return;
    if (a.mode === 'tap' && now - a.downAt > HOLD_MS) this.startLoupe();
    if (a.mode === 'loupe' && !a.precise && now - a.loupeAt > LIFT_MS && now - a.lastMoveAt > STILL_MS) {
      a.precise = { fh: this.finger.h, fv: this.finger.v, ah: this.h, av: this.v, at: now };
      navigator.vibrate?.(8);
    }
    this.updateAim(now);
  }

  // Aim at the fingertip, or (in the loupe) a thumb's height above it, kept on the course so a
  // slipping finger can't wander onto the sidebar (which would count as letting go).
  updateAim(now = performance.now()) {
    const a = this.aimTouch, f = this.finger;
    let lift = 0;
    if (a?.mode === 'loupe') {
      const t = Math.min(1, (now - a.loupeAt) / LIFT_MS);
      lift = 1 - (1 - t) * (1 - t) * (1 - t); // ease out
    }
    let h = f.h, v = f.v;
    if (a?.precise) {
      h = a.precise.ah + (f.h - a.precise.fh) * PRECISION;
      v = a.precise.av + (f.v - a.precise.fv) * PRECISION;
    }
    const pf = this.playfield;
    this.h = Math.max(pf.left, Math.min(this.canvas.width - 1, pf.right, Math.round(h)));
    this.v = Math.max(pf.top, Math.min(this.canvas.height - 1, pf.bottom, Math.round(v)));
    const bubble = this.placeLoupe(f, lift);
    this.aimView = {
      mode: a?.mode === 'loupe' ? 'loupe' : 'touching', since: a?.mode === 'loupe' ? a.loupeAt : a?.downAt, lift,
      precise: a?.precise ? a.precise.at : null,
      bubble,
    };
  }

  // Where the loupe floats: above the finger if there's room; otherwise beside it (left of a
  // right thumb, or right near the course's left edge); otherwise below. Always fully on the
  // canvas, and gliding rather than jumping when it changes sides.
  placeLoupe(f, lift) {
    const r = this.canvas.getBoundingClientRect();
    const d = ((LOUPE_LIFT_CSS * this.canvas.height) / r.height) * lift;
    const W = this.canvas.width, H = this.canvas.height, R = LOUPE_RADIUS + 2;
    const clamp = (p) => ({ h: Math.max(R, Math.min(W - R, p.h)), v: Math.max(R, Math.min(H - R, p.v)) });
    const leftFirst = f.h > 200; // near the course's left edge, try the right side first
    const side = (dir, dv) => ({ h: f.h + (leftFirst ? -dir : dir) * d, v: f.v + dv });
    const options = [
      { h: f.h, v: f.v - d },                 // above
      side(1, -d * 0.35), side(-1, -d * 0.35), // up and to one side, then the other
      side(1, 0), side(-1, 0),                // level with the finger
      { h: f.h, v: f.v + d },                 // below, as a last resort
    ].map(clamp);
    // the first spot that, once kept on the canvas, still isn't under the fingertip
    const target = lift < 1 ? options[0] : options.find((p) => Math.hypot(p.h - f.h, p.v - f.v) >= d * 0.8) || options[0];
    const prev = this.loupePos;
    this.loupePos = prev && lift >= 1
      ? { h: prev.h + (target.h - prev.h) * 0.35, v: prev.v + (target.v - prev.v) * 0.35 }
      : target;
    return this.loupePos;
  }

  // The PUTT button: press draws the putter back, release putts.
  startPutt() {
    if (this.puttHeld) return;
    this.puttHeld = true;
    this.queue.push('down');
  }

  endPutt() {
    if (!this.puttHeld) return;
    this.puttHeld = false;
    this.queue.push('up');
  }

  // The input for the next movie frame.
  sample() {
    if (this.hold) this.hold = false;
    else {
      const ev = this.queue.shift();
      if (ev === 'down' && !this.down) { this.down = true; this.hold = this.queue.length > 0; }
      else if (ev === 'up' && this.down) this.down = false;
    }
    return { h: this.h, v: this.v, down: this.down };
  }

  // Drop pending clicks, e.g. when handing control between local and remote players.
  reset() {
    this.aimView = null;
    this.queue = [];
    this.hold = false;
    this.down = false;
    this.puttHeld = false;
  }
}
