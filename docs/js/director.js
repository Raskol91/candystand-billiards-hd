// A small Macromedia Director 8 style runtime: score playback, sprite channels, cast members,
// inks, sounds, mouse input and Lingo event dispatch, drawn on an HTML canvas.
import { L, LList, PropList, LPoint, LRect, LFloat } from './lingo.js';
import { load as loadScripts } from './game.js';
import { dsin, dcos, datan, datan2 } from './detmath.js';

const CHANNELS = 150;
// Alpha codes written by tools/build_assets.py for Director's transparency keys.
const KEY0_EDGE = 254, KEY0_INNER = 253, KEY2_EDGE = 252, KEY2_INNER = 251;

const TYPE_SYMBOLS = {
  bitmap: '#bitmap', field: '#field', filmloop: '#filmLoop', text: '#text', script: '#script',
  sound: '#sound', shape: '#shape', palette: '#palette', button: '#button',
};

// Text styling for text/field members. The original text xtra styling isn't decoded, so these
// were matched by eye against screenshots of the game.
const TEXT_STYLE = {
  default: { font: 'bold 14px Arial, Helvetica, sans-serif', color: 'rgb(253,253,0)', bg: 'rgb(0,99,0)', align: 'center' },
  // Menu "Hole N" labels: a 69x16 box with the text centred ~38px in, as in footage of the original
  // (Hole 1's sprite is 99x23 in the score; the others are 69x16).
  holeLabel: { font: 'bold 14px Arial, Helvetica, sans-serif', color: 'rgb(253,253,0)', bg: 'rgb(0,99,0)', align: 'center',
    box: () => 76, bgSize: [69, 16] },
  player: { font: 'bold 14px Arial, Helvetica, sans-serif', color: '#fff', align: 'left', fit: 62 },
  score: { font: '11px Arial, Helvetica, sans-serif', color: '#333', align: 'left' },
  'loading text': { font: '14px "Times New Roman", Times, serif', color: '#222', align: 'center' },
  version: { font: '9px Arial, Helvetica, sans-serif', color: '#fff', align: 'left' },
  // Long multi-line text (the help screen) wraps inside its box and scrolls.
  body: { font: '12px Arial, Helvetica, sans-serif', color: null, align: 'left', wrap: true },
  // Menu help bubbles (members 289-294), shown while hovering a hole. The game centres them on the
  // thumbnail using the member's size, which isn't decoded, so they're drawn centred on the sprite.
  bubble: { font: 'bold 11px Arial, Helvetica, sans-serif', color: '#000', align: 'center', bubble: true },
  // Scorecard cells take their colour from the sprite's foreColor (black, or red when under par).
  // Digits centre in the text member's own box (51px; 118px for the two total columns), which is
  // wider than the score sprite - measured against gameplay footage.
  card: { font: '19px "Times New Roman", Times, serif', color: null, align: 'center',
    box: (m) => ((m.slot - 205) % 12 >= 10 ? 118 : 51) },
};

// Sidebar members: "Player N" names (31-34) and the stroke/total fields "Score N" (35-38).
function textStyleFor(m) {
  const name = (m.name || '').toLowerCase();
  if (TEXT_STYLE[name]) return TEXT_STYLE[name];
  if (m.lib === 1 && m.slot >= 31 && m.slot <= 34) return TEXT_STYLE.player;
  if (name.startsWith('score ')) return TEXT_STYLE.score;
  if (m.lib === 1 && m.slot >= 205 && m.slot <= 252) return TEXT_STYLE.card;
  if (m.lib === 1 && m.slot >= 289 && m.slot <= 294) return TEXT_STYLE.bubble;
  if ((m.text || '').length > 200) return TEXT_STYLE.body;
  if (/^Hole \d+$/.test(m.text || '')) return TEXT_STYLE.holeLabel;
  return TEXT_STYLE.default;
}

// Bitmaps live in atlas sheets; a member's image is {sheet, sx, sy, width, height}.
function drawBitmap(ctx, img, x = 0, y = 0) {
  if (img.sheet) ctx.drawImage(img.sheet, img.sx, img.sy, img.width, img.height, x, y, img.width, img.height);
  else ctx.drawImage(img, x, y);
}

class Member {
  constructor(d, director) {
    Object.assign(this, d);
    this.director = director;
    this.variants = new Map();
  }
  get number() { return (this.lib - 1) * 65536 + this.slot; }
  get typeSymbol() { return TYPE_SYMBOLS[this.type] || '#empty'; }
  get width() { return this.w ?? this.image?.width ?? 0; }
  get height() { return this.h ?? this.image?.height ?? 0; }

  // Canvas for this bitmap drawn with the given ink, built lazily from the alpha-encoded PNG.
  variant(ink, fore, back = 0) {
    const key = ink + ':' + (this.depth === 1 ? fore : '') + ':' + back;
    let c = this.variants.get(key);
    if (c) return c;
    const img = this.image;
    c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    drawBitmap(ctx, img);
    const data = ctx.getImageData(0, 0, c.width, c.height);
    const px = data.data;
    const removeEdge = ink === 8 || ink === 1 || ink === 36 || ink === 38 || ink === 33 || ink === 34 || ink === 39 || ink === 41;
    const removeInner = ink === 1 || ink === 36 || ink === 38 || ink === 33 || ink === 34 || ink === 39 || ink === 41;
    // Mask ink: the next cast member is a 1-bit mask, aligned to this bitmap by registration point.
    let mask = null, mw = 0, mh = 0, mdx = 0, mdy = 0;
    if (ink === 9) {
      const m = this.director.members.get(`${this.lib}_${this.slot + 1}`);
      if (m && m.image) {
        const mc = document.createElement('canvas');
        mw = mc.width = m.image.width; mh = mc.height = m.image.height;
        const mctx = mc.getContext('2d', { willReadFrequently: true });
        drawBitmap(mctx, m.image);
        mask = mctx.getImageData(0, 0, mw, mh).data;
        mdx = (m.regx ?? 0) - (this.regx ?? 0);
        mdy = (m.regy ?? 0) - (this.regy ?? 0);
      }
    }
    // the second key is palette index 2 unless the build says otherwise (member.key2)
    const [EDGE, INNER] = back === (this.key2 ?? 2) ? [KEY2_EDGE, KEY2_INNER] : [KEY0_EDGE, KEY0_INNER];
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3];
      if (a === EDGE) px[i + 3] = removeEdge ? 0 : 255;
      else if (a === INNER) px[i + 3] = removeInner ? 0 : 255;
      else if (a >= 251) px[i + 3] = 255;
      else px[i + 3] = Math.round(a * 255 / 250);
      if (this.depth === 1 && px[i + 3] && px[i] === 0) {
        px[i] = fore[0]; px[i + 1] = fore[1]; px[i + 2] = fore[2];
      }
      if (mask) {
        const p = i / 4, x = p % c.width + mdx, y = Math.floor(p / c.width) + mdy;
        const inside = x >= 0 && y >= 0 && x < mw && y < mh;
        px[i + 3] = inside && mask[(y * mw + x) * 4] < 128 ? 255 : 0;
      }
    }
    ctx.putImageData(data, 0, 0);
    c.alpha = new Uint8Array(px.length / 4);
    for (let i = 0, j = 0; i < px.length; i += 4, j++) c.alpha[j] = px[i + 3];
    this.variants.set(key, c);
    return c;
  }
}

class Sprite {
  constructor(n) {
    this.n = n;
    this.puppet = 0;
    this.clear();
  }
  clear() {
    this.lib = 0; this.slot = 0; this.ink = 0; this.h = 0; this.v = 0; this.w = 0; this.hgt = 0;
    this.fore = 255; this.back = 0; this.blend = 100; this.visible = 1; this.stretch = 0;
  }
  load(d) {
    [this.lib, this.slot, this.ink, this.h, this.v, this.w, this.hgt, this.fore, this.back, this.blend, this.stretch] = d;
    this.stretch = this.stretch || 0;
    if (!this.blend) this.blend = 100;
  }
}

class SpriteRef { constructor(n) { this.n = n; } toLingoString() { return `(sprite ${this.n})`; } }
class SoundRef { constructor(n) { this.n = n; } }
class CastLibRef { constructor(n) { this.n = n; } }

export class Director {
  // options: input (PointerInput or null for headless), seed (deterministic random()),
  // frameClock (`the ticks` advance with movie frames instead of wall time; used online),
  // loadScripts (another movie's transpiled Lingo; default: mini golf's game.js)
  constructor(movie, canvas, assets, options = {}) {
    this.movie = movie;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    canvas.width = movie.stage.width;
    canvas.height = movie.stage.height;
    this.members = new Map();
    this.memberNames = new Map();
    for (const [key, d] of Object.entries(movie.members)) {
      const m = new Member(d, this);
      if (assets.images[key]) m.image = assets.images[key];
      if (assets.sounds[key]) m.buffer = assets.sounds[key];
      this.members.set(key, m);
      const nm = (d.name || '').toLowerCase();
      if (nm && !this.memberNames.has(nm)) this.memberNames.set(nm, m);
    }
    // Lib 1 names shadow lib 2 names, as with Director's member-name lookup order.
    for (const m of this.members.values()) if (m.lib === 1 && m.name) this.memberNames.set(m.name.toLowerCase(), m);
    this.sprites = Array.from({ length: CHANNELS + 1 }, (_, i) => new Sprite(i));
    this.keyframes = Object.keys(movie.frames).map(Number).sort((a, b) => a - b);
    this.frame = 1;
    this.nextFrame = null;
    this.mouse = { h: 0, v: 0, down: false };
    this.input = options.input || null;
    this.frameCount = 0;
    this.muted = false;
    this.overlay = null;
    this.rng = options.seed !== undefined ? mulberry32(options.seed) : Math.random;
    this.clickOn = 0;
    this.currentSpriteNum = 0;
    this.startTime = performance.now();
    this.clock = options.frameClock
      ? () => this.frameCount * 1000 / movie.tempo
      : () => performance.now() - this.startTime;
    // Calendar time. Online it must be identical for every player, so it runs from a fixed date
    // on the frame clock and is formatted without locale.
    this.fixedTime = Boolean(options.frameClock);
    this.dateNow = this.fixedTime ? () => new Date(Date.UTC(2005, 5, 1, 12) + this.clock()) : () => new Date();
    this.passed = false;
    this.cursor = -1;
    this.audio = assets.audio;
    this.soundChannels = Array.from({ length: 9 }, () => ({ volume: 255, source: null, gain: null, busy: false }));
    this.G = {};
    this.M = {};
    this.B = makeBuiltins(this);
    this.scripts = (options.loadScripts || loadScripts)(this, this.G, this.M, this.B);
    for (const s of Object.values(this.scripts)) {
      if (s.kind === 'movie') for (const [k, fn] of Object.entries(s.handlers)) if (!(k in this.M)) this.M[k] = fn;
    }
  }

  // ---------------------------------------------------------------- members

  member(id, lib) {
    if (id instanceof Member) return id;
    if (typeof id === 'string') {
      const m = this.memberNames.get(id.toLowerCase());
      if (m && (lib === undefined || m.lib === L.toInt(lib))) return m;
      if (lib !== undefined) {
        for (const mm of this.members.values()) if (mm.lib === L.toInt(lib) && mm.name?.toLowerCase() === id.toLowerCase()) return mm;
      }
      return m || null;
    }
    let n = L.toInt(id);
    let l = lib !== undefined ? L.toInt(lib) : 1;
    if (n > 65535) { l = (n >> 16) + 1; n &= 0xffff; }
    return this.members.get(`${l}_${n}`) || { lib: l, slot: n, missing: true, typeSymbol: '#empty', number: (l - 1) * 65536 + n, width: 0, height: 0 };
  }

  spriteMember(s) {
    if (!s.slot) return null;
    const m = this.members.get(`${s.lib || 1}_${s.slot}`);
    return m || null;
  }

  // ---------------------------------------------------------------- score

  scoreFrameData(f) {
    let key = null;
    for (const k of this.keyframes) { if (k <= f) key = k; else break; }
    return key === null ? {} : this.movie.frames[key];
  }

  applyScore() {
    const data = this.scoreFrameData(this.frame);
    for (let ch = 1; ch <= CHANNELS; ch++) {
      const s = this.sprites[ch];
      if (s.puppet) continue;
      const d = data[ch];
      if (d) s.load(d); else s.clear();
    }
  }

  frameScript() {
    const fs = this.movie.frameScripts[this.frame];
    if (!fs) return null;
    return this.scripts[`behavior:${fs[1]}`] || null;
  }

  label(name) {
    const n = this.movie.labels[Object.keys(this.movie.labels).find((k) => k.toLowerCase() === L.str(name).toLowerCase())];
    return n || 0;
  }

  // ---------------------------------------------------------------- events

  callHandler(fn, args) {
    this.passed = false;
    try {
      return fn(...args);
    } catch (e) {
      console.error(e);
    }
  }

  // Dispatch to the frame script, falling through to movie scripts if unhandled or pass()ed.
  frameEvent(name, ...args) {
    const fs = this.frameScript();
    if (fs && fs.handlers[name]) {
      this.callHandler(fs.handlers[name], args);
      if (!this.passed) return;
    }
    if (this.M[name]) this.callHandler(this.M[name], args);
  }

  movieEvent(name, ...args) {
    if (this.M[name]) this.callHandler(this.M[name], args);
  }

  mouseEvent(name) {
    const n = this.spriteAt(this.mouse.h, this.mouse.v);
    if (name === 'mousedown') this.clickOn = n;
    if (n) {
      const s = this.sprites[n];
      const m = this.spriteMember(s);
      const script = m && m.lib === 1 ? this.scripts[`cast:${m.slot}`] : null;
      if (script && script.handlers[name]) {
        this.currentSpriteNum = n;
        this.callHandler(script.handlers[name], []);
        if (!this.passed) return;
      }
    }
    this.frameEvent(name);
  }

  pass() { this.passed = true; }

  // ---------------------------------------------------------------- playback

  // Movie start-up events (prepareMovie, first frame, startMovie).
  boot() {
    this.movieEvent('preparemovie');
    this.applyScore();
    this.frameEvent('prepareframe');
    this.movieEvent('startmovie');
    this.started = true;
  }

  // Play at the movie's tempo using local input.
  start() {
    this.boot();
    const interval = 1000 / this.movie.tempo;
    let last = performance.now();
    let acc = 0;
    const loop = (now) => {
      if (this.stopped) return;
      acc += Math.min(now - last, 250);
      last = now;
      let steps = 0;
      while (acc >= interval && steps < 4) {
        this.tick();
        acc -= interval;
        steps++;
      }
      if (steps) this.render();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() {
    this.stopped = true;
    for (let ch = 0; ch < this.soundChannels.length; ch++) this.stopSound(ch);
  }

  // Advance one movie frame. `sample` is the mouse for this frame ({h, v, down}); by default it
  // comes from the local pointer.
  tick(sample) {
    L.resetGuard();
    this.frameCount++;
    this.applyInput(sample || this.input?.sample() || { h: this.mouse.h, v: this.mouse.v, down: this.mouse.down });
    this.frameEvent('enterframe');
    this.frameEvent('exitframe');
    const target = this.nextFrame;
    this.nextFrame = null;
    this.frame = target !== null ? target : Math.min(this.frame + 1, this.movie.lastFrame);
    this.applyScore();
    this.frameEvent('prepareframe');
  }

  applyInput(sample) {
    this.mouse.h = sample.h;
    this.mouse.v = sample.v;
    if (sample.down && !this.mouse.down) { this.mouse.down = true; this.mouseEvent('mousedown'); }
    else if (!sample.down && this.mouse.down) { this.mouse.down = false; this.mouseEvent('mouseup'); }
  }

  go(target) {
    let f = target;
    if (typeof target === 'string') f = this.label(target);
    f = L.toInt(f);
    if (f > 0) this.nextFrame = f;
  }

  // ---------------------------------------------------------------- input

  spriteRect(s) {
    const m = this.spriteMember(s);
    if (!m) return new LRect(s.h, s.v, s.h + s.w, s.v + s.hgt);
    if (m.type === 'bitmap') {
      const mw = m.width, mh = m.height;
      // The score's width/height only apply to stretched sprites; otherwise the member's size wins.
      const w = s.stretch && s.w ? s.w : mw, h = s.stretch && s.hgt ? s.hgt : mh;
      const rx = (m.regx ?? 0) * (mw ? w / mw : 1), ry = (m.regy ?? 0) * (mh ? h / mh : 1);
      return new LRect(s.h - rx, s.v - ry, s.h - rx + w, s.v - ry + h);
    }
    return new LRect(s.h, s.v, s.h + (s.w || m.width), s.v + (s.hgt || m.height));
  }

  spriteHit(n, x, y) {
    const s = this.sprites[n];
    if (!s.slot || !s.visible) return false;
    const r = this.spriteRect(s);
    if (x < r.l || x >= r.r || y < r.t || y >= r.b) return false;
    const m = this.spriteMember(s);
    if (m && m.type === 'bitmap' && m.image && s.ink === 8) {
      const c = m.variant(s.ink, this.color(s.fore), s.back);
      const px = Math.floor(x - r.l), py = Math.floor(y - r.t);
      return c.alpha[py * c.width + px] > 0;
    }
    return true;
  }

  spriteAt(x, y) {
    for (let n = CHANNELS; n >= 1; n--) if (this.spriteHit(n, x, y)) return n;
    return 0;
  }

  within(a, b) { return this.intersects(a, b); }

  intersects(a, b) {
    a = a instanceof SpriteRef ? a.n : L.toInt(a);
    b = b instanceof SpriteRef ? b.n : L.toInt(b);
    const sa = this.sprites[a], sb = this.sprites[b];
    if (!sa.slot || !sb.slot) return 0;
    const ra = this.spriteRect(sa), rb = this.spriteRect(sb);
    const l = Math.max(ra.l, rb.l), t = Math.max(ra.t, rb.t), r = Math.min(ra.r, rb.r), btm = Math.min(ra.b, rb.b);
    if (l >= r || t >= btm) return 0;
    const ma = this.spriteMember(sa), mb = this.spriteMember(sb);
    // Shape-based test when both sprites have transparent backgrounds. Director documents this for
    // matte ink only, but hole 12 tests its background-transparent ball shadow against a full-stage
    // out-of-bounds mask and is only playable if ink 36 outlines count too.
    const shaped = (ink) => ink === 8 || ink === 36 || ink === 1;
    if (shaped(sa.ink) && shaped(sb.ink) && ma?.image && mb?.image) {
      const ca = ma.variant(sa.ink, this.color(sa.fore), sa.back), cb = mb.variant(sb.ink, this.color(sb.fore), sb.back);
      for (let y = Math.floor(t); y < btm; y++) {
        for (let x = Math.floor(l); x < r; x++) {
          const ia = (y - Math.floor(ra.t)) * ca.width + (x - Math.floor(ra.l));
          const ib = (y - Math.floor(rb.t)) * cb.width + (x - Math.floor(rb.l));
          if (ca.alpha[ia] && cb.alpha[ib]) return 1;
        }
      }
      return 0;
    }
    return 1;
  }

  // ---------------------------------------------------------------- drawing

  color(index) {
    if (index === 255 || index === undefined) return [0, 0, 0];
    if (index === 0) return [255, 255, 255];
    const p = this.movie.palette?.[index];
    return p || [0, 0, 0];
  }

  render() {
    const ctx = this.ctx;
    ctx.fillStyle = this.stageFill || '#000'; // a movie may show its own stage colour
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawChannels(ctx, 1, CHANNELS);
    this.overlay?.draw(ctx);
    this.canvas.style.cursor = this.overlay?.cursor?.() ?? (this.cursor === 200 ? 'none' : 'default');
  }

  // Draw sprite channels from..to onto ctx (another canvas's context too: online play draws a
  // private scorecard from a hidden copy of the game this way).
  drawChannels(ctx, from, to) {
    const own = this.ctx;
    this.ctx = ctx;
    for (let n = from; n <= to; n++) {
      const s = this.sprites[n];
      if (!s.slot || !s.visible) continue;
      const m = this.spriteMember(s);
      if (!m) continue;
      if (s.h > 2000 || s.h < -2000) continue;
      ctx.globalAlpha = s.blend >= 100 ? 1 : s.blend / 100;
      if (m.type === 'bitmap' && m.image) {
        const r = this.spriteRect(s);
        const c = m.variant(s.ink, this.color(s.fore), s.back);
        if (s.ink === 38 || s.ink === 39 || s.ink === 41) ctx.globalCompositeOperation = 'multiply';
        const w = r.r - r.l, h = r.b - r.t;
        if (w !== c.width || h !== c.height) ctx.drawImage(c, r.l, r.t, w, h);
        else ctx.drawImage(c, Math.round(r.l), Math.round(r.t));
        ctx.globalCompositeOperation = 'source-over';
      } else if (m.type === 'text' || m.type === 'field') {
        this.drawText(m, s);
      } else if (m.type === 'shape') {
        this.drawShape(ctx, m, s);
      }
    }
    ctx.globalAlpha = 1;
    this.ctx = own;
  }

  // Mini golf's only shape is the stage backdrop, filled with the custom tile from member 7.
  drawShape(ctx, m, s) {
    const tile = this.members.get('1_7');
    if (tile?.image && !this.tilePattern) this.tilePattern = ctx.createPattern(tile.variant(0, [0, 0, 0], 0), 'repeat');
    ctx.fillStyle = this.tilePattern || '#063';
    const rr = this.spriteRect(s);
    ctx.fillRect(rr.l, rr.t, rr.r - rr.l, rr.b - rr.t);
  }

  drawText(m, s) {
    const text = m.text || '';
    if (!text) return;
    const st = textStyleFor(m);
    const ctx = this.ctx;
    if (st.bubble) {
      ctx.font = st.font;
      const tw = Math.ceil(ctx.measureText(text).width) + 12, th = 18;
      const x0 = Math.max(2, Math.min(this.canvas.width - tw - 2, Math.round(s.h - tw / 2)));
      const y0 = Math.round(s.v - th / 2);
      ctx.fillStyle = '#ffffcc';
      ctx.fillRect(x0, y0, tw, th);
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 0.5, y0 + 0.5, tw - 1, th - 1);
      ctx.fillStyle = st.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x0 + tw / 2, y0 + th / 2 + 1);
      ctx.textAlign = 'left';
      return;
    }
    let r = this.spriteRect(s);
    if (st.bgSize) r = new LRect(r.l, r.t, r.l + st.bgSize[0], r.t + st.bgSize[1]);
    if (st.bg && s.ink === 0) {
      ctx.fillStyle = st.bg;
      ctx.fillRect(r.l, r.t, r.r - r.l, r.b - r.t);
    }
    ctx.font = st.font;
    if (st.color) ctx.fillStyle = st.color;
    else { const [cr, cg, cb] = this.color(s.fore); ctx.fillStyle = `rgb(${cr},${cg},${cb})`; }
    ctx.textAlign = st.align;
    const boxW = st.box ? st.box(m) : null;
    const boxR = boxW ? r.l + boxW : r.r;
    const x = st.align === 'center' ? (r.l + boxR) / 2 : st.align === 'right' ? boxR : r.l;
    const lh = parseInt(st.font.match(/(\d+)px/)[1], 10) + 3;
    if (st.wrap) {
      const lines = this.wrapText(text, r.r - r.l - 12);
      const maxScroll = Math.max(0, lines.length * lh - (r.b - r.t));
      m.scrollTop = Math.max(0, Math.min(m.scrollTop || 0, maxScroll));
      m.scrollMax = maxScroll;
      ctx.save();
      ctx.beginPath();
      ctx.rect(r.l, r.t, r.r - r.l, r.b - r.t);
      ctx.clip();
      ctx.textBaseline = 'top';
      lines.forEach((ln, i) => ctx.fillText(ln, x, r.t - m.scrollTop + i * lh));
      ctx.restore();
      if (maxScroll > 0) {
        // scroll thumb, standing in for the original text field's scrollbar
        const h = r.b - r.t, th = Math.max(16, h * h / (h + maxScroll));
        const ty = r.t + (h - th) * (m.scrollTop / maxScroll);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(r.r - 6, ty, 4, th);
      }
    } else {
      const lines = text.split('\r');
      if (lines.length === 1) {
        ctx.textBaseline = 'middle';
        ctx.fillText(lines[0], x, (r.t + r.b) / 2);
      } else {
        ctx.textBaseline = 'top';
        lines.forEach((ln, i) => ctx.fillText(ln, x, r.t + i * lh));
      }
    }
    ctx.textAlign = 'left';
  }

  wrapText(text, width) {
    const out = [];
    for (const para of text.split('\r')) {
      let line = '';
      for (const word of para.split(' ')) {
        const tryLine = line ? line + ' ' + word : word;
        if (line && this.ctx.measureText(tryLine).width > width) { out.push(line); line = word; } else line = tryLine;
      }
      out.push(line);
    }
    return out;
  }

  // Scroll an overflowing text sprite under the given stage point; returns true if it scrolled.
  scrollTextAt(x, y, dy) {
    for (let n = CHANNELS; n >= 1; n--) {
      const s = this.sprites[n];
      const m = this.spriteMember(s);
      if (!m || m.type !== 'text' || !m.scrollMax || s.h > 2000) continue;
      const r = this.spriteRect(s);
      if (x >= r.l && x < r.r && y >= r.t && y < r.b) {
        m.scrollTop = Math.max(0, Math.min(m.scrollMax, (m.scrollTop || 0) + dy));
        this.render();
        return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- sound

  playSound(ch, mem) {
    ch = L.toInt(ch);
    const c = this.soundChannels[ch] || (this.soundChannels[ch] = { volume: 255 });
    this.stopSound(ch);
    const m = this.member(mem);
    // Online, "is this channel busy?" must not depend on real audio timing: use the sound's length.
    // (a looping sound, member.loop from the build, keeps its channel busy until stopped)
    c.busyUntil = m?.loop ? Infinity : this.clock() + (m?.duration || 0) * 1000;
    if (!m || !m.buffer || !this.audio || this.muted) return;
    const src = this.audio.createBufferSource();
    src.buffer = m.buffer;
    src.loop = Boolean(m.loop);
    if (m.loop && m.loopEnd) { src.loopStart = m.loopStart; src.loopEnd = m.loopEnd; }
    const gain = this.audio.createGain();
    gain.gain.value = c.volume / 255;
    src.connect(gain).connect(this.audio.destination);
    src.onended = () => { if (c.source === src) c.busy = false; };
    c.source = src; c.gain = gain; c.busy = true;
    src.start();
  }

  stopSound(ch) {
    const c = this.soundChannels[L.toInt(ch)];
    if (c && c.source) {
      try { c.source.stop(); } catch (_) { /* already stopped */ }
      c.source = null;
      c.busy = false;
    }
    if (c && c.busyUntil === Infinity) c.busyUntil = 0; // a stopped loop is no longer busy
  }

  setVolume(ch, v) {
    const c = this.soundChannels[L.toInt(ch)] || (this.soundChannels[L.toInt(ch)] = { volume: 255 });
    c.volume = Math.max(0, Math.min(255, L.num(v)));
    if (c.gain) c.gain.gain.value = c.volume / 255;
  }

  // ---------------------------------------------------------------- property access for scripts

  ref(kind, a, b) {
    switch (kind) {
      case 'sprite': return new SpriteRef(L.toInt(a));
      case 'member':
      case 'field': return this.member(a, b);
      case 'sound': return new SoundRef(L.toInt(a));
      case 'castlib': return new CastLibRef(a);
    }
  }

  the(name) {
    const now = this.clock();
    switch (name) {
      case 'ticks': return Math.floor(now * 60 / 1000);
      case 'milliseconds': return Math.floor(now);
      case 'frame': return this.nextFrame ?? this.frame;
      case 'mouseh': return this.mouse.h;
      case 'mousev': return this.mouse.v;
      case 'mouseloc': return new LPoint(this.mouse.h, this.mouse.v);
      case 'mousedown': return this.mouse.down ? 1 : 0;
      case 'stageleft': case 'stagetop': return 0;
      case 'stageright': return this.canvas.width;
      case 'stagebottom': return this.canvas.height;
      case 'runmode': return 'Projector';
      case 'platform': return 'Windows,32';
      case 'environment': return L.plist(['#runMode', 'Projector', '#platform', 'Windows,32']);
      case 'colordepth': return 32;
      case 'memorysize': case 'freebytes': case 'freeblock': return 256 * 1024 * 1024;
      case 'maxinteger': return 2147483647;
      case 'desktoprectlist': return L.list([this.fixedTime ? new LRect(0, 0, 1024, 768) : new LRect(0, 0, screen.width, screen.height)]);
      case 'clickon': return this.clickOn;
      case 'currentspritenum': return this.currentSpriteNum;
      case 'keycode': return this.keyCode || 0;
      case 'key': return this.key || '';
      // 256 is Windows; a movie can be told it runs on a Mac (Director.machineType)
      case 'machinetype': return this.machineType ?? 256;
      case 'controldown': return 0;
      case 'date': case 'systemdate': {
        const d = this.dateNow(), u = this.fixedTime;
        const [Y, M, D, h, m, sec] = u
          ? [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()]
          : [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()];
        return { year: Y, month: M, day: D, seconds: h * 3600 + m * 60 + sec, toLingoString: () => `${M}/${D}/${Y}` };
      }
      case 'time': case 'long time': {
        const d = this.dateNow();
        if (!this.fixedTime) return d.toLocaleTimeString();
        const h = d.getUTCHours(), mm = String(d.getUTCMinutes()).padStart(2, '0'), ss = String(d.getUTCSeconds()).padStart(2, '0');
        return `${((h + 11) % 12) + 1}:${mm}${name === 'long time' ? ':' + ss : ''} ${h < 12 ? 'AM' : 'PM'}`;
      }
      case 'active3drenderer': return '#none';
    }
    console.warn('unknown the', name);
    return 0;
  }

  setThe(name, obj, v) {
    if (obj instanceof SpriteRef) return this.setSpriteProp(obj.n, name, v);
    if (obj instanceof SoundRef) { if (name === 'volume') this.setVolume(obj.n, v); return; }
    if (obj instanceof Member || obj?.missing) return this.setProp(obj, name, v);
    if (obj === undefined) return; // global settings (timeoutLength, exitLock...) don't apply here
    if (typeof obj === 'number') return this.setSpriteProp(obj, name, v);
  }

  theOf(name, obj) {
    if (obj instanceof SpriteRef) return this.spriteProp(obj.n, name);
    if (obj instanceof Member || obj?.missing) return this.getProp(obj, name);
    if (obj instanceof SoundRef) return name === 'volume' ? this.soundChannels[obj.n]?.volume ?? 255 : 0;
    return this.getProp(obj, name);
  }

  spriteProp(n, name) {
    const s = this.sprites[n];
    switch (name) {
      case 'loch': return s.h;
      case 'locv': return s.v;
      case 'loc': return new LPoint(s.h, s.v);
      case 'membernum': return s.slot ? (s.lib > 1 ? (s.lib - 1) * 65536 + s.slot : s.slot) : 0;
      case 'member': return this.spriteMember(s) || this.member(0);
      case 'castlibnum': return s.lib || 1;
      case 'ink': return s.ink;
      case 'puppet': return s.puppet;
      case 'visible': return s.visible;
      case 'rect': return this.spriteRect(s);
      case 'width': { const r = this.spriteRect(s); return r.r - r.l; }
      case 'height': { const r = this.spriteRect(s); return r.b - r.t; }
      case 'forecolor': return s.fore;
      case 'backcolor': return s.back;
      case 'blend': return s.blend;
      case 'trails': return s.trails || 0;
      case 'stretch': return s.stretch;
      case 'type': return s.slot ? 16 : 0;
      case 'rollover': return this.spriteHit(n, this.mouse.h, this.mouse.v) ? 1 : 0;
      case 'loch2': return s.h;
    }
    console.warn('unknown sprite prop', name);
    return 0;
  }

  setSpriteProp(n, name, v) {
    n = L.toInt(n);
    const s = this.sprites[n];
    if (!s) return;
    switch (name) {
      case 'loch': s.h = L.num(v); return;
      case 'locv': s.v = L.num(v); return;
      case 'loc': s.h = L.num(v.h); s.v = L.num(v.v); return;
      case 'membernum': {
        const num = L.toInt(v);
        const lib = num > 65535 ? (num >> 16) + 1 : (s.lib || 1);
        const slot = num > 65535 ? num & 0xffff : num;
        if (lib !== s.lib || slot !== s.slot) { s.lib = lib; s.slot = slot; s.w = 0; s.hgt = 0; }
        return;
      }
      case 'member': {
        const m = v instanceof Member ? v : this.member(v);
        if (m && (m.lib !== s.lib || m.slot !== s.slot)) { s.lib = m.lib; s.slot = m.slot; s.w = 0; s.hgt = 0; }
        return;
      }
      case 'ink': s.ink = L.toInt(v); return;
      case 'puppet': s.puppet = L.truth(v) ? 1 : 0; return;
      case 'visible': s.visible = L.truth(v) ? 1 : 0; return;
      case 'forecolor': s.fore = L.toInt(v); return;
      case 'backcolor': s.back = L.toInt(v); return;
      case 'blend': s.blend = L.toInt(v); return;
      case 'stretch': s.stretch = L.toInt(v); return;
      case 'width': s.w = L.toInt(v); return;
      case 'height': s.hgt = L.toInt(v); return;
      case 'trails': s.trails = L.truth(v) ? 1 : 0; return;
      case 'castlibnum': s.lib = L.toInt(v); return;
    }
    console.warn('unknown sprite set', name);
  }

  getProp(obj, name) {
    if (obj instanceof SpriteRef) return this.spriteProp(obj.n, name);
    if (obj instanceof Member || obj?.missing) {
      switch (name) {
        case 'text': return obj.text ?? '';
        case 'number': return obj.number;
        case 'name': return obj.name ?? '';
        case 'type': return obj.typeSymbol;
        case 'width': return obj.width;
        case 'height': return obj.height;
        case 'mediaready': return 1;
        case 'castlibnum': return obj.lib;
        case 'rect': return new LRect(0, 0, obj.width, obj.height);
        case 'regpoint': return new LPoint(obj.regx ?? 0, obj.regy ?? 0);
        case 'membernum': return obj.slot;
        case 'editabletext': return 0;
      }
      if (obj.lingoProps && name in obj.lingoProps) return obj.lingoProps[name];
      console.warn('unknown member prop', name);
      return 0;
    }
    if (obj instanceof LPoint) {
      if (name === 'loch') return obj.h;
      if (name === 'locv') return obj.v;
    }
    if (obj instanceof LRect) {
      switch (name) {
        case 'left': return obj.l; case 'top': return obj.t; case 'right': return obj.r; case 'bottom': return obj.b;
        case 'width': return L.sub(obj.r, obj.l); case 'height': return L.sub(obj.b, obj.t);
      }
    }
    if (obj instanceof LList) {
      if (name === 'count') return obj.length;
    }
    if (obj instanceof PropList) {
      if (name === 'count') return obj.keys.length;
      return L.getAt(obj, '#' + name);
    }
    if (typeof obj === 'string' && name === 'length') return obj.length;
    if (obj && typeof obj === 'object' && name in obj) return obj[name];
    return undefined;
  }

  setProp(obj, name, v) {
    if (obj instanceof SpriteRef) return this.setSpriteProp(obj.n, name, v);
    if (obj instanceof Member) {
      if (name === 'text') { obj.text = L.str(v); return; }
      (obj.lingoProps ||= {})[name] = v; // textFont, textSize, textStyle, editable...
      return;
    }
    if (obj instanceof LPoint) { if (name === 'loch') obj.h = v; else if (name === 'locv') obj.v = v; return; }
    if (obj instanceof LRect) { const k = { left: 'l', top: 't', right: 'r', bottom: 'b' }[name]; if (k) obj[k] = v; return; }
    if (obj instanceof PropList) { L.setAt(obj, '#' + name, v); return; }
    if (obj && typeof obj === 'object') obj[name] = v;
  }

  method(obj, name, ...args) {
    switch (name) {
      case 'add': case 'append': return this.B.add(obj, ...args);
      case 'addprop': return this.B.addprop(obj, ...args);
      case 'deleteone': return this.B.deleteone(obj, ...args);
      case 'getat': return L.getAt(obj, args[0]);
      case 'setat': return L.setAt(obj, args[0], args[1]);
      case 'count': return this.B.count(obj);
      case 'getaprop': return this.B.getaprop(obj, ...args);
    }
    console.warn('unknown method', name);
    return undefined;
  }

  callValue() { return undefined; }
}

// Small seeded PRNG so every player's copy of the game draws the same random numbers.
// Its state can be read and restored for online-play snapshots.
function mulberry32(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  Object.defineProperty(next, 'state', { get: () => a, set: (v) => { a = v >>> 0; } });
  return next;
}

function makeBuiltins(D) {
  const num = L.num;
  const noop = () => undefined;
  const B = {
    abs: (x) => (L.isFloat(x) ? L.f(Math.abs(num(x))) : Math.abs(num(x))),
    // online play uses bit-exact versions so every player's physics agree
    sin: (x) => L.f(D.fixedTime ? dsin(num(x)) : Math.sin(num(x))),
    cos: (x) => L.f(D.fixedTime ? dcos(num(x)) : Math.cos(num(x))),
    atan: (x, y) => L.f(y === undefined ? (D.fixedTime ? datan(num(x)) : Math.atan(num(x)))
      : (D.fixedTime ? datan2(num(x), num(y)) : Math.atan2(num(x), num(y)))),
    sqrt: (x) => L.f(Math.sqrt(num(x))),
    power: (a, b) => L.f(Math.pow(num(a), num(b))),
    float: (x) => L.f(num(x)),
    integer: (x) => (typeof x === 'string' && isNaN(parseFloat(x)) ? undefined : L.lingoRound(num(x))),
    integerp: (x) => (typeof x === 'number' ? 1 : 0),
    random: (n) => 1 + Math.floor(D.rng() * Math.max(1, L.toInt(n))),
    bitand: (a, b) => L.toInt(a) & L.toInt(b),
    bitor: (a, b) => L.toInt(a) | L.toInt(b),
    bitxor: (a, b) => L.toInt(a) ^ L.toInt(b),
    string: (x) => L.str(x),
    symbol: (x) => '#' + L.str(x),
    value: (x) => {
      const s = L.str(x).trim();
      if (/^-?\d+$/.test(s)) return parseInt(s, 10);
      if (/^-?\d*\.\d+$/.test(s)) return L.f(parseFloat(s));
      if (s[0] === '"' && s[s.length - 1] === '"') return s.slice(1, -1);
      return undefined;
    },
    length: (s) => L.str(s).length,
    chars: (s, a, b) => L.str(s).slice(L.toInt(a) - 1, L.toInt(b)),
    chartonum: (s) => (L.str(s).length ? L.str(s).charCodeAt(0) : 0),
    numtochar: (n) => String.fromCharCode(L.toInt(n)),
    offset: (sub, s) => L.str(s).toLowerCase().indexOf(L.str(sub).toLowerCase()) + 1,
    voidp: (x) => (x === undefined ? 1 : 0),
    listp: (x) => (x instanceof LList || x instanceof PropList ? 1 : 0),
    ilk: (x, t) => {
      const k = x instanceof LList ? '#list' : x instanceof PropList ? '#propList' : x instanceof LPoint ? '#point'
        : x instanceof LRect ? '#rect' : x instanceof LFloat ? '#float' : typeof x === 'number' ? '#integer'
        : typeof x === 'string' ? (x[0] === '#' ? '#symbol' : '#string') : x === undefined ? '#void' : '#object';
      return t === undefined ? k : (L.eqRaw(k, t) ? 1 : 0);
    },
    list: (...a) => L.list(a),
    point: (h, v) => new LPoint(h, v),
    rect: (l, t, r, b) => (l instanceof LPoint ? new LRect(l.h, l.v, t.h, t.v) : new LRect(l, t, r, b)),
    inside: (p, r) => (num(p.h) >= num(r.l) && num(p.h) < num(r.r) && num(p.v) >= num(r.t) && num(p.v) < num(r.b) ? 1 : 0),
    count: (x) => (x instanceof LList ? x.length : x instanceof PropList ? x.keys.length : x instanceof LPoint ? 2 : x instanceof LRect ? 4 : 0),
    getat: (l, i) => L.getAt(l, i),
    setat: (l, i, v) => L.setAt(l, i, v),
    add: (l, v) => { if (l instanceof LList) l.push(v); },
    append: (l, v) => { if (l instanceof LList) l.push(v); },
    addprop: (l, k, v) => { if (l instanceof PropList) { l.keys.push(k); l.vals.push(v); } },
    getaprop: (l, k) => (l instanceof PropList ? (l.find(k) < 0 ? undefined : l.vals[l.find(k)]) : L.getAt(l, k)),
    deleteone: (l, v) => {
      if (l instanceof LList) { const i = l.findIndex((x) => L.eqRaw(x, v)); if (i >= 0) l.splice(i, 1); }
    },
    delete: noop,
    duplicate: (x) => L.duplicate(x),
    sort: (l) => {
      if (l instanceof LList) l.sort((a, b) => (L.lt(a, b) ? -1 : L.gt(a, b) ? 1 : 0));
      return l;
    },
    go: (f) => D.go(f),
    label: (n) => D.label(n),
    updatestage: () => D.render(),
    puppetsound: (a, b) => (b === undefined ? D.playSound(1, a) : D.playSound(a, b)),
    sound_stop: (ch) => D.stopSound(ch),
    sound_playfile: noop,
    soundbusy: (ch) => {
      const c = D.soundChannels[L.toInt(ch)];
      if (D.fixedTime) return c && D.clock() < (c.busyUntil || 0) ? 1 : 0;
      return c?.busy ? 1 : 0;
    },
    cursor: (c) => { D.cursor = typeof c === 'number' ? c : -1; },
    rollover: (n) => (n === undefined ? D.spriteAt(D.mouse.h, D.mouse.v) : D.spriteHit(L.toInt(n), D.mouse.h, D.mouse.v) ? 1 : 0),
    dontpassevent: noop,
    put: (...a) => console.log('[lingo]', ...a.map(L.str)),
    alert: (s) => console.warn('[alert]', L.str(s)),
    quit: () => { D.quitRequested = true; window.dispatchEvent(new CustomEvent('director-quit')); },
    // Network/tracking features of the hosted game have no meaning offline.
    externalparamvalue: () => undefined,
    getnettext: () => 0,
    postnettext: () => 0,
    preloadnetthing: () => 0,
    netdone: () => 1,
    netabort: noop,
    gotonetpage: noop,
    getpref: () => undefined,
    setpref: noop,
    urlencode: (x) => encodeURIComponent(L.str(x)),
    clearglobals: noop,
    updatescore: noop,
    deleteat: (l, i) => {
      if (l instanceof LList) l.splice(L.toInt(i) - 1, 1);
      else if (l instanceof PropList) { const k = L.toInt(i) - 1; l.keys.splice(k, 1); l.vals.splice(k, 1); }
    },
    // rect intersection; rect(0, 0, 0, 0) when they don't overlap
    intersect: (a, b) => {
      const l = Math.max(num(a.l), num(b.l)), t = Math.max(num(a.t), num(b.t));
      const r = Math.min(num(a.r), num(b.r)), btm = Math.min(num(a.b), num(b.b));
      return r <= l || btm <= t ? new LRect(0, 0, 0, 0) : new LRect(l, t, r, btm);
    },
    getpos: (l, v) => (l instanceof LList ? l.findIndex((x) => L.eqRaw(x, v)) + 1 : 0),
  };
  return new Proxy(B, {
    get(t, k) {
      if (k in t) return t[k];
      console.warn('missing builtin', k);
      return noop;
    },
  });
}

export function rToGlobal(D) {
  return D;
}
