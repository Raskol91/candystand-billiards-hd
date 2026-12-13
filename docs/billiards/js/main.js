// Candystood Billiards: page, asset loading, layout, touch controls and name entry. Online play
// (lobby, lockstep, chat, private views) is the shared OnlineClient (web/js/online/), with
// billiards' part in online-adapter.js.
import { BilliardsDirector } from './runtime.js';
import { L } from '../../js/lingo.js';
import { PointerInput } from '../../js/input.js';
import { attachSharpDisplay, TABLE_WIDTH } from './hd-display.js';
import { sampleBalls } from './hd-balls.js';
import { readDifficulty } from './ai-difficulty.js';

const STAGE_W = 608, STAGE_H = 395;
const status = document.getElementById('status');
const canvas = document.getElementById('stage');
const shootButton = document.getElementById('shoot');
const isPhoneOrTablet = matchMedia('(pointer: coarse)').matches;
let app = { director: null }; // the OnlineClient once loaded (also window.billiards, for debugging)

async function loadImage(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

async function loadAssets() {
  const movie = await (await fetch('data/movie.json', { cache: 'no-store' })).json();
  const v = `?v=${movie.build}`;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const audio = AudioCtx ? new AudioCtx() : null;
  const entries = Object.entries(movie.members).filter(([, m]) => m.file);
  const images = {}, sounds = {};
  let done = 0;
  const total = entries.length + movie.atlases.length;
  const progress = () => { done++; status.textContent = `Loading… ${Math.round((done / total) * 100)}%`; };
  const sheets = await Promise.all(movie.atlases.map(async (url) => { const img = await loadImage(url + v); progress(); return img; }));
  for (const [key, m] of Object.entries(movie.members)) {
    if (m.atlas) images[key] = { sheet: sheets[m.atlas[0]], sx: m.atlas[1], sy: m.atlas[2], width: m.w, height: m.h };
  }
  await Promise.all(entries.map(async ([key, m]) => {
    try {
      if (m.type === 'sound' && audio) sounds[key] = await audio.decodeAudioData(await (await fetch(m.file + v)).arrayBuffer());
    } catch (e) {
      console.warn('failed to load', m.file, e);
    }
    progress();
  }));
  return { movie, assets: { images, sounds, audio } };
}

// ---------------------------------------------------------------- layout

// Fit the stage in the safe area. On low-density screens, snap to a whole number of device pixels
// per game pixel when that costs at most 15% of the size, so every pixel is the same size.
function layout() {
  const main = document.querySelector('main');
  const cs = getComputedStyle(main);
  const W = main.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const H = main.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const fit = (h) => {
    let w = STAGE_W * Math.min(W / TABLE_WIDTH, h / STAGE_H);
    const dpr = window.devicePixelRatio || 1;
    const k = Math.floor((w * dpr) / STAGE_W);
    if (dpr < 2 && k >= 1 && (k * STAGE_W) / dpr >= w * 0.85) w = (k * STAGE_W) / dpr;
    return w;
  };
  let w = fit(H);
  // The table's shape is close to most laptop screens', leaving no margin for the back-to-
  // Candystood button. On computers, give up a band at the top for it instead (phones and tablets
  // keep every pixel; the button shrinks to an arrow there).
  const BAND = 0;
  const band = !isPhoneOrTablet && (W - w) / 2 < 130 && H - (w * STAGE_H) / STAGE_W < BAND;
  if (band) w = fit(H - BAND);
  canvas.style.width = `${w}px`;
  // Center the complete table, including the decorative right rail.
  canvas.style.marginRight = `${w * (TABLE_WIDTH - STAGE_W) / STAGE_W}px`;
  canvas.style.height = `${(w * STAGE_H) / STAGE_W}px`;
  canvas.style.justifySelf = isPhoneOrTablet ? 'start' : '';
  canvas.style.alignSelf = band ? 'end' : '';
  placeShootButton();
  placeNameInput();
  app.placeNameField?.();
  app.display?.resize();
}

function placeShootButton() {
  const r = canvas.getBoundingClientRect();
  const region = window.innerWidth - r.right;
  let w, h, left, top;
  if (region >= 64) {
    w = Math.min(region - 14, 110); h = Math.max(48, Math.min(70, r.height * 0.18));
    left = r.right + (region - w) / 2; top = r.top + r.height * 0.55;
  } else {
    // no room beside the table: over the bottom bar's left end, clear of the buttons
    w = Math.max(90, r.width * 0.16); h = Math.max(44, r.height * 0.12);
    left = r.right - w - 8; top = r.top + r.height * (300 / STAGE_H) - h;
  }
  Object.assign(shootButton.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px` });
}

// ---------------------------------------------------------------- touch: aim, then hold SHOOT

// It's this player's shot to aim: the cue follows the pointer (#pointer) or is being drawn back.
// Online, only while it's your shot and you've caught up.
function phase() {
  const D = app.director;
  const G = D?.G;
  if (!D?.inGame || !G?.playertype || D.thinking || L.truth(G.rulesflag) || L.truth(G.gameover)) return 'other';
  if (app.paused || document.querySelector('dialog[open]')) return 'other';
  if (app.session && (!app.session.isOwner || app.session.backlog > 0)) return 'other';
  if (L.getAt(G.playertype, D.player) !== '#human') return 'other';
  return G.mode === '#pointer' || G.mode === '#pull' ? 'aim' : 'other';
}

function updateTouchControls() {
  app.input.update();
  const show = app.input.touchMode && phase() === 'aim';
  shootButton.style.display = show ? 'block' : 'none';
  if (!show && app.input.puttHeld && phase() !== 'aim') { app.input.endPutt(); shootButton.classList.remove('down'); }
}

shootButton.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  shootButton.setPointerCapture?.(e.pointerId);
  shootButton.classList.add('down');
  app.input.touchMode = true;
  app.input.startPutt();
});
const shootUp = () => { shootButton.classList.remove('down'); app.input.endPutt(); };
shootButton.addEventListener('pointerup', shootUp);
shootButton.addEventListener('pointercancel', shootUp);
shootButton.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------------------------------------------------------- names: a hidden text field

// The player entry screen's name fields are Director editable fields. Typing goes through a hidden
// <input> so phones bring up their keyboard; the field on the stage shows the text and caret.
const nameInput = document.createElement('input');
nameInput.type = 'text';
nameInput.maxLength = 20;
nameInput.autocomplete = 'off';
nameInput.spellcheck = false;
nameInput.setAttribute('aria-label', 'Screen name');
for (const [k, v] of [['data-1p-ignore', ''], ['data-lpignore', 'true'], ['data-bwignore', ''], ['data-form-type', 'other']]) nameInput.setAttribute(k, v);
Object.assign(nameInput.style, { position: 'fixed', opacity: '0', width: '1px', height: '1px', left: '0', top: '0', border: '0', padding: '0', fontSize: '16px' });
document.body.appendChild(nameInput);

function placeNameInput() {
  // keep it over the field so the page doesn't scroll to it when the keyboard opens
  const D = app.director, m = D?.focusField;
  const c = canvas.getBoundingClientRect();
  let x = c.left, y = c.top;
  if (m) {
    for (const s of D.sprites) if (s.slot === m.slot && s.lib === m.lib && Math.abs(s.h) < 2000) { x = c.left + (s.h * c.width) / STAGE_W; y = c.top + (s.v * c.height) / STAGE_H; }
  }
  nameInput.style.left = `${x}px`;
  nameInput.style.top = `${y}px`;
}

function focusNameInput(m) {
  nameInput.value = (m.text || '').replace(/\s+$/, '');
  placeNameInput();
  nameInput.focus({ preventScroll: true });
  try { nameInput.setSelectionRange(nameInput.value.length, nameInput.value.length); } catch (e) { /* ignore */ }
}

nameInput.addEventListener('input', () => {
  const D = app.director;
  if (D?.focusField) { D.typeInto(D.focusField, nameInput.value); }
});
nameInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  const D = app.director;
  if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); nameInput.blur(); }
  if (e.key === 'Tab' && D) {
    e.preventDefault();
    D.nextField();
    if (D.focusField) focusNameInput(D.focusField);
  }
});
nameInput.addEventListener('blur', () => { if (app.director?.focusField) app.director.blurField(); });

// ---------------------------------------------------------------- keyboard

// Offline only: online, keys never reach the shared game (T, Enter and Esc are the chat's), and
// nothing typed into the lobby's name field or the chat goes to the game either.
const keysToGame = (e) => app.director && !app.paused && !document.querySelector('dialog[open]') && !(e.target instanceof Element && e.target.closest('input, select, button, textarea, [contenteditable]'));
window.addEventListener('keydown', (e) => {
  if (!keysToGame(e)) return;
  app.director.controlDown = e.ctrlKey;
  app.director.keyDown(e.key, e.keyCode);
});
window.addEventListener('keyup', (e) => { if (keysToGame(e)) app.director.controlDown = e.ctrlKey; });

// ---------------------------------------------------------------- audio, gestures

let wentFullscreen = false;
function onGesture() {
  app.assets?.audio?.resume?.();
  if (wentFullscreen || !isPhoneOrTablet) return;
  wentFullscreen = true;
  const el = document.documentElement;
  if (el.requestFullscreen && !/iPhone|iPod/.test(navigator.userAgent)) {
    el.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') app.assets?.audio?.resume?.();
});

// ---------------------------------------------------------------- boot

async function boot() {
  const { movie, assets } = await loadAssets();
  status.hidden = true;
  // touch aims anywhere over the table, above the bottom bar (the game ignores presses below 342)
  const input = new PointerInput(canvas, { playfield: { left: 0, top: 0, right: STAGE_W - 1, bottom: 341 } });
  const director = new BilliardsDirector(movie, canvas, assets, { input, difficulty: readDifficulty() });
  director.onQuit = () => location.reload();
  director.onFieldBlur = () => { if (document.activeElement === nameInput) nameInput.blur(); };
  const display = attachSharpDisplay(director);
  app = { director, input, movie, assets, display };
  window.billiards = app;
  input.onKey = null; // the keyboard goes to the game through keyDown above (offline only)
  input.getPhase = phase;
  input.onGesture = onGesture;
  // The overlay (online offer, lobby, private views...) first; offline, the rules' scroll bar and
  // the name fields
  input.onScroll = (x, y, delta) => director.scrollTextAt(x, y, delta);
  input.onPointer = (type, x, y, e) => {
    // the rules' scroll bar belongs to the text, not to the game's scripts
    if (type === 'down') {
      const bar = app.director.scrollbarAt(x, y);
      if (bar) { app.scrollDrag = bar; app.director.dragScrollbar(bar, y); return true; }
    }
    if (app.scrollDrag) {
      app.director.dragScrollbar(app.scrollDrag, y);
      if (type === 'up') app.scrollDrag = null;
      return true;
    }
    // an editable field takes the keyboard focus straight away (phones only open their keyboard
    // from inside the tap itself)
    if (type === 'down') {
      const m = app.director.editableAt(x, y);
      if (m) { app.director.focus(m); focusNameInput(m); } else if (document.activeElement === nameInput) nameInput.blur();
    }
    return false;
  };
  layout();
  for (const ev of ['resize', 'orientationchange']) window.addEventListener(ev, () => requestAnimationFrame(layout));
  window.visualViewport?.addEventListener('resize', () => requestAnimationFrame(layout));
  director.boot();
  director.render();
  window.dispatchEvent(new Event('billiards-ready'));
  const interval = 1000 / movie.tempo;
  let previousTime = performance.now();
  let elapsed = 0;
  let rolling = false;
  let shown = 0;
  let menuHover = false;
  const controlsLoop = (now) => {
    // A frame requested during asset preparation can carry a timestamp
    // from before boot finished. Never start with a negative accumulator.
    const delta = Math.max(0,Math.min(now - previousTime, 250));
    previousTime = now;
    const paused = app.paused || document.hidden || document.querySelector('dialog[open]');
    if (paused) elapsed = 0;
    else {
      elapsed += delta;
      let steps = 0;
      while (elapsed >= interval && steps < 4) {
        // The menu reads its highlighted item on mouse-down, before the
        // next enterFrame computes a hover. A very fast tap can enqueue
        // both edges before that first hover. Leave the edges in the
        // input queue for one menu tick. Match input is never deferred.
        const menu = director.frame===1 || director.frame===30 ||
          (director.frame>=2 && director.frame<=4);
        menuHover = !menuHover && menu && !input.down && input.queue[0]==='down' &&
          (!director.frameCount || input.h!==director.mouse.h || input.v!==director.mouse.v);
        if (menuHover) director.tick({h:input.h,v:input.v,down:false});
        else director.tick();
        rolling = sampleBalls(director);
        elapsed -= interval;
        steps++;
      }
      if (steps || rolling) {
        // A dialog resets the simulation accumulator. Hold the last visible
        // subframe until time catches up instead of rolling backwards.
        if (steps) shown = 0;
        shown = rolling ? Math.max(shown,Math.min(1,elapsed/interval)) : 1;
        director.render(shown);
      }
    }
    canvas.style.cursor = director.cursor === 200 ? 'none' : 'default';
    updateTouchControls();
    app.updateDifficultyControl?.();
    requestAnimationFrame(controlsLoop);
  };
  requestAnimationFrame(controlsLoop);
}

boot().catch((e) => {
  status.textContent = 'Failed to load: ' + e.message;
  console.error(e);
});
