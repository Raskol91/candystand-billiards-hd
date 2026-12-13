// Candystand Billiards on the shared Director runtime (web/js/director.js).
//
// The shared runtime grew up with mini golf; this subclass adds what Billiards uses on top:
//  - suspendable handlers: the computer opponent's shot search runs a long Lingo loop that calls
//    updateStage, showing frames (the cue sweeping, the thinking clock) while it works. The
//    transpiler turns that loop into a generator (lingo2js yield_roots); here each updateStage
//    costs a fixed slice of virtual time, and once a frame's worth has gone by the handler is
//    suspended and resumed on the next tick. The playhead doesn't move meanwhile, as in Director.
//  - a deterministic clock: `the ticks` count movie frames plus that virtual think time, random()
//    is seeded and sin/cos/atan are bit-exact (detmath), so a game replays identically everywhere
//  - sprite rotation (the cue), locZ, text members and fields drawn from their decoded styles,
//    editable fields with a caret, a scrolling text member, filled shapes
//
// The game's Lingo is web/billiards/js/game.js, passed to the runtime as `loadScripts`. director.js
// also imports mini golf's game.js as its default; the page's import map points that import here
// too, so the browser doesn't download mini golf's 2 MB of scripts (tools/billiards/headless.mjs
// does the same in Node).
import { Director } from '../../js/director.js';
import { load as loadScripts } from './game.js';
import { L, LList, LPoint, LRect } from '../../js/lingo.js';
import { dsin, dcos, datan, datan2 } from '../../js/detmath.js';
import { drawDisplayTable, sharpBitmap } from './hd-art.js';
import { drawRollingSprite, presentBalls, resetBallDisplay, sampleBalls } from './hd-balls.js';
import { DifficultyController, normalizeDifficulty } from './ai-difficulty.js';

// Virtual time one updateStage costs inside a suspendable handler: about what one step of the
// opponent's simulation (moveBall + a stage redraw) took on a period PC. See README.
export const THINK_STEP_MS = 4;

const BALL_CHANNELS = [20, 35]; // ballchan .. ballchan + 15

// Keep the movie's shuffle, open apex and survivor rules. Its original
// overlap scan runs only with a survivor and precedes the final cue spot.
// Validate the resulting layout once, after a successful contest rerack.
function guardContestRacks({ G, M }) {
  const resolveTurn = M.gamelogic;
  M.gamelogic = () => {
    const previous = G.pocketed;
    const candidate = G.gametype === '#contest' && G.mode === '#juststopped'
      && !L.truth(G.eval) && previous.length >= 28;
    const result = resolveTurn();
    // A scratch can unpocket balls too, but only rackflags starts a new list.
    if (!candidate || previous===G.pocketed || G.pocketed.length !== 0) return result;

    // Deck entries are ball numbers, also their zero-based array indices.
    // Retain each new animation seed. Only the linear speed is residual.
    for (const n of G.deck) G.ballspeed[n] = 0;
    function occupied(x, y) {
      for (let i = 1; i < G.numballs; i++) {
        if (!L.truth(G.ballenab[i])) continue;
        const dx = x - L.num(G.ballh[i]), dy = y - L.num(G.ballv[i]);
        if (dx*dx + dy*dy < L.num(G.ballsquare) - 1e-8) return true;
      }
      return false;
    }
    if (occupied(L.num(G.ballh[0]), L.num(G.ballv[0]))) {
      M.spotcue();
      // If the surviving ball occupies the head spot, keep it in play
      // and use the first free position behind the spot on the centre line.
      let x = L.num(G.rspoth);
      while (occupied(x, L.num(G.rspotv)) && x + G.ballwidth <= G.bumperredge) x += G.ballwidth;
      G.ballh[0] = x;
      G.ballspeed[0] = 0;
      M.scantouching();
    }
    return result;
  };
}

export class BilliardsDirector extends Director {
  constructor(movie, canvas, assets, options = {}) {
    const seed = options.seed ?? Math.floor(Math.random() * 2 ** 31);
    super(movie, canvas, assets, { ...options, seed, frameClock: true, loadScripts });
    this.seed = seed;
    this.thinkMs = 0;      // virtual time spent inside suspended handlers
    this.thinkStepMs = options.thinkStepMs ?? THINK_STEP_MS; // what one updateStage costs in there
    this.sliceMs = 0;      // ...since the last frame was shown
    this.pending = null;   // a suspended handler (generator), resumed on the next tick
    this.clock = () => (this.frameCount * 1000) / movie.tempo + this.thinkMs;
    this.focusField = null; // editable field member with the keyboard focus
    this.stageDirty = false;
    this.zOrder = null;
    const B = this.B;
    // always bit-exact trig: the physics must agree between players
    B.sin = (x) => L.f(dsin(L.num(x)));
    B.cos = (x) => L.f(dcos(L.num(x)));
    B.atan = (x, y) => L.f(y === undefined ? datan(L.num(x)) : datan2(L.num(x), L.num(y)));
    B.getone = (l, v) => (l instanceof LList ? l.findIndex((x) => L.eqRaw(x, v)) + 1 : 0);
    B.getpos = B.getone;
    B.preloadmember = () => undefined;
    // Member names resolve to the lowest-numbered member of that name (two fields are "Names").
    this.memberNames.clear();
    for (const m of [...this.members.values()].sort((a, b) => a.lib - b.lib || a.slot - b.slot)) {
      const nm = (m.name || '').toLowerCase();
      if (nm && !this.memberNames.has(nm)) this.memberNames.set(nm, m);
    }
    // Background transparent / matte ink key out the sprite's backColor. The atlas encodes keys for
    // palette indices 0 and 2; any other backColor (the cue-ball hand uses 31) is keyed here by
    // its colour.
    for (const m of this.members.values()) {
      if (m.type !== 'bitmap' || !m.image || (m.depth !== 8 && m.depth !== 4)) continue;
      const base = m.variant.bind(m);
      m.variant = (ink, fore, back = 0) => {
        if ((ink !== 36 && ink !== 8) || back === 0 || back === 2) return base(ink, fore, back);
        const key = `${ink}:k${back}`;
        if (m.variants.has(key)) return m.variants.get(key);
        const c = keyed(base(0, fore, 0), this.color(back), ink === 8);
        m.variants.set(key, c);
        return c;
      };
    }
    // the main loop shows each frame once its ticks have run; updateStage just asks for that
    B.updatestage = () => { this.stageDirty = true; };
    // gotoNetPage/quit: the Quit button leaves the game (see main.js)
    B.quit = () => { this.quitRequested = true; this.onQuit?.(); };
    B.gotonetpage = () => { this.quitRequested = true; this.onQuit?.(); };
    this.difficultyController = new DifficultyController(this, options.difficulty, () =>
      new BilliardsDirector(structuredClone(movie), document.createElement('canvas'), { images: {}, sounds: {}, audio: null }, { seed, difficulty: 'original' }));
    guardContestRacks(this);
  }

  get difficulty() { return this.difficultyController.id; }

  get difficultyLocked() { return this.difficultyController.locked; }

  setDifficulty(value) { return this.difficultyController.set(value); }

  // ---------------------------------------------------------------- suspendable handlers

  callHandler(fn, args) {
    this.passed = false;
    try {
      const r = fn(...args);
      if (r && typeof r.next === 'function' && typeof r[Symbol.iterator] === 'function') {
        if (this.pending) throw new Error('a suspended handler is already running');
        this.pending = r;
        return this.resume();
      }
      return r;
    } catch (e) {
      console.error(e);
    }
  }

  // Run the suspended handler until it returns or a frame's worth of virtual time has passed.
  resume() {
    const frameMs = 1000 / this.movie.tempo;
    for (;;) {
      let r;
      try {
        r = this.pending.next();
      } catch (e) {
        console.error(e);
        this.pending = null;
        return undefined;
      }
      if (r.done) { this.pending = null; return r.value; }
      this.thinkMs += this.thinkStepMs;
      this.sliceMs += this.thinkStepMs;
      if (this.sliceMs >= frameMs) { this.sliceMs = 0; this.stageDirty = true; return undefined; }
    }
  }

  get thinking() { return Boolean(this.pending); }

  tick(sample) {
    L.resetGuard();
    sample = sample || this.input?.sample() || { h: this.mouse.h, v: this.mouse.v, down: this.mouse.down };
    if (this.pending) {
      // The playhead waits for the handler. The mouse is live (the handler polls it) but no
      // events are sent; a press that's still down afterwards is seen by the game's polling.
      this.mouse.h = sample.h; this.mouse.v = sample.v; this.mouse.down = sample.down;
      this.resume();
      if (this.pending) return;
      this.endFrame();
      return;
    }
    this.frameCount++;
    this.applyInput(sample);
    this.frameEvent('enterframe');
    if (this.pending) return;
    this.endFrame();
  }

  // `go` moves the playhead at once: non-puppet channels take the new frame's score data straight
  // away. preloadScore relies on it: it unpuppets channels 1-48, goes to the game frame, then
  // puppets every channel, freezing the game frame's sprites (not the menu's) in place.
  go(target) {
    super.go(target);
    if (this.nextFrame !== null && this.nextFrame !== this.frame) {
      this.frame = this.nextFrame;
      this.applyScore();
    }
  }

  endFrame() {
    this.frameEvent('exitframe');
    const target = this.nextFrame;
    this.nextFrame = null;
    this.frame = target !== null ? target : Math.min(this.frame + 1, this.movie.lastFrame);
    this.applyScore();
    this.frameEvent('prepareframe');
  }

  // ---------------------------------------------------------------- the

  the(name) {
    switch (name) {
      case 'optiondown': case 'shiftdown': case 'commanddown': return 0;
      case 'controldown': return this.controlDown ? 1 : 0;
    }
    return super.the(name);
  }

  // ---------------------------------------------------------------- sprites

  spriteProp(n, name) {
    const s = this.sprites[n];
    switch (name) {
      case 'rotation': return L.f(s.rotation || 0);
      case 'locz': return s.locZ ?? n;
      case 'left': return this.spriteRect(s).l;
      case 'top': return this.spriteRect(s).t;
      case 'right': return this.spriteRect(s).r;
      case 'bottom': return this.spriteRect(s).b;
      case 'editabletext': return 0;
      case 'fliph': case 'flipv': return 0;
      case 'quad': return L.list([]);
      case 'scriptinstancelist': return L.list([]);
    }
    return super.spriteProp(n, name);
  }

  setSpriteProp(n, name, v) {
    n = L.toInt(n);
    const s = this.sprites[n];
    if (!s) return;
    switch (name) {
      case 'rotation': s.rotation = L.num(v); return;
      case 'locz': s.locZ = L.toInt(v); this.zOrder = null; return;
      case 'quad': case 'editabletext': return;
    }
    super.setSpriteProp(n, name, v);
  }

  // Director draws sprites in locZ order (by default the channel number).
  drawOrder() {
    if (!this.zOrder) {
      const ch = this.sprites.slice(1).map((s) => s.n);
      this.zOrder = ch.sort((a, b) => (this.sprites[a].locZ ?? a) - (this.sprites[b].locZ ?? b) || a - b);
    }
    return this.zOrder;
  }

  spriteAt(x, y) {
    const order = this.drawOrder();
    for (let i = order.length - 1; i >= 0; i--) if (this.spriteHit(order[i], x, y)) return order[i];
    return 0;
  }

  // ---------------------------------------------------------------- members

  getProp(obj, name) {
    if (obj && obj.director === this) {
      switch (name) {
        case 'editable': return obj.editable ? 1 : 0;
        case 'scrolltop': return obj.scrollTop || 0;
        case 'hilite': return obj.hilite ? 1 : 0;
        case 'textfont': return obj.runs?.[0]?.font || 'Arial';
        case 'textsize': return obj.runs?.[0]?.size || 12;
      }
    }
    return super.getProp(obj, name);
  }

  setProp(obj, name, v) {
    if (obj && obj.director === this) {
      switch (name) {
        case 'editable':
          obj.editable = L.truth(v);
          if (!obj.editable && this.focusField === obj) this.blurField();
          return;
        case 'scrolltop': obj.scrollTop = L.num(v); return;
        case 'hilite': obj.hilite = L.truth(v); return;
        // `set the textFont/Size/Style of member` restyles the whole text
        case 'textfont': for (const r of obj.runs || []) r.font = L.str(v); return;
        case 'textsize': for (const r of obj.runs || []) r.size = L.toInt(v); return;
        case 'textstyle': for (const r of obj.runs || []) r.bold = /bold/i.test(L.str(v)) ? 1 : 0; return;
        case 'text':
          obj.text = L.str(v);
          if (this.focusField === obj) this.onFieldChange?.(obj);
          return;
      }
    }
    return super.setProp(obj, name, v);
  }

  setThe(name, obj, v) {
    if (obj && obj.director === this) return this.setProp(obj, name, v);
    if (obj === undefined && name === 'keydownscript') { this.keyDownScript = L.str(v); return undefined; }
    return super.setThe(name, obj, v);
  }

  // ---------------------------------------------------------------- keyboard and fields

  editableAt(x, y) {
    const n = this.spriteAt(x, y);
    const m = n ? this.spriteMember(this.sprites[n]) : null;
    return m && m.type === 'field' && m.editable ? m : null;
  }

  focus(m) {
    this.focusField = m;
    this.caretAt = this.frameCount;
    this.onFieldChange?.(m);
  }

  blurField() { this.focusField = null; this.onFieldBlur?.(); }

  // A key typed by the player: the keyDownScript, then the focused field, then keyDown handlers.
  keyDown(key, keyCode) {
    this.key = key.length === 1 ? key : key === 'Enter' ? '\r' : key === 'Backspace' ? '\b' : key === 'Tab' ? '\t' : '';
    this.keyCode = keyCode;
    // the keyDownScript runs first (it's a handler name here: globalKeyDownStuff, which shows the
    // version number on Ctrl+Tab and passes the key on)
    const primary = this.keyDownScript && this.M[this.keyDownScript.toLowerCase()];
    if (primary) {
      this.callHandler(primary, []);
      if (!this.passed) return;
    }
    const f = this.focusField;
    if (f && f.editable) {
      if (key === 'Backspace') f.text = (f.text || '').slice(0, -1);
      else if (key.length === 1) f.text = (f.text || '') + key;
      else if (key === 'Tab') this.nextField();
      this.caretAt = this.frameCount;
      this.onFieldChange?.(f);
    }
    this.frameEvent('keydown');
  }

  // Set a field's whole text (from a hidden <input> on phones).
  typeInto(m, text) {
    if (!m?.editable) return;
    m.text = text;
    this.caretAt = this.frameCount;
  }

  nextField() {
    const fields = [];
    for (const n of this.drawOrder()) {
      const s = this.sprites[n];
      const m = this.spriteMember(s);
      if (m?.type === 'field' && m.editable && s.visible && Math.abs(s.h) < 2000) fields.push(m);
    }
    if (!fields.length) return;
    this.focus(fields[(fields.indexOf(this.focusField) + 1) % fields.length]);
  }

  applyInput(sample) {
    const wasDown = this.mouse.down;
    super.applyInput(sample);
    if (sample.down && !wasDown) {
      // clicking an editable field focuses it; clicking elsewhere leaves the focus where it is
      const m = this.editableAt(sample.h, sample.v);
      if (m) this.focus(m);
    }
  }

  // ---------------------------------------------------------------- drawing

  drawChannels(ctx, from, to) {
    const own = this.ctx;
    this.ctx = ctx;
    for (const n of this.drawOrder()) {
      if (n < from || n > to) continue;
      const s = this.sprites[n];
      if (!s.slot || !s.visible) continue;
      const m = this.spriteMember(s);
      if (!m) continue;
      if (s.h > 2000 || s.h < -2000 || s.v > 2000 || s.v < -2000) continue;
      ctx.globalAlpha = s.blend >= 100 ? 1 : Math.max(0, s.blend) / 100;
      if (m.type === 'bitmap' && m.image) this.drawBitmapSprite(ctx, s, m);
      else if (m.type === 'text' || m.type === 'field') this.drawText(m, s);
      else if (m.type === 'shape') this.drawShape(ctx, s, m);
    }
    ctx.globalAlpha = 1;
    this.ctx = own;
  }

  drawBitmapSprite(ctx, s, m) {
    const r = this.spriteRect(s);
    // Live balls only need the member number and registration. Leave the
    // 15px bitmap undecoded unless a hit test or static icon needs it.
    if (m.slot>=97 && m.slot<=864 && drawRollingSprite(this,ctx,s,m,null,r)) return;
    const foreground = this.color(s.fore);
    const source = m.variant(s.ink, foreground, s.back);
    if (s.n === 1 && m.slot >= 1012 && m.slot <= 1014 && ctx.canvas.id === 'sharp-stage') {
      drawDisplayTable(this, ctx, sharpBitmap(m,source,foreground,4), r, m, source);
      return;
    }
    const c = sharpBitmap(m, source, foreground, this.displayScale);
    if (m.slot === 16 && drawRollingSprite(this, ctx, s, m, c, r)) return;
    if (s.n === this.G.leftscorespr && this.G.gametype === '#contest' &&
        this.sprites[70].slot === this.G.contestmem && m.slot>=877 && m.slot<=986) {
      // The original sends the hundreds face to hidden channel 38 even
      // though the panel is on 70. Read the live score so a scratch from
      // 100 back to 99 removes the prefix too. No score or sprite writes.
      const hundreds = Math.floor(this.M.readhackv(this.G.score1)/100);
      if (hundreds>0 && hundreds<=4) {
        const digit=this.members.get('1_'+(this.G.numbase+hundreds));
        const image=sharpBitmap(digit,digit.variant(s.ink,foreground,s.back),foreground,this.displayScale);
        ctx.drawImage(image,r.l-7,r.t,digit.w,digit.h);
      }
    }
    const w = r.r - r.l, h = r.b - r.t;
    if (s.rotation) {
      // rotation turns the sprite about its registration point (its loc)
      ctx.save();
      ctx.translate(s.h, s.v);
      ctx.rotate((s.rotation * Math.PI) / 180);
      ctx.drawImage(c, r.l - s.h, r.t - s.v, w, h);
      ctx.restore();
      return;
    }
    if (w !== c.width || h !== c.height) ctx.drawImage(c, r.l, r.t, w, h);
    else ctx.drawImage(c, Math.round(r.l), Math.round(r.t));
  }

  drawShape(ctx, s, m) {
    const r = this.spriteRect(s);
    const [cr, cg, cb] = this.color(s.fore);
    if (m.filled) {
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.fillRect(r.l, r.t, r.r - r.l, r.b - r.t);
    }
  }

  spriteRect(s) {
    const m = this.spriteMember(s);
    if (m && m.type === 'shape') return new LRect(s.h, s.v, s.h + (s.w || m.w), s.v + (s.hgt || m.h));
    if (m && (m.type === 'text' || m.type === 'field')) {
      // as with bitmaps, the score's size only applies to stretched sprites
      const w = (s.stretch && s.w) || m.w || s.w || 100, h = (s.stretch && s.hgt) || m.h || s.hgt || 16;
      return new LRect(s.h, s.v, s.h + w, s.v + h);
    }
    return super.spriteRect(s);
  }

  // Text and fields, drawn from the styles decoded from the cast (tools/billiards/build.py).
  drawText(m, s) {
    const text = m.text || '';
    const ctx = this.ctx;
    const r = this.spriteRect(s);
    const runs = m.runs?.length ? m.runs : [{ start: 0, font: 'Arial', size: 12, bold: 0, color: [0, 0, 0] }];
    const font = (run) => `${run.bold ? 'bold ' : ''}${run.size || 12}px ${fontStack(run.font || m.font)}`;
    // fields paint their background unless the sprite's ink makes it transparent
    if (m.type === 'field' && m.bg && s.ink !== 36 && s.ink !== 8) {
      ctx.fillStyle = `rgb(${m.bg[0]},${m.bg[1]},${m.bg[2]})`;
      ctx.fillRect(r.l, r.t, r.r - r.l, r.b - r.t);
    }
    const scrolls = m.boxType === 'scroll';
    // A scrolling text member wraps to its own width (351 for the rules), less the scroll bar and
    // an inset each side. The game scrolls the rules to fixed offsets (588, 948, 1307 px) for each
    // game's section: with 12px lines and this width, the 9-ball and Straight Pool headings land
    // exactly there, and Contest Play one line below its offset.
    const inset = scrolls ? TEXT_INSET : 0;
    const lay = this.layoutText(m, (scrolls ? (m.w || r.r - r.l) - SCROLLBAR - 2 * inset : r.r - r.l), runs, font);
    m.layout = lay;
    const viewH = r.b - r.t;
    const maxScroll = Math.max(0, lay.height - viewH);
    m.scrollMax = maxScroll;
    const top = scrolls ? Math.max(0, Math.min(m.scrollTop || 0, maxScroll)) : 0;
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.l, r.t, r.r - r.l, viewH);
    ctx.clip();
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const pad = m.type === 'field' ? 1 : inset;
    for (const line of lay.lines) {
      const y = r.t + line.y - top;
      if (y + line.h < r.t || y > r.b) continue;
      let x = r.l + pad + (m.align === 'center' ? (r.r - r.l - line.w) / 2 : m.align === 'right' ? r.r - r.l - line.w - 2 * pad : 0);
      for (const piece of line.pieces) {
        ctx.font = font(piece.run);
        const c = piece.run.color || [0, 0, 0];
        ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
        ctx.fillText(piece.text, Math.round(x), Math.round(y + line.ascent));
        x += piece.w;
      }
    }
    // the caret of the focused field blinks at the end of its text
    if (m === this.focusField && m.editable && Math.floor((this.frameCount - (this.caretAt || 0)) / 15) % 2 === 0) {
      const last = lay.lines[lay.lines.length - 1];
      const x = r.l + pad + (last ? last.w : 0) + 1;
      ctx.fillStyle = '#000';
      ctx.fillRect(Math.round(x), r.t + 2, 1, Math.max(8, Math.min(viewH - 3, 13)));
    }
    ctx.restore();
    if (scrolls) this.drawScrollbar(ctx, r, top, maxScroll, lay.height);
  }

  // Lines of styled text wrapped to `width`. Each line: {y, h, ascent, w, pieces: [{text, run, w}]}.
  layoutText(m, width, runs, font) {
    const key = `${m.text}|${width}|${JSON.stringify(runs)}`;
    if (m.layoutKey === key && m.layout) return m.layout;
    const ctx = this.ctx;
    const text = m.text || '';
    const runAt = (i) => { let r = runs[0]; for (const x of runs) if (x.start <= i) r = x; return r; };
    const lines = [];
    let y = 0;
    const wrap = m.type === 'text' || Boolean(m.wrap);
    let para = 0;
    for (const p of text.split('\r')) {
      // break the paragraph into words (keeping their spaces), each with its run
      const words = [];
      let i = 0;
      const re = /[^ ]+ *| +/g;
      let mm;
      while ((mm = re.exec(p))) {
        const run = runAt(para + mm.index);
        ctx.font = font(run);
        words.push({ text: mm[0], run, w: ctx.measureText(mm[0]).width, at: para + mm.index });
        i = mm.index + mm[0].length;
      }
      const lineRun = runAt(para);
      let line = { pieces: [], w: 0 };
      const flush = () => {
        const size = Math.max(lineRun.size || 12, ...line.pieces.map((q) => q.run.size || 12));
        const h = lineHeight(size);
        lines.push({ ...line, y, h, ascent: Math.round(size * 0.92), start: line.pieces[0]?.at ?? para });
        y += h;
        line = { pieces: [], w: 0 };
      };
      for (const w of words) {
        const trimmed = w.text.replace(/ +$/, '');
        ctx.font = font(w.run);
        const tw = ctx.measureText(trimmed).width;
        if (wrap && line.pieces.length && line.w + tw > width - 2) flush();
        const last = line.pieces[line.pieces.length - 1];
        if (last && last.run === w.run) { last.text += w.text; last.w += w.w; } else line.pieces.push({ ...w });
        line.w += w.w;
      }
      flush();
      para += p.length + 1;
    }
    m.layoutKey = key;
    return { lines, height: y };
  }

  drawScrollbar(ctx, r, top, maxScroll, total) {
    const x = r.r - SCROLLBAR, h = r.b - r.t;
    ctx.fillStyle = 'rgb(192,192,192)';
    ctx.fillRect(x, r.t, SCROLLBAR, h);
    const th = Math.max(16, (h * h) / total);
    const ty = r.t + (maxScroll ? ((h - th) * top) / maxScroll : 0);
    ctx.fillStyle = 'rgb(236,233,216)';
    ctx.fillRect(x + 1, Math.round(ty), SCROLLBAR - 2, Math.round(th));
    ctx.strokeStyle = 'rgb(128,128,128)';
    ctx.strokeRect(x + 1.5, Math.round(ty) + 0.5, SCROLLBAR - 3, Math.round(th) - 1);
  }

  // The scroll bar of a scrolling text sprite under a stage point, as {m, r}, or null.
  scrollbarAt(x, y) {
    for (const n of [...this.drawOrder()].reverse()) {
      const s = this.sprites[n];
      const m = this.spriteMember(s);
      if (!m || m.type !== 'text' || m.boxType !== 'scroll' || Math.abs(s.h) > 2000 || !s.visible) continue;
      const r = this.spriteRect(s);
      if (x >= r.r - SCROLLBAR && x < r.r && y >= r.t && y < r.b) return { m, r };
    }
    return null;
  }

  // Drag a scroll bar's thumb to stage y.
  dragScrollbar({ m, r }, y) {
    const h = r.b - r.t, total = m.layout?.height || h, th = Math.max(16, (h * h) / total);
    const f = Math.max(0, Math.min(1, (y - r.t - th / 2) / Math.max(1, h - th)));
    m.scrollTop = Math.round(f * (m.scrollMax || 0));
    this.stageDirty = true;
  }

  // Scroll the text member under a stage point (wheel, or dragging on phones).
  scrollTextAt(x, y, dy) {
    for (const n of [...this.drawOrder()].reverse()) {
      const s = this.sprites[n];
      const m = this.spriteMember(s);
      if (!m || m.type !== 'text' || !m.scrollMax || Math.abs(s.h) > 2000) continue;
      const r = this.spriteRect(s);
      if (x >= r.l && x < r.r && y >= r.t && y < r.b) {
        m.scrollTop = Math.max(0, Math.min(m.scrollMax, (m.scrollTop || 0) + dy));
        this.stageDirty = true;
        return true;
      }
    }
    return false;
  }


  render(fraction) {
    // Manual renders and replays can also run outside the animation loop.
    if (fraction === undefined) sampleBalls(this);
    this.displayFraction = fraction;
    presentBalls(this, fraction ?? 1);
    const ctx = this.ctx;
    const [r, g, b] = this.color(this.movie.stageColor ?? 255);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    const {width,height}=this.canvas;
    const table=this.stageClip && this.frame>=5 && this.frame<=11 &&
      this.sprites[1].visible && this.sprites[1].slot>=1012 && this.sprites[1].slot<=1014;
    if (this.stageClip) ctx.clearRect(width,0,5,height);
    if (table) {
      // The opaque table covers rows 0..343. Clear the HUD and its shared
      // fractional edge, then blit the cached table once across all 612 units.
      ctx.fillRect(0,343,width,height-343);
      this.drawChannels(ctx,1,1);
    } else ctx.fillRect(0,0,width,height);
    if (this.stageClip) { ctx.save(); ctx.clip(this.stageClip); }
    if (table && this.inGame && this.drawScoreStrip) {
      this.drawChannels(ctx,2,69);
      this.drawScoreStrip(ctx);
      this.drawChannels(ctx,83,this.sprites.length-1);
    } else this.drawChannels(ctx, table ? 2 : 1, this.sprites.length - 1);
    this.overlay?.draw(ctx);
    if (this.stageClip) ctx.restore();
    this.stageDirty = false;
  }

  // ---------------------------------------------------------------- game state, for tests and online play

  // Whose turn it is: 1 or 2 (the game's `player` global).
  get player() { return L.toInt(this.G.player) || 1; }

  // The game's mode: #pointer (aiming), #pull (drawing back), #move (balls rolling), #inhand
  // (placing the cue ball), #wait, #choose (stripes or solids?), #stopped ...
  get mode() { return this.G.mode; }

  // True when every ball is at rest and the game is waiting for the player whose turn it is.
  get atRest() {
    const G = this.G;
    if (this.pending || !G.ballspeed) return false;
    const m = G.mode;
    if (m === '#move' || m === '#juststopped' || m === '#stopped') return false;
    for (const s of G.ballspeed) if (L.num(s) > 0) return false;
    return true;
  }

  get gameOver() { return L.truth(this.G.gameover); }

  // On a game's frame (5-8: 8-ball, 9-ball, straight pool, contest), not the menus or the rules.
  get inGame() { return this.frame >= 5 && this.frame <= 8; }
}

const SCROLLBAR = 16;
const TEXT_INSET = 6;

// A copy of an opaque bitmap variant with pixels of colour `rgb` made transparent: all of them
// (background transparent), or only those connected to the edge (matte).
function keyed(src, [kr, kg, kb], edgeOnly) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const px = img.data, W = c.width, H = c.height;
  const isKey = (i) => px[i * 4] === kr && px[i * 4 + 1] === kg && px[i * 4 + 2] === kb;
  const clear = new Uint8Array(W * H);
  if (edgeOnly) {
    const stack = [];
    for (let x = 0; x < W; x++) stack.push(x, x + (H - 1) * W);
    for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
    while (stack.length) {
      const i = stack.pop();
      if (clear[i] || !isKey(i)) continue;
      clear[i] = 1;
      const x = i % W, y = (i - x) / W;
      if (x > 0) stack.push(i - 1);
      if (x < W - 1) stack.push(i + 1);
      if (y > 0) stack.push(i - W);
      if (y < H - 1) stack.push(i + W);
    }
  } else for (let i = 0; i < W * H; i++) clear[i] = isKey(i) ? 1 : 0;
  c.alpha = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (clear[i]) px[i * 4 + 3] = 0;
    c.alpha[i] = px[i * 4 + 3];
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Line spacing for a font size, as Director's text engine leaves it on Windows.
function lineHeight(size) { return size + 2; }

function fontStack(name) {
  const n = (name || 'Arial').toLowerCase();
  if (n.includes('courier')) return '"Courier New", Courier, monospace';
  if (n.includes('times')) return '"Times New Roman", Times, serif';
  return 'Arial, Helvetica, sans-serif';
}

// A hash over the whole game state (globals, sprites, frame, clock, random state): equal hashes
// mean two copies of the game are in step.
export function stateHash(D) {
  let h = 0x811c9dc5;
  const mix = (s) => {
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  };
  const snap = snapshot(D);
  mix(JSON.stringify(snap));
  return h.toString(16).padStart(8, '0');
}

// Everything needed to put another copy of the game in the same state (between frames, when no
// handler is suspended).
export function snapshot(D) {
  if (D.pending) throw new Error('cannot snapshot while a handler is suspended');
  const enc = (v) => encode(v);
  const globals = {};
  // lists longer than 300 are constant tables (the ball-roll animation's nextFrame, 1152 entries)
  for (const k of Object.keys(D.G).sort()) if (!(D.G[k] instanceof LList && D.G[k].length > 300)) globals[k] = enc(D.G[k]);
  return {
    frame: D.frame, nextFrame: D.nextFrame, frameCount: D.frameCount, thinkMs: D.thinkMs, sliceMs: D.sliceMs,
    rng: D.rng.state, mouse: { ...D.mouse }, clickOn: D.clickOn, cursor: D.cursor,
    globals,
    sprites: D.sprites.slice(1).map((s) => [s.puppet, s.lib, s.slot, s.ink, enc(s.h), enc(s.v), s.w, s.hgt, s.fore, s.back,
      s.blend, s.visible, s.stretch, s.rotation || 0, s.locZ ?? null]),
    members: [...D.members.values()].filter((m) => m.type === 'field' || m.type === 'text')
      .map((m) => [m.lib, m.slot, m.text, m.editable ? 1 : 0, m.scrollTop || 0]),
    sounds: D.soundChannels.map((c) => [c?.volume ?? 255, c?.busyUntil ?? 0]),
    ...(D.difficulty !== 'original' ? { ai: { difficulty: D.difficulty, rng: D.difficultyController.rngState, locked: D.difficultyLocked } } : {}),
  };
}

export function restore(D, snap) {
  resetBallDisplay(D);
  D.difficultyController.id = 'original';
  D.difficultyController.locked = snap.frame >= 5 && snap.frame <= 10;
  D.difficultyController.generation++;
  if (snap.ai) {
    D.difficultyController.id = normalizeDifficulty(snap.ai.difficulty);
    D.difficultyController.rngState = snap.ai.rng >>> 0;
    D.difficultyController.locked = Boolean(snap.ai.locked);
  }
  D.frame = snap.frame; D.nextFrame = snap.nextFrame; D.frameCount = snap.frameCount;
  D.thinkMs = snap.thinkMs; D.sliceMs = snap.sliceMs;
  D.rng.state = snap.rng;
  Object.assign(D.mouse, snap.mouse);
  D.clickOn = snap.clickOn; D.cursor = snap.cursor;
  for (const k of Object.keys(D.G)) if (!(D.G[k] instanceof LList && D.G[k].length > 300)) delete D.G[k];
  for (const [k, v] of Object.entries(snap.globals)) D.G[k] = decode(v);
  snap.sprites.forEach((a, i) => {
    const s = D.sprites[i + 1];
    [s.puppet, s.lib, s.slot, s.ink] = a;
    s.h = decode(a[4]); s.v = decode(a[5]);
    [, , , , , , s.w, s.hgt, s.fore, s.back, s.blend, s.visible, s.stretch, s.rotation] = a;
    s.locZ = a[14] ?? undefined;
  });
  D.zOrder = null;
  for (const [lib, slot, text, editable, scroll] of snap.members) {
    const m = D.members.get(`${lib}_${slot}`);
    if (m) { m.text = text; m.editable = Boolean(editable); m.scrollTop = scroll; }
  }
  snap.sounds.forEach(([volume, busyUntil], i) => {
    const c = D.soundChannels[i] || (D.soundChannels[i] = { volume: 255 });
    c.volume = volume; c.busyUntil = busyUntil;
  });
}

function encode(v) {
  if (v === undefined) return { u: 1 };
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (v instanceof L.LFloat) return { f: v.v };
  if (v instanceof LPoint) return { p: [encode(v.h), encode(v.v)] };
  if (v instanceof LRect) return { r: [encode(v.l), encode(v.t), encode(v.r), encode(v.b)] };
  if (v instanceof LList) return { l: v.map(encode) };
  if (v instanceof L.PropList) return { k: v.keys.map(encode), v: v.vals.map(encode) };
  if (v && v.lib !== undefined && v.slot !== undefined) return { m: [v.lib, v.slot] };
  return { x: String(v) };
}

function decode(v) {
  if (v === null || typeof v !== 'object') return v;
  if (v.u) return undefined;
  if ('f' in v) return L.f(v.f);
  if (v.p) return new LPoint(decode(v.p[0]), decode(v.p[1]));
  if (v.r) return new LRect(...v.r.map(decode));
  if (v.l) return LList.from(v.l.map(decode));
  if (v.k) { const p = new L.PropList(); p.keys = v.k.map(decode); p.vals = v.v.map(decode); return p; }
  if (v.m) return v.m;
  return undefined;
}

export { BALL_CHANNELS };
