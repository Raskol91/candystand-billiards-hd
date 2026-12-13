import { fitInk, sharpenSourceBitmap } from './hd-source-art.js';
import { drawRackIcon } from './hd-balls.js';

const imageSources = new Map([
  [23, 'assets/hd-menu/placement-yes-v1.png'],
  [24, 'assets/hd-menu/placement-no-v1.png'],
  [61, 'assets/hd-menu/title-v1.png'],
  [48, 'assets/hd-menu/choose-prompt-v1.png'],
  [1009, 'assets/hd-menu/table-chooser-v1.png'],
  [73, 'assets/hd-menu/player-selection-v1.png'],
  [78, 'assets/hd-menu/scoreboard-v1.png'],
  [80, 'assets/hd-menu/controls-v1.png'],
  [81, 'assets/hd-menu/last-sunk-v1.png'],
  [84, 'assets/hd-menu/contest-hud-v1.png'],
  [63, 'assets/hd-menu/eight-ball-panel-v1.png'],
  [64, 'assets/hd-menu/nine-ball-panel-v1.png'],
  [65, 'assets/hd-menu/straight-panel-v1.png'],
  [1002, 'assets/hd-menu/play-hover-v1.png'],
  [2001, 'assets/hd-menu/mode-8-ball-v2.png'],
  [2002, 'assets/hd-menu/mode-9-ball-v2.png'],
  [2003, 'assets/hd-menu/mode-straight-v2.png'],
  [2004, 'assets/hd-menu/mode-contest-v2.png'],
  [2005, 'assets/hd-menu/mode-actions-v2.png'],
  [2101, 'assets/hd-menu/brushed-metal-texture-v1.png'],
]);

const rolloverSources = new Map([
  [997, [62, 4, 4]],
  [998, [62, 119, 4]],
  [999, [62, 232, 4]],
  [1000, [62, 346, 4]],
  [1001, [62, 463, 4]],
  [1003, [62, 463, 26]],
  [1004, [1009, 2, 0]],
  [1005, [1009, 122, 0]],
  [1006, [1009, 245, 0]],
]);

const modeHoverPaths = new Map([
  [997, new Path2D('M1.6 1.6H68L103.4 23V99.4H1.6Z')],
  [998, new Path2D('M1.6 1.6H68L102.4 22V99.4H1.6Z')],
  [999, new Path2D('M13 1.6H112L105 15V99.4H1.6V23Z')],
  [1000, new Path2D('M14 1.6H111.4V99.4H1.6V22Z')],
  [1001, new Path2D('M1.6 1.6H111.4V85.4L1.6 20Z')],
  [1003, new Path2D('M1.6 2L111.4 66V77.4H1.6Z')],
]);

const contentTargets = new Map([
  [48, [0, 1, 286, 15]],
  [62, [5, 0, 570, 105]],
  [63, [0, 0, 490, 111]],
  [64, [0, 0, 490, 111]],
  [65, [0, 0, 487, 104]],
  [78, [0, 0, 334, 39]],
  [80, [0, 1, 121, 38]],
  [81, [0, 0, 53, 38]],
  [84, [0, 0, 359, 37]],
  [1009, [0, 2, 361, 103]],
]);

const metalAreas = new Map([
  [55, [[82, 2, 295, 14]]],
  [78, [[3, 1, 328, 12]]],
  [81, [[2, 1, 49, 12]]],
  [84, [[3, 1, 175, 12]]],
]);
const metalSize = 256;
let metalGrain;

function getMetalGrain() {
  if (metalGrain) return metalGrain;
  const image = images.get(2101)?.image;
  if (!image) return null;
  const canvas = document.createElement('canvas');
  canvas.width = metalSize;
  canvas.height = metalSize;
  const context = canvas.getContext('2d');
  context.drawImage(image, image.width / 4, image.height / 4, image.width / 2, image.height / 2, 0, 0, metalSize, metalSize);
  const pixels = context.getImageData(0, 0, metalSize, metalSize).data;
  const values = Float32Array.from({ length: metalSize ** 2 }, (_, index) => pixels[index * 4]);
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  metalGrain = values.map(value => Math.max(-9, Math.min(9, (value - average) * 1.3)));
  return metalGrain;
}

function addMetalGrain(canvas, member, slot = member.slot) {
  const grain = getMetalGrain();
  if (!grain) return;
  const scale = canvas.width / member.w;
  const context = canvas.getContext('2d');
  for (const region of metalAreas.get(slot)) {
    const [left, top, width, height] = region.map(value => value * scale);
    const detail = context.getImageData(left, top, width, height);
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        const offset = (row * width + column) * 4;
        if (detail.data[offset + 3] !== 255) continue;
        const brightness = (detail.data[offset] + detail.data[offset + 1] + detail.data[offset + 2]) / 3;
        if (brightness < 55) continue;
        const feather = Math.min(1, Math.min(column, row, width - 1 - column, height - 1 - row) / scale);
        const strength = Math.min(1, (brightness - 55) / 50) * feather;
        const sheen = 10 / (1 + (column / width - 0.29)**2 * 46) - 2;
        const shift = (grain[(row % metalSize) * metalSize + column % metalSize] + sheen) * strength;
        for (let channel = 0; channel < 3; channel++) detail.data[offset + channel] += shift;
      }
    }
    context.putImageData(detail, left, top);
  }
}

// Local contrast belongs to the shared illustration, before cropping a
// hover from it. Work on RGB only, away from any transparent matte.
function clarify(context, pixels) {
  const { width, height, data } = pixels;
  const light = new Uint8Array(width*height);
  for (let i = 0; i < light.length; i++) {
    light[i] = (data[4*i] + 2*data[4*i+1] + data[4*i+2]) >> 2;
  }
  for (let y = 2; y < height-2; y++) {
    for (let x = 2, i = y*width+2; x < width-2; x++,i++) {
      if (data[4*i+3] !== 255 || light[i] < 9 || light[i] > 247) continue;
      const blur = (light[i-2]+light[i+2]+light[i-width*2]+light[i+width*2])*0.25;
      const shift = Math.max(-8,Math.min(8,(light[i]-blur)*0.28));
      data[4*i] += shift;
      data[4*i+1] += shift;
      data[4*i+2] += shift;
    }
  }
  context.putImageData(pixels,0,0);
}

function prepareIllustration(image, slot) {
  const ignoreWhite = slot >= 63 && slot <= 65;
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const picture = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = picture.data;
  if (!contentTargets.has(slot)) {
    clarify(context, picture);
    return { image: canvas, bounds: null };
  }
  let left = canvas.width;
  let top = canvas.height;
  let right = -1;
  let bottom = -1;
  for (let pixelY = 0; pixelY < canvas.height; pixelY++) {
    // Two bright border rows in the straight-pool panel are outside the
    // printed card. Counting them as art crushes the portrait rack.
    if (slot === 65 && (pixelY < 2 || pixelY >= canvas.height-2)) continue;
    for (let pixelX = 0; pixelX < canvas.width; pixelX++) {
      const offset = (pixelY * canvas.width + pixelX) * 4;
      const brightest = Math.max(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
      const darkest = Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
      if (!pixels[offset + 3] || brightest < 32 || (ignoreWhite && darkest > 235)) continue;
      left = Math.min(left, pixelX);
      right = Math.max(right, pixelX);
      top = Math.min(top, pixelY);
      bottom = Math.max(bottom, pixelY);
    }
  }
  const bounds = right < left ? [0, 0, canvas.width, canvas.height] : [left, top, right - left + 1, bottom - top + 1];
  // The keyed prompt derives alpha from the unmodified black-matted PNG.
  if (slot === 48) return { image, bounds };
  clarify(context, picture);
  return { image: canvas, bounds };
}

const images = new Map(await Promise.all(Array.from(imageSources, async ([slot, source]) => {
  const image = new Image();
  image.src = source;
  try {
    await image.decode();
    if (contentTargets.has(slot) || slot === 61 || slot === 73 || slot === 1002) {
      return [slot, prepareIllustration(image, slot)];
    }
    return [slot, { image, bounds: null }];
  } catch {
    return [slot, null];
  }
})));

const modeTiles = [[2001, 0, 115], [2002, 115, 113], [2003, 228, 115], [2004, 343, 117], [2005, 460, 118]];
if (modeTiles.every(([slot]) => images.get(slot))) {
  const canvas = document.createElement('canvas');
  canvas.width = 578 * 8;
  canvas.height = 112 * 8;
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  for (const [slot, left, width] of modeTiles) context.drawImage(images.get(slot).image, left * 8, 0, width * 8, canvas.height);
  clarify(context, context.getImageData(0,0,canvas.width,canvas.height));
  context.save();
  context.scale(8,8);
  drawRackIcon(context,62.2,32.7,15.85);
  drawRackIcon(context,171.5,32.6,16.05,true);
  drawRackIcon(context,290.4,32.7,15.85);
  drawRackIcon(context,408.8,32.7,15.85);
  context.restore();
  images.set(62, { image: canvas, bounds: null });
  for (const [slot] of modeTiles) images.delete(slot);
}

const clampUnit = value => Math.max(0, Math.min(1, value));
// Header positions come from the original Rules art.
function rulesLettering(canvas) {
  const context = canvas.getContext('2d');
  const metal = getMetalGrain();
  const text='RULES', boxes=[[32,6.2],[40,6.2],[48,5.4],[55,5.3],[62,6]];
  const x=29, y=3, w=42, h=13, top=5, height=9;
  {
    const plate = context.getImageData(x*8, y*8, w*8, h*8);
    const { data, width } = plate;
    // Sample the unprinted part of each row to continue its original bevel.
    for (let v = 0; v < plate.height; v++) {
      const row = v * width;
      const samples = [];
      for (let u = 0; u < width; u += 4) samples.push(data[4*(row+u)+1]);
      samples.sort((a,b) => a-b);
      const shade = samples[Math.floor(samples.length*0.85)];
      for (let u = 0; u < width; u++) {
        const p = 4*(row+u);
        const brush = metal ? metal[(v*metalSize)+(u%metalSize)] : 0;
        const l = shade + 0.8*brush;
        const mix = clampUnit(Math.min(u, width-1-u, v, plate.height-1-v) / 6);
        data[p] += (l-19-data[p])*mix;
        data[p+1] += (l-data[p+1])*mix;
        data[p+2] += (l-8-data[p+2])*mix;
      }
    }
    context.putImageData(plate, x*8, y*8);
    context.save();
    context.globalCompositeOperation = 'source-atop';
    context.font = '900 80px "Arial Black", Arial, sans-serif';
    context.fillStyle = '#070e10';
    context.scale(8,8);
    for (let i = 0; i < text.length; i++) {
      const [left, span] = boxes[i];
      fitInk(context,text[i],left,top,span,height);
    }
    context.restore();
  }
}

// Bring out the existing dark grille and switch bevels. The controls have
// two rows of reflections, kept clear of the letter faces and dark surround.
function finishControls(canvas) {
  const ctx = canvas.getContext('2d');
  const image = ctx.getImageData(0,0,canvas.width,canvas.height);
  const { data, width, height } = image;
  for (let row = 0; row < height; row++) {
    const y = (row+0.5)/8;
    const t = (y % 20) / 20;
    const reflection = 21/(1+((t-0.22)*9)**2) - 9*t;
    for (let col = 0, p = row*width*4; col < width; col++,p+=4) {
      const g = data[p+1];
      if (data[p+3] !== 255 || g < 12 || g > 156) continue;
      const shift = reflection * clampUnit((g-data[p])/14) * clampUnit((g-12)/26);
      data[p] += shift*0.8;
      data[p+1] += shift;
      data[p+2] += shift*0.95;
    }
  }
  ctx.putImageData(image,0,0);
}

// The hundreds variants share an extra, source-painted bottom row. Filter
// it with its full sampling gutter once, without resampling the entire HUD.
let contestFooter;
function contestBorder(source) {
  if (contestFooter) return contestFooter;
  const strip = document.createElement('canvas');
  strip.width = source.width;
  strip.height = 8;
  strip.getContext('2d').drawImage(source, 0, strip.height - source.height);
  contestFooter = sharpenSourceBitmap({ w: strip.width, h: strip.height }, strip);
  return contestFooter;
}

export function imagegenBitmap(member, originalCanvas) {
  const artworkSlot = member.slot >= 85 && member.slot <= 88 ? 84 : member.slot;
  const rollover = rolloverSources.get(member.slot);
  const artwork = images.get(rollover ? rollover[0] : artworkSlot);
  if (!artwork) {
    const fallback = sharpenSourceBitmap(member, originalCanvas);
    if (metalAreas.has(member.slot)) addMetalGrain(fallback, member);
    if (member.slot===55) rulesLettering(fallback);
    return fallback;
  }
  const opaque = originalCanvas.alpha?.every(a => a === 255);
  // The assembled cards are already a registered 8x surface.
  if (member.slot === 62 && !artwork.bounds && opaque) return artwork.image;
  const canvas = document.createElement('canvas');
  canvas.width = member.w * 8;
  canvas.height = member.h * 8;
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  if (rollover) {
    const target = contentTargets.get(rollover[0]);
    if (artwork.bounds) {
      context.drawImage(artwork.image, ...artwork.bounds, (target[0] - rollover[1]) * 8, (target[1] - rollover[2]) * 8, target[2] * 8, target[3] * 8);
    } else {
      context.drawImage(artwork.image, -rollover[1] * 8, -rollover[2] * 8);
    }
    const outline = modeHoverPaths.get(member.slot);
    if (outline) {
      context.save();
      context.scale(8, 8);
      context.lineJoin = 'miter';
      context.strokeStyle = '#235c56';
      context.lineWidth = 3.2;
      context.stroke(outline);
      const highlight = context.createLinearGradient(0, 0, 0, member.h);
      highlight.addColorStop(0, '#bbffea');
      highlight.addColorStop(0.5, '#51dcb7');
      highlight.addColorStop(1, '#92f6db');
      context.strokeStyle = highlight;
      context.lineWidth = 1.6;
      context.stroke(outline);
      context.strokeStyle = '#c4fff0';
      context.lineWidth = 0.35;
      context.stroke(outline);
      context.restore();
      return canvas;
    }
    const fallback = sharpenSourceBitmap(member, originalCanvas);
    const original = fallback.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const highlight = context.createImageData(canvas.width, canvas.height);
    for (let offset = 0; offset < original.length; offset += 4) {
      const opacity = original[offset + 3];
      if (!opacity) continue;
      const red = original[offset], green = original[offset + 1], blue = original[offset + 2];
      const coverage = Math.min((green - 122) / 33, (green - red - 22) / 14, (blue - red - 14) / 11);
      if (coverage <= 0) continue;
      highlight.data[offset] = red + 9;
      highlight.data[offset + 1] = green + 12;
      highlight.data[offset + 2] = blue + 10;
      highlight.data[offset + 3] = opacity * Math.min(1, coverage);
    }
    fallback.getContext('2d').putImageData(highlight, 0, 0);
    context.drawImage(fallback, 0, 0);
    return canvas;
  }
  if (member.slot === 23 || member.slot === 24) {
    const background = originalCanvas.getContext('2d').getImageData(0, 0, 1, 1).data;
    context.fillStyle = `rgba(${background[0]},${background[1]},${background[2]},${background[3] / 255})`;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(artwork.image, 0, 0, canvas.width, canvas.height);
    clarify(context, context.getImageData(0,0,canvas.width,canvas.height));
    return canvas;
  }
  const keyedPrompt = member.slot === 48 && Array.from(member.variants ?? []).some(([key, variant]) => variant === originalCanvas && key.startsWith('36:'));
  if (artwork.bounds) {
    const target = contentTargets.get(artworkSlot);
    context.drawImage(artwork.image, ...artwork.bounds, ...target.map(value => value * 8));
  } else {
    context.drawImage(artwork.image, 0, 0, canvas.width, canvas.height);
  }
  if (member.slot>=63 && member.slot<=65) {
    context.save();
    context.scale(8,8);
    if (member.slot===63) drawRackIcon(context,59,33.9,15.85);
    if (member.slot===64) drawRackIcon(context,52,33.8,16.3,true);
    if (member.slot===65) drawRackIcon(context,57.8,31.6,15.5);
    context.restore();
  }
  if (keyedPrompt) {
    const result = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let offset = 0; offset < result.data.length; offset += 4) {
      const coverage = Math.max(result.data[offset], result.data[offset + 1], result.data[offset + 2]);
      result.data[offset + 3] = coverage < 12 ? 0 : coverage;
      if (!result.data[offset + 3]) continue;
      for (let channel = 0; channel < 3; channel++) result.data[offset + channel] = result.data[offset + channel] * 255 / coverage;
      const vertical = Math.floor(offset / (4*canvas.width)) / canvas.height;
      result.data[offset+2] += 18 - 32*vertical;
    }
    context.putImageData(result, 0, 0);
    return canvas;
  }
  if (metalAreas.has(artworkSlot)) addMetalGrain(canvas,member,artworkSlot);
  if (member.slot === 80) finishControls(canvas);
  if (artworkSlot === 84) {
    // Preserve the three original lines without the old indexed text fringe.
    context.save();
    context.scale(8,8);
    context.fillStyle = '#000';
    context.fillRect(185,0,174,37);
    context.fillStyle = '#ffea00';
    context.font = '500 90px Arial, sans-serif';
    fitInk(context,'Contest goal:  Using the rules of',187.5,1.1,154,10.2);
    fitInk(context,'Straight Pool, pocket as many balls',187.5,13.3,171,10.2);
    fitInk(context,'as you can in 10 turns at the table.',187.5,25.4,168,10.2);
    context.restore();
  }
  if (member.slot >= 85 && member.slot <= 88) {
    const glyphPixels = originalCanvas.getContext('2d').getImageData(84, 19, 8, 10).data;
    let brightest = -1;
    let colorOffset = 0;
    for (let offset = 0; offset < glyphPixels.length; offset += 4) {
      const brightness = glyphPixels[offset] + glyphPixels[offset + 1] + glyphPixels[offset + 2];
      if (glyphPixels[offset + 3] && brightness > brightest) {
        brightest = brightness;
        colorOffset = offset;
      }
    }
    context.save();
    context.scale(8, 8);
    context.fillStyle = `rgb(${glyphPixels[colorOffset]},${glyphPixels[colorOffset + 1]},${glyphPixels[colorOffset + 2]})`;
    context.font = '12px Arial';
    context.textBaseline = 'alphabetic';
    context.fillText(String(member.slot - 84), 84, 28);
    context.restore();
  }
  // Only filter the original where it contributes to the final composite.
  // A fully opaque replacement needs no destination-in mask. Transparent
  // player-entry gaps still use the original edge-aware coverage.
  const target = artwork.bounds && contentTargets.get(artworkSlot);
  const padded = target && (target[0] || target[1] || target[2] !== member.w || target[3] !== member.h);
  const fallback = opaque ? null : sharpenSourceBitmap(member, originalCanvas, !padded);
  if (fallback) {
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(fallback, 0, 0);
    context.globalCompositeOperation = 'source-over';
  }
  if (member.slot === 1002 && fallback) {
    const result = context.getImageData(0, 0, canvas.width, canvas.height);
    const original = fallback.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let offset = 3; offset < original.length; offset += 4) result.data[offset] = original[offset];
    context.putImageData(result, 0, 0);
  }
  if (padded) {
    context.save();
    context.beginPath();
    context.rect(0, 0, canvas.width, canvas.height);
    context.rect(...target.map(value => value * 8));
    context.clip('evenodd');
    if (artworkSlot === 84 && member.slot !== 84 && opaque) {
      const border = contestBorder(originalCanvas);
      context.drawImage(border, 0, canvas.height - border.height);
    } else {
      context.drawImage(fallback || originalCanvas, 0, 0, canvas.width, canvas.height);
    }
    context.restore();
  }
  return canvas;
}
