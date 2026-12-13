const crispDetails = new Set([13, 15]);
const detailWeights = [1, 2, 3, 4, 3, 2, 1];

export function sharpenLuminance(pixels, width, height, weights, amount, limit) {
  const luminance = new Float32Array(width * height);
  const horizontalLight = new Float32Array(luminance.length);
  const horizontalOpacity = new Float32Array(luminance.length);
  const radius = Math.floor(weights.length / 2);
  for (let pixelIndex = 0; pixelIndex < luminance.length; pixelIndex++) {
    const offset = pixelIndex * 4;
    luminance[pixelIndex] = pixels[offset] * 0.2126 + pixels[offset + 1] * 0.7152 + pixels[offset + 2] * 0.0722;
  }
  for (let pixelY = 0; pixelY < height; pixelY++) {
    for (let pixelX = 0; pixelX < width; pixelX++) {
      const pixelIndex = pixelY * width + pixelX;
      for (let tap = 0; tap < weights.length; tap++) {
        const sampleX = Math.max(0, Math.min(width - 1, pixelX + tap - radius));
        const sampleIndex = pixelY * width + sampleX;
        const weight = weights[tap] * pixels[sampleIndex * 4 + 3] / 255;
        horizontalLight[pixelIndex] += luminance[sampleIndex] * weight;
        horizontalOpacity[pixelIndex] += weight;
      }
    }
  }
  for (let pixelY = 0; pixelY < height; pixelY++) {
    for (let pixelX = 0; pixelX < width; pixelX++) {
      const pixelIndex = pixelY * width + pixelX;
      const offset = pixelIndex * 4;
      if (pixels[offset + 3] < 250) continue;
      let blurred = 0;
      let totalWeight = 0;
      for (let tap = 0; tap < weights.length; tap++) {
        const sampleY = Math.max(0, Math.min(height - 1, pixelY + tap - radius));
        const sampleIndex = sampleY * width + pixelX;
        blurred += horizontalLight[sampleIndex] * weights[tap];
        totalWeight += horizontalOpacity[sampleIndex] * weights[tap];
      }
      const difference = totalWeight ? luminance[pixelIndex] - blurred / totalWeight : 0;
      if (Math.abs(difference) < 1.5) continue;
      let minimum = luminance[pixelIndex];
      let maximum = minimum;
      for (let deltaY = -radius; deltaY <= radius; deltaY++) {
        const sampleY = Math.max(0, Math.min(height - 1, pixelY + deltaY));
        for (let deltaX = -radius; deltaX <= radius; deltaX++) {
          const sampleX = Math.max(0, Math.min(width - 1, pixelX + deltaX));
          const sampleIndex = sampleY * width + sampleX;
          if (pixels[sampleIndex * 4 + 3] < 250) continue;
          minimum = Math.min(minimum, luminance[sampleIndex]);
          maximum = Math.max(maximum, luminance[sampleIndex]);
        }
      }
      const lower = Math.max(-limit, minimum - luminance[pixelIndex], -pixels[offset], -pixels[offset + 1], -pixels[offset + 2]);
      const upper = Math.min(limit, maximum - luminance[pixelIndex], 255 - pixels[offset], 255 - pixels[offset + 1], 255 - pixels[offset + 2]);
      const correction = Math.max(lower, Math.min(upper, difference * amount));
      for (let channel = 0; channel < 3; channel++) {
        pixels[offset + channel] += correction;
      }
    }
  }
}

function sharpenPixels(pixels, width, height, sharpen) {
  const sharpened = new Uint8ClampedArray(pixels);
  if (sharpen) sharpenLuminance(sharpened, width, height, [1, 2, 1], 0.2, 3);
  const prepared = new Float32Array(pixels.length);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const opacity = sharpened[offset + 3] / 255;
    prepared[offset + 3] = opacity;
    for (let channel = 0; channel < 3; channel++) prepared[offset + channel] = sharpened[offset + channel] * opacity;
  }
  return prepared;
}

function lanczos(distance) {
  const absolute = Math.abs(distance);
  if (absolute < 0.0000001) return 1;
  if (absolute >= 3) return 0;
  const angle = Math.PI * distance;
  return 3 * Math.sin(angle) * Math.sin(angle / 3) / (angle * angle);
}

function samplingWeights(sourceSize, targetSize) {
  return Array.from({ length: targetSize }, (_, targetIndex) => {
    const center = (targetIndex + 0.5) * sourceSize / targetSize - 0.5;
    const first = Math.floor(center) - 2;
    const indices = new Int32Array(6);
    const weights = new Float32Array(6);
    let total = 0;
    for (let tap = 0; tap < 6; tap++) {
      const sourceIndex = first + tap;
      indices[tap] = Math.max(0, Math.min(sourceSize - 1, sourceIndex));
      weights[tap] = lanczos(center - sourceIndex);
      total += weights[tap];
    }
    for (let tap = 0; tap < 6; tap++) weights[tap] /= total;
    return { indices, weights };
  });
}

// Where restored RGB covers the entire sprite we only need its original
// presentation alpha. Outside the Lanczos + edge filter footprint a constant
// alpha stays constant. Mark those cells so we can skip both full filters.
function uniformAlpha(data, w, h) {
  const flat = new Int16Array(w*h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y*w+x, alpha = data[4*i+3];
      flat[i] = alpha;
      scan: for (let v = Math.max(y-5,0); v <= Math.min(y+5,h-1); v++) {
        for (let u = Math.max(x-5,0); u <= Math.min(x+5,w-1); u++) {
          if (data[(v*w+u)*4+3] !== alpha) {
            flat[i] = -1;
            break scan;
          }
        }
      }
    }
  }
  return flat;
}

function resizePixels(pixels, sourceWidth, sourceHeight, targetWidth, targetHeight, output, flat) {
  const horizontalWeights = samplingWeights(sourceWidth, targetWidth);
  const verticalWeights = samplingWeights(sourceHeight, targetHeight);
  const horizontal = new Float32Array(targetWidth * sourceHeight * 4);
  for (let pixelY = 0; pixelY < sourceHeight; pixelY++) {
    for (let pixelX = 0; pixelX < targetWidth; pixelX++) {
      const sampling = horizontalWeights[pixelX];
      const targetOffset = (pixelY * targetWidth + pixelX) * 4;
      for (let tap = 0; tap < 6; tap++) {
        const sourceOffset = (pixelY * sourceWidth + sampling.indices[tap]) * 4;
        const weight = sampling.weights[tap];
        horizontal[targetOffset] += pixels[sourceOffset] * weight;
        horizontal[targetOffset+1] += pixels[sourceOffset+1] * weight;
        horizontal[targetOffset+2] += pixels[sourceOffset+2] * weight;
        horizontal[targetOffset+3] += pixels[sourceOffset+3] * weight;
      }
    }
  }
  for (let pixelY = 0; pixelY < targetHeight; pixelY++) {
    const sampling = verticalWeights[pixelY];
    const sourceRow = (pixelY >> 3) * sourceWidth;
    for (let pixelX = 0; pixelX < targetWidth; pixelX++) {
      const targetOffset = (pixelY * targetWidth + pixelX) * 4;
      if (flat) {
        const alpha = flat[sourceRow + (pixelX >> 3)];
        if (alpha >= 0) {
          output[targetOffset+3] = alpha;
          continue;
        }
      }
      let r = 0, g = 0, b = 0, a = 0;
      for (let tap = 0; tap < 6; tap++) {
        const sourceOffset = (sampling.indices[tap] * targetWidth + pixelX) * 4;
        const weight = sampling.weights[tap];
        r += horizontal[sourceOffset] * weight;
        g += horizontal[sourceOffset+1] * weight;
        b += horizontal[sourceOffset+2] * weight;
        a += horizontal[sourceOffset+3] * weight;
      }
      const opacity = Math.max(0, Math.min(1, a));
      output[targetOffset + 3] = Math.round(opacity * 255);
      if (!output[targetOffset + 3]) continue;
      output[targetOffset] = r / opacity;
      output[targetOffset+1] = g / opacity;
      output[targetOffset+2] = b / opacity;
    }
  }
}

function focusCoverage(pixels) {
  for (let offset = 3; offset < pixels.length; offset += 4) {
    const coverage = pixels[offset] / 255;
    const weight = Math.max(0, Math.min(1, (coverage - 0.16) / 0.68));
    pixels[offset] = 255 * weight * weight * (3 - 2 * weight);
  }
}

function antialiasEdges(pixels, width, height, scale, flat) {
  const source = new Uint8ClampedArray(pixels);
  const light = new Float32Array(width * height);
  for (let pixelIndex = 0; pixelIndex < light.length; pixelIndex++) {
    const offset = pixelIndex * 4;
    light[pixelIndex] = (source[offset] * 0.2126 + source[offset + 1] * 0.7152 + source[offset + 2] * 0.0722) / 255;
  }
  const sample = (horizontal, vertical, weight, target) => {
    const sampleX = Math.max(0, Math.min(width - 1, horizontal));
    const sampleY = Math.max(0, Math.min(height - 1, vertical));
    const left = Math.floor(sampleX);
    const top = Math.floor(sampleY);
    const fractionX = sampleX - left;
    const fractionY = sampleY - top;
    for (let cornerY = 0; cornerY < 2; cornerY++) {
      const row = Math.min(height - 1, top + cornerY);
      const verticalWeight = cornerY ? fractionY : 1 - fractionY;
      for (let cornerX = 0; cornerX < 2; cornerX++) {
        const column = Math.min(width - 1, left + cornerX);
        const contribution = weight * verticalWeight * (cornerX ? fractionX : 1 - fractionX);
        const offset = (row * width + column) * 4;
        const opacity = source[offset + 3] / 255;
        target[3] += opacity * contribution;
        for (let channel = 0; channel < 3; channel++) target[channel] += source[offset + channel] * opacity * contribution;
      }
    }
  };
  const inner = new Float64Array(4);
  const outer = new Float64Array(4);
  const neighborhood = new Int32Array(5);
  const features = new Float64Array(5);
  const radius = Math.max(1, Math.round(scale / 2));
  const maximumSpan = scale * 1.5;
  for (let pixelY = 0; pixelY < height; pixelY++) {
    const top = Math.max(0, pixelY - radius);
    const bottom = Math.min(height - 1, pixelY + radius);
    for (let pixelX = 0; pixelX < width; pixelX++) {
      if (flat && flat[(pixelY >> 3) * (width >> 3) + (pixelX >> 3)] >= 0) continue;
      const left = Math.max(0, pixelX - radius);
      const right = Math.min(width - 1, pixelX + radius);
      neighborhood[0] = top * width + left;
      neighborhood[1] = top * width + right;
      neighborhood[2] = bottom * width + left;
      neighborhood[3] = bottom * width + right;
      neighborhood[4] = pixelY * width + pixelX;
      const a0 = source[4*neighborhood[0]+3], a1 = source[4*neighborhood[1]+3];
      const a2 = source[4*neighborhood[2]+3], a3 = source[4*neighborhood[3]+3];
      const a4 = source[4*neighborhood[4]+3];
      const alphaEdge = Math.max(a0,a1,a2,a3,a4) - Math.min(a0,a1,a2,a3,a4) > 20;
      let minimum = 1;
      let maximum = 0;
      for (let neighbor = 0; neighbor < neighborhood.length; neighbor++) {
        const pixelIndex = neighborhood[neighbor];
        const value = alphaEdge ? source[pixelIndex * 4 + 3] / 255 : light[pixelIndex];
        features[neighbor] = value;
        minimum = Math.min(minimum, value);
        maximum = Math.max(maximum, value);
      }
      if (maximum - minimum < Math.max(0.06, maximum * 0.125)) continue;
      let directionX = -((features[0] + features[1]) - (features[2] + features[3]));
      let directionY = (features[0] + features[2]) - (features[1] + features[3]);
      const reduce = Math.max((features[0] + features[1] + features[2] + features[3]) / 32, 1 / 128);
      const reciprocal = 1 / (Math.min(Math.abs(directionX), Math.abs(directionY)) + reduce);
      directionX = Math.max(-maximumSpan, Math.min(maximumSpan, directionX * reciprocal * scale));
      directionY = Math.max(-maximumSpan, Math.min(maximumSpan, directionY * reciprocal * scale));
      if (Math.abs(directionX) + Math.abs(directionY) < 0.25) continue;
      inner.fill(0);
      sample(pixelX - directionX / 6, pixelY - directionY / 6, 0.5, inner);
      sample(pixelX + directionX / 6, pixelY + directionY / 6, 0.5, inner);
      for (let channel = 0; channel < 4; channel++) outer[channel] = inner[channel] * 0.5;
      sample(pixelX - directionX / 2, pixelY - directionY / 2, 0.25, outer);
      sample(pixelX + directionX / 2, pixelY + directionY / 2, 0.25, outer);
      const outerFeature = alphaEdge ? outer[3]
        : outer[3] ? (outer[0] * 0.2126 + outer[1] * 0.7152 + outer[2] * 0.0722) / (outer[3] * 255) : 0;
      const filtered = outerFeature < minimum || outerFeature > maximum ? inner : outer;
      const offset = neighborhood[4] * 4;
      const sourceOpacity = source[offset + 3] / 255;
      const blend = 0.65;
      const opacity = sourceOpacity * (1 - blend) + filtered[3] * blend;
      pixels[offset + 3] = Math.round(opacity * 255);
      if (!pixels[offset + 3]) {
        for (let channel = 0; channel < 3; channel++) pixels[offset + channel] = 0;
        continue;
      }
      for (let channel = 0; channel < 3; channel++) {
        pixels[offset + channel] = (source[offset + channel] * sourceOpacity * (1 - blend) + filtered[channel] * blend) / opacity;
      }
    }
  }
}

// Keep the original ink colours and silhouettes. Add a small local edge
// correction and model the finish of the individual pieces of printed art.
function printFinish(image, slot) {
  const { data, width, height } = image;
  const radius = 3, step = 4 * radius, row = step * width;
  const pixels = new Uint8ClampedArray(data);
  const lettering = slot === 47;
  const marker = slot === 13;
  for (let y = radius; y < height - radius; y++) {
    const vertical = y / height;
    for (let x = radius, p = y*width*4 + step; x < width-radius; x++, p += 4) {
      if (!pixels[p+3]) continue;
      const r = pixels[p], g = pixels[p+1], b = pixels[p+2];
      if (marker || slot === 15) {
        const nx = (x+0.5)*2/width-1, ny = (y+0.5)*2/height-1;
        const r2 = nx*nx+ny*ny;
        const glint = Math.exp(-12*((nx+0.3)**2+(ny+0.4)**2));
        if (marker) {
          const edge = Math.max(0,r2-0.4)*0.22;
          for (let c = p; c < p+3; c++) {
            data[c] = pixels[c]*(1-edge) + (255-pixels[c])*glint*0.38;
          }
        } else if (r2 < 1) {
          // Neutralize the indexed preview's coloured dithering. Only the
          // existing visible pixels receive the ivory finish.
          const l = 235 + glint*49 - 72*r2*r2 - 18*ny;
          const blend = Math.min(0.97,(1-r2)*6);
          data[p] += (l+5-r)*blend;
          data[p+1] += (l+2-g)*blend;
          data[p+2] += (l-10-b)*blend;
        }
        continue;
      }
      if (pixels[p+3] < 220) continue;
      const contrast = g - 0.25*(pixels[p-step+1]+pixels[p+step+1]+pixels[p-row+1]+pixels[p+row+1]);
      const face = lettering && r > 156 && g > 150;
      const delta = Math.max(-19, Math.min(19, contrast*0.77)) + (face ? (0.45-vertical)*12 : 0);
      data[p] = r + delta;
      data[p+1] = g + delta;
      data[p+2] = b + delta + (face ? 16*(1-vertical) : 0);
    }
  }
}

// Place printed ink inside measured bitmap extents, without changing any
// live text, font runs or sprite rectangles.
export function fitInk(ctx, text, x, y, w, h) {
  const m = ctx.measureText(text);
  const sx = w / ((m.actualBoundingBoxLeft + m.actualBoundingBoxRight) || m.width);
  const sy = h / ((m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) || 60);
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(sx,sy);
  ctx.fillText(text,m.actualBoundingBoxLeft || 0,m.actualBoundingBoxAscent || 60);
  ctx.restore();
}

// The Rules card is mostly a blank repeated grille behind live text. Only
// the header and close mark need glyph filtering. Keep a sampling gutter
// below the header and restore the grille with a small reusable pattern.
function rulesBacking(context, source, width, height) {
  context.drawImage(source, 0, 0, width, height);
  const mesh = document.createElement('canvas');
  mesh.width = mesh.height = 24;
  const tile = mesh.getContext('2d');
  tile.fillStyle = '#0a201f4d';
  tile.fillRect(0,0,24,24);
  tile.fillStyle = '#b4ead423';
  tile.beginPath();
  tile.arc(12,13,4,0,2*Math.PI);
  tile.fill();
  tile.fillStyle = '#010d0fab';
  tile.beginPath();
  tile.arc(12,11,4,0,2*Math.PI);
  tile.fill();
  context.fillStyle = context.createPattern(mesh, 'repeat');
  context.fillRect(4*8,20*8,width-8*8,height-24*8);
  const shadow = context.createLinearGradient(0,20*8,0,36*8);
  shadow.addColorStop(0,'#02141063');
  shadow.addColorStop(1,'#02141000');
  context.fillStyle = shadow;
  context.fillRect(4*8,20*8,width-8*8,16*8);
}

export function sharpenSourceBitmap(member, originalCanvas, maskOnly = false) {
  const width = member.w ?? originalCanvas.width;
  const height = member.h ?? originalCanvas.height;
  if (!width || !height || !originalCanvas.width || !originalCanvas.height) return originalCanvas;
  const rules = member.slot === 55 && originalCanvas.alpha?.every(a => a === 255);
  const canvas = document.createElement('canvas');
  canvas.width = width * 8;
  canvas.height = height * 8;
  const context = canvas.getContext('2d', rules ? { willReadFrequently: true } : undefined);
  const source = originalCanvas.getContext('2d').getImageData(0, 0, originalCanvas.width, rules ? 28 : originalCanvas.height);
  const result = context.createImageData(canvas.width, source.height * 8);
  const sharpen = member.slot !== 16 && member.slot !== 77;
  const pixels = sharpenPixels(source.data, source.width, source.height, sharpen);
  const flat = maskOnly ? uniformAlpha(source.data, width, height) : null;
  resizePixels(pixels, source.width, source.height, result.width, result.height, result.data, flat);
  const printed = member.slot === 47 || member.slot === 55;
  if (sharpen) {
    antialiasEdges(result.data, result.width, result.height, 8, flat);
    if (!maskOnly && !printed) sharpenLuminance(result.data, result.width, result.height, [1, 2, 1], 0.25, 3);
  }
  if (crispDetails.has(member.slot)) {
    sharpenLuminance(result.data, result.width, result.height, detailWeights, 1.1, 22);
  }
  if (member.slot === 13) focusCoverage(result.data);
  if (printed || crispDetails.has(member.slot)) printFinish(result, member.slot);
  if (rules) rulesBacking(context, originalCanvas, canvas.width, canvas.height);
  context.putImageData(result, 0, 0, 0, 0, result.width, rules ? 20 * 8 : result.height);
  if (rules) {
    // Replace only the ink in the native 15 by 14 close mark.
    context.save();
    context.scale(8,8);
    context.fillStyle = '#0b2728';
    context.fillRect(8,2,15,14);
    const inset = context.createLinearGradient(0,4,0,14);
    inset.addColorStop(0,'#526960');
    inset.addColorStop(1,'#9eb7a9');
    context.fillStyle = inset;
    context.fillRect(10,4,11,10);
    context.strokeStyle = '#0b2728';
    context.lineWidth = 1.7;
    context.beginPath();
    context.moveTo(10,4);
    context.lineTo(21,14);
    context.moveTo(21,4);
    context.lineTo(10,14);
    context.stroke();
    context.restore();
  }
  return canvas;
}
