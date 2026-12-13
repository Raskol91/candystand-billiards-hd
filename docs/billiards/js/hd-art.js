import { drawSharpLogo } from './hd-logos.js';
import { drawBed, drawTableFrame } from './hd-table-frame.js';
import { sharpenBall } from './hd-balls.js';
import { hasSharpComponent, sharpenComponent } from './hd-components.js';
import { hasSharpUi, sharpenUi } from './hd-ui.js';
import { sharpenTitle } from './hd-title.js';
import { fitInk } from './hd-source-art.js';

const bitmapCache = new WeakMap();
const tableSlots = new Set([1012, 1013, 1014]);
const preparedTier = new WeakMap();
const displayTables = new WeakMap();
const textureTier = density => Math.max(4, Math.min(8, Math.ceil(density / 2) * 2));

function makeSurface(width, height, scale) {
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const context = canvas.getContext('2d');
  context.scale(scale, scale);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  return { canvas, context };
}

function visualNoise(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// Six samples per table unit. Each octave wraps at both seams, including
// the diagonal fibres. The same height samples also light the cushion cloth.
let cloth;
function feltTexture() {
  if (cloth) return cloth;
  const tile = document.createElement('canvas');
  tile.width = tile.height = 1024;
  const ctx = tile.getContext('2d');
  const image = ctx.createImageData(1024, 1024);
  const random = visualNoise(0x143a2c);
  const fibre = Float32Array.from({ length: 1024 * 1024 }, () => random() - 0.5);
  const sample = (x, y) => fibre[((y & 1023) << 10) + (x & 1023)];
  function octave(x, y, period) {
    const a = Math.floor(x / period), b = Math.floor(y / period);
    const u = x / period - a, v = y / period - b;
    const wrap = 1024 / period - 1;
    const left = a & wrap, right = (a+1) & wrap;
    const top = b & wrap, bottom = (b+1) & wrap;
    return (1 - v) * ((1 - u) * sample(left, top) + u * sample(right, top))
         + v * ((1 - u) * sample(left, bottom) + u * sample(right, bottom));
  }
  for (let y = 0, i = 0; y < 1024; y++) {
    for (let x = 0; x < 1024; x++, i++) {
      const pile = octave(x + 256, y, 8);
      const nap = octave(x, y + 512, 64);
      const thread = sample(x-1, y+1) + sample(x+1, y-1)
        + 0.55 * (sample(x-2, y+2) + sample(x+2, y-2));
      const twist = Math.sin((x*192 + y*144) * Math.PI / 512 + pile*2 + nap*3);
      const value = Math.round(10*fibre[i] + 6*thread + 3*twist + 8*pile + 6*nap);
      const p = i*4;
      image.data[p] = image.data[p+1] = image.data[p+2] = value > 0 ? 235 : 15;
      image.data[p+3] = Math.min(39, Math.abs(value)*2);
    }
  }
  ctx.putImageData(image, 0, 0);
  cloth = tile;
  return cloth;
}

function paintBoard(context, member, originalCanvas) {
  const tile = feltTexture();
  drawBed(context, member.slot, tile);
  drawSharpLogo(context, member.slot, originalCanvas);
  drawTableFrame(context, member.slot, originalCanvas, tile);
}

function sharpenTable(member, originalCanvas, scale) {
  const { canvas, context } = makeSurface(member.w, member.h, scale);
  paintBoard(context,member,originalCanvas);
  return canvas;
}

// High-quality minification of a large cached table is expensive on a
// software canvas. Resolve it once at the exact device-pixel transform.
// Keep just the active presentation copy and re-use it for the rail clip.
export function drawDisplayTable(d, ctx, source, rect, member, originalCanvas) {
  const { a, d:sy } = ctx.getTransform();
  let table = displayTables.get(d);
  if (table?.source !== source || table.sx !== a || table.sy !== sy ||
      table.x !== rect.l || table.y !== rect.t) {
    const canvas = document.createElement('canvas');
    const left = Math.floor(rect.l*a), top = Math.floor(rect.t*sy);
    canvas.width = Math.ceil(rect.r*a)-left;
    canvas.height = Math.ceil(rect.b*sy)-top;
    const paint = canvas.getContext('2d');
    paint.setTransform(a,0,0,sy,-left,-top);
    paint.imageSmoothingQuality = 'high';
    if (a*member.w>source.width || sy*member.h>source.height) {
      // At high zoom cache one device-sized vector pass. The first frame
      // after a resize is complete, with no asynchronous texture swap.
      paint.translate(rect.l,rect.t);
      paintBoard(paint,member,originalCanvas);
    } else {
      paint.drawImage(source,rect.l,rect.t,rect.r-rect.l,rect.b-rect.t);
    }
    table = { canvas, left, top, source, sx:a, sy, x:rect.l, y:rect.t };
    displayTables.set(d,table);
  }
  ctx.save();
  ctx.resetTransform();
  ctx.drawImage(table.canvas, table.left, table.top);
  ctx.restore();
}


function sharpenCue(member, scale) {
  const { canvas, context } = makeSurface(member.w, member.h, scale);
  context.beginPath();
  context.moveTo(0.5, 2.6);
  context.lineTo(216.5, 5);
  context.lineTo(216.5, 7);
  context.lineTo(0.5, 9.4);
  context.closePath();
  context.clip();
  const lacquer = context.createLinearGradient(0, 2, 0, 10);
  lacquer.addColorStop(0, '#533621');
  lacquer.addColorStop(0.25, '#e0b973');
  lacquer.addColorStop(0.42, '#fff0b1');
  lacquer.addColorStop(0.66, '#d5a861');
  lacquer.addColorStop(1, '#573820');
  context.fillStyle = lacquer;
  context.fillRect(0, 0, 219, 12);
  context.fillStyle = '#513220';
  context.fillRect(0, 0, 67, 12);
  context.fillStyle = '#352721';
  for (let gripIndex = 0; gripIndex < 27; gripIndex++) context.fillRect(5 + gripIndex * 2, 0, 0.6, 12);
  context.fillStyle = '#d6c6a0';
  context.fillRect(66, 0, 2, 12);
  context.fillStyle = '#eee9d4';
  context.fillRect(209, 0, 6, 12);
  context.fillStyle = '#6e9cba';
  context.fillRect(215, 0, 3, 12);
  // Shade just the existing paint. Preserve even the fractional edge samples
  // from the clipped grip and tip, and keep the 217,6 rotation anchor intact.
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const random = visualNoise(0x7650);
  for (let row = 0, i = 0; row < canvas.height; row++) {
    const y = (row + 0.5) / scale;
    for (let col = 0; col < canvas.width; col++, i += 4) {
      if (!image.data[i+3]) continue;
      const x = (col + 0.5) / scale;
      const v = (y - 6) / (3.4 - 2.4 * (x - 0.5) / 216);
      const z = Math.sqrt(Math.max(0, 1 - v*v));
      const light = 0.42 + 0.6*z - 0.17*v;
      const gloss = Math.exp(-33 * (v + 0.34) ** 2);
      const noise = random() - 0.5;
      let r, g, b, finish;
      if (x < 66) {
        const wrap = Math.cos((x + 0.32*v)*Math.PI*2);
        const braid = Math.sin((x - 0.8*v)*Math.PI*4) * Math.sin(14*v);
        finish = 9*gloss + 7*wrap + 4*braid + 10*noise;
        r = 76; g = 45; b = 31;
        if (x < 4 || x >= 62) {
          r = 48; g = 30; b = 24;
          finish = 36*gloss + noise*5;
        }
      } else if (x < 68) {
        const edge = Math.min(x-66,68-x);
        r = 210; g = 183; b = 122;
        finish = 88*gloss + 44*Math.sin(8*x) - 64*Math.max(0,1-4*edge);
      } else if (x < 209) {
        const grain = 25*v + 0.07*x + 1.8*Math.sin(0.1*x+3*v);
        finish = 32*gloss + 6*Math.sin(grain) + 3*Math.sin(grain*2.8) + noise*7;
        r = 237; g = 193; b = 124;
      } else if (x < 215) {
        finish = 20*gloss + noise*3;
        r = 247; g = 241; b = 218;
      } else {
        finish = 33*noise + 6*gloss;
        r = 93; g = 151; b = 181;
      }
      image.data[i] = r*light + finish;
      image.data[i+1] = g*light + finish;
      image.data[i+2] = b*light + finish;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function sharpenNumber(member, foreground) {
  const { canvas, context } = makeSurface(member.w, member.h, 8);
  const number = member.slot < 887 ? String(member.slot - 877).padStart(2, '0') : String(member.slot - 887);
  context.fillStyle = Array.isArray(foreground) ? `rgb(${foreground.join(',')})` : '#e8da53';
  context.font = 'bold 100px Arial, sans-serif';
  const spacing = member.w/number.length;
  for(let i=0;i<number.length;i++) {
    const width=number[i]==='1'?4.55:5.85;
    fitInk(context,number[i],(i+0.5)*spacing-width/2,0.22,width,8.42);
  }
  return canvas;
}

// Called during display setup, before the first render or a density upgrade.
// Use the director's native ink cache as the identity, never as a paint target.
// The active table keeps its own device copy over the shared 4x bases.
export function prepareArtwork(director) {
  const tier = Math.max(textureTier(director.displayScale),Math.ceil(director.displayScale));
  const previous = preparedTier.get(director);
  if (previous >= tier) return;
  function prepare(slot, ink, fore = 255, back = 0) {
    const member = director.members.get('1_' + slot);
    if (!member?.image) return;
    const color = director.color(fore);
    sharpBitmap(member, member.variant(ink, color, back), color, tableSlots.has(slot) ? 4 : tier);
  }
  if (!previous) {
    // Include the variants selected by script as well as the initial frame.
    for (const slot of [52, 53, 54, 55, 56, 57, 58, 61, 62, 78, 81, 83, 84, 85,
      86, 87, 88, 997, 998, 999, 1000, 1001, 1003, 1004, 1005, 1006, 1009]) prepare(slot, 0);
    for (const slot of [14, 15, 16, 63, 64, 65, 73, 79, 80, 81]) prepare(slot, 8);
    for (const slot of [13, 47, 48, 49, 50, 51, 77, 90, 91, 92, 93, 94, 95, 1002]) prepare(slot, 36);
    for (const color of [3, 34]) {
      prepare(13, 36, color);
      prepare(14, 8, color);
    }
    for (const slot of [23, 24]) prepare(slot, 36, 255, 31);
    for (let slot = 97; slot <= 864; slot+=48) prepare(slot, 0);
    for (let slot = 877; slot <= 986; slot++) prepare(slot, 36, 5);
  }
  prepare(865, 36);
  if (!previous) for (const slot of tableSlots) prepare(slot, 0);
  preparedTier.set(director, tier);
}

export function sharpBitmap(member, originalCanvas, foreground, displayScale = 1) {
  const cached = bitmapCache.get(originalCanvas);
  const table = tableSlots.has(member.slot);
  const scalable = table || member.slot === 865;
  const scale = member.slot===865 ? Math.max(textureTier(displayScale), Math.ceil(displayScale))
    : table ? textureTier(displayScale) : 4;
  if (cached && (!scalable || cached.width >= member.w * scale)) return cached;
  const supported = hasSharpUi(member.slot) || member.slot === 61 || hasSharpComponent(member.slot) || table || (member.slot >= 97 && member.slot <= 865) || (member.slot >= 877 && member.slot <= 986);
  if (member.lib !== 1 || !supported || !member.w || !member.h) return originalCanvas;
  const canvas = member.slot === 61 ? sharpenTitle(member, originalCanvas)
    : hasSharpUi(member.slot) ? sharpenUi(member, originalCanvas, foreground)
    : hasSharpComponent(member.slot) ? sharpenComponent(member, originalCanvas, foreground)
    : table ? sharpenTable(member, originalCanvas, scale)
    : member.slot === 865 ? sharpenCue(member, scale)
    : member.slot >= 877 ? sharpenNumber(member, foreground)
    : sharpenBall(member, originalCanvas);
  bitmapCache.set(originalCanvas, canvas);
  return canvas;
}
