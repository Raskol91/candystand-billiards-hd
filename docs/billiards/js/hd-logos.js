const logoCache = new WeakMap();
const spotCenters = [170, 439];
const logoStyles = {
  1012: {
    metric: (red) => red,
    regions: [
      { bounds: [120, 125, 495, 225], threshold: 50 },
      { bounds: [355, 115, 438, 136], threshold: 15 },
      { bounds: [448, 223, 460, 236], threshold: 11 },
    ],
  },
  1013: {
    metric: (red, green, blue) => red - blue / 3,
    embossed: true,
    regions: [
      { bounds: [130, 104, 494, 256], threshold: 3, colorThreshold: 9, repair: 'gentle-horizontal' },
    ],
  },
  1014: {
    metric: (red, green) => green - red * 0.4,
    regions: [
      { bounds: [89, 118, 522, 187], threshold: 20 },
      { bounds: [89, 187, 522, 220], threshold: 14, repair: 'horizontal' },
    ],
  },
};

function isSpot(pixelX, pixelY, radius = 4.2) {
  return spotCenters.some((centerX) => (pixelX - centerX) ** 2 + (pixelY - 171) ** 2 < radius * radius);
}

function metricAt(pixels, width, pixelX, pixelY, style) {
  const offset = (pixelY * width + pixelX) * 4;
  return style.metric(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
}

function repairField(source, width, bounds, horizontal = false, strength = 1) {
  const [left, top, right, bottom] = bounds;
  const expanded = new Float32Array(source);
  const closed = new Float32Array(source);
  for (let pixelY = top - 2; pixelY <= bottom + 2; pixelY++) {
    for (let pixelX = left - 2; pixelX <= right + 2; pixelX++) {
      const offset = pixelY * width + pixelX;
      expanded[offset] = horizontal ? Math.max(source[offset], source[offset - 1], source[offset + 1])
        : Math.max(source[offset], source[offset - 1], source[offset + 1], source[offset - width], source[offset + width]);
    }
  }
  for (let pixelY = top - 1; pixelY <= bottom + 1; pixelY++) {
    for (let pixelX = left - 1; pixelX <= right + 1; pixelX++) {
      const offset = pixelY * width + pixelX;
      const repaired = horizontal ? Math.min(expanded[offset], expanded[offset - 1], expanded[offset + 1])
        : Math.min(expanded[offset], expanded[offset - 1], expanded[offset + 1], expanded[offset - width], expanded[offset + width]);
      closed[offset] = source[offset] + (repaired - source[offset]) * strength;
    }
  }
  const smoothed = new Float32Array(closed);
  for (let pixelY = top; pixelY <= bottom; pixelY++) {
    for (let pixelX = left; pixelX <= right; pixelX++) {
      const offset = pixelY * width + pixelX;
      smoothed[offset] = horizontal ? closed[offset] * 0.84 + (closed[offset - 1] + closed[offset + 1]) * 0.08
        : closed[offset] * 0.72 + (closed[offset - 1] + closed[offset + 1] + closed[offset - width] + closed[offset + width]) * 0.07;
    }
  }
  return smoothed;
}

function smoothBlueField(source, width, bounds) {
  const [left, top, right, bottom] = bounds;
  const smoothed = new Float32Array(source);
  for (let pixelY = top; pixelY <= bottom; pixelY++) {
    for (let pixelX = left; pixelX <= right; pixelX++) {
      const offset = pixelY * width + pixelX;
      smoothed[offset] = source[offset] * 0.3844
        + (source[offset - 1] + source[offset + 1] + source[offset - width] + source[offset + width]) * 0.1178
        + (source[offset - width - 1] + source[offset - width + 1] + source[offset + width - 1] + source[offset + width + 1]) * 0.0361;
    }
  }
  return smoothed;
}

function makeFields(pixels, width, height, style, region) {
  const [left, top, right, bottom] = region.bounds;
  const signed = new Float32Array(width * height);
  for (let pixelY = top - 7; pixelY <= bottom + 7; pixelY++) {
    const histogram = new Uint16Array(193);
    const addColumn = (pixelX, increment) => {
      for (let sampleY = pixelY - 14; sampleY <= pixelY + 14; sampleY++) {
        if (isSpot(pixelX, sampleY, 5)) continue;
        const value = Math.max(0, Math.min(192, Math.round(metricAt(pixels, width, pixelX, sampleY, style)) + 64));
        histogram[value] += increment;
      }
    };
    if (style.embossed) {
      for (let sampleX = left - 21; sampleX <= left + 7; sampleX++) addColumn(sampleX, 1);
    }
    for (let pixelX = left - 7; pixelX <= right + 7; pixelX++) {
      let baseline = 0;
      if (style.embossed) {
        const population = histogram.reduce((total, count) => total + count, 0);
        let cumulative = 0;
        for (let value = 0; value < histogram.length; value++) {
          cumulative += histogram[value];
          if (cumulative >= population / 2) {
            baseline = value - 64;
            break;
          }
        }
      }
      const offset = pixelY * width + pixelX;
      const residual = metricAt(pixels, width, pixelX, pixelY, style) - baseline;
      signed[offset] = residual;
      if (style.embossed) {
        addColumn(pixelX - 14, -1);
        addColumn(pixelX + 15, 1);
      }
    }
  }
  const repaired = region.repair ? repairField(signed, width, region.bounds, String(region.repair).includes('horizontal'), region.repair === 'gentle-horizontal' ? 0.55 : 1) : signed;
  return style.embossed ? smoothBlueField(repaired, width, region.bounds) : repaired;
}

function squaredDistanceToSegment(point, start, end) {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const lengthSquared = deltaX * deltaX + deltaY * deltaY;
  const position = lengthSquared ? Math.max(0, Math.min(1, ((point.x - start.x) * deltaX + (point.y - start.y) * deltaY) / lengthSquared)) : 0;
  return (point.x - start.x - position * deltaX) ** 2 + (point.y - start.y - position * deltaY) ** 2;
}

function simplifyOpen(points, toleranceSquared) {
  if (points.length <= 2) return points;
  let furthestIndex = 0;
  let furthestDistance = toleranceSquared;
  for (let pointIndex = 1; pointIndex < points.length - 1; pointIndex++) {
    const distance = squaredDistanceToSegment(points[pointIndex], points[0], points[points.length - 1]);
    if (distance > furthestDistance) {
      furthestDistance = distance;
      furthestIndex = pointIndex;
    }
  }
  if (!furthestIndex) return [points[0], points[points.length - 1]];
  return simplifyOpen(points.slice(0, furthestIndex + 1), toleranceSquared).slice(0, -1)
    .concat(simplifyOpen(points.slice(furthestIndex), toleranceSquared));
}

function simplifyLoop(points) {
  let furthestIndex = 1;
  let furthestDistance = 0;
  for (let pointIndex = 1; pointIndex < points.length; pointIndex++) {
    const distance = (points[pointIndex].x - points[0].x) ** 2 + (points[pointIndex].y - points[0].y) ** 2;
    if (distance > furthestDistance) {
      furthestDistance = distance;
      furthestIndex = pointIndex;
    }
  }
  return simplifyOpen(points.slice(0, furthestIndex + 1), 0.085).slice(0, -1)
    .concat(simplifyOpen(points.slice(furthestIndex).concat(points[0]), 0.085).slice(0, -1));
}

function appendLoop(path, sourcePoints) {
  const points = simplifyLoop(sourcePoints);
  if (points.length < 3) return;
  const tangents = points.map((point, pointIndex) => {
    const previous = points[(pointIndex + points.length - 1) % points.length];
    const next = points[(pointIndex + 1) % points.length];
    const incomingLength = Math.hypot(point.x - previous.x, point.y - previous.y);
    const outgoingLength = Math.hypot(next.x - point.x, next.y - point.y);
    const alignment = ((point.x - previous.x) * (next.x - point.x) + (point.y - previous.y) * (next.y - point.y)) / (incomingLength * outgoingLength || 1);
    const strength = alignment < 0.3 && Math.min(incomingLength, outgoingLength) > 1.4 ? 0 : 0.12;
    const deltaX = (next.x - previous.x) * strength;
    const deltaY = (next.y - previous.y) * strength;
    const scale = Math.min(1, Math.min(incomingLength, outgoingLength) * 0.3 / (Math.hypot(deltaX, deltaY) || 1));
    return { x: deltaX * scale, y: deltaY * scale };
  });
  path.moveTo(points[0].x, points[0].y);
  for (let pointIndex = 0; pointIndex < points.length; pointIndex++) {
    const nextIndex = (pointIndex + 1) % points.length;
    const point = points[pointIndex];
    const next = points[nextIndex];
    path.bezierCurveTo(point.x + tangents[pointIndex].x, point.y + tangents[pointIndex].y,
      next.x - tangents[nextIndex].x, next.y - tangents[nextIndex].y, next.x, next.y);
  }
  path.closePath();
}

function containsPoint(points, point) {
  let inside = false;
  for (let pointIndex = 0, previousIndex = points.length - 1; pointIndex < points.length; previousIndex = pointIndex++) {
    const current = points[pointIndex];
    const previous = points[previousIndex];
    if ((current.y > point.y) !== (previous.y > point.y)
      && point.x < (previous.x - current.x) * (point.y - current.y) / (previous.y - current.y) + current.x) inside = !inside;
  }
  return inside;
}

function traceRegion(width, style, region, field) {
  const [left, top, right, bottom] = region.bounds;
  const nodes = new Map();
  const links = new Map();
  const segments = [];
  const caseEdges = [[], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 0], [1, 2]], [[0, 2]], [[3, 2]],
    [[2, 3]], [[2, 0]], [[0, 1], [2, 3]], [[1, 2]], [[1, 3]], [[0, 1]], [[3, 0]], []];
  const sample = (pixelX, pixelY) => pixelX < left || pixelX > right || pixelY < top || pixelY > bottom || isSpot(pixelX, pixelY, 3.2)
    ? 0 : field[pixelY * width + pixelX];
  for (let pixelY = top - 1; pixelY <= bottom; pixelY++) {
    for (let pixelX = left - 1; pixelX <= right; pixelX++) {
      const values = [sample(pixelX, pixelY), sample(pixelX + 1, pixelY), sample(pixelX + 1, pixelY + 1), sample(pixelX, pixelY + 1)];
      const pattern = values.reduce((bits, value, cornerIndex) => bits | (value >= region.threshold ? 1 << cornerIndex : 0), 0);
      const intersections = (edge) => {
        const horizontal = edge === 0 || edge === 2;
        const edgeX = pixelX + (edge === 1 ? 1 : 0);
        const edgeY = pixelY + (edge === 2 ? 1 : 0);
        const identifier = `${horizontal ? 'H' : 'V'}:${edgeX}:${edgeY}`;
        if (!nodes.has(identifier)) {
          const startIndex = [0, 1, 3, 0][edge];
          const endIndex = [1, 2, 2, 3][edge];
          const position = (region.threshold - values[startIndex]) / (values[endIndex] - values[startIndex]);
          nodes.set(identifier, { x: edgeX + 0.5 + (horizontal ? position : 0), y: edgeY + 0.5 + (horizontal ? 0 : position) });
        }
        return identifier;
      };
      for (const edgePair of caseEdges[pattern]) {
        const endpoints = edgePair.map(intersections);
        const segmentIndex = segments.length;
        segments.push(endpoints);
        for (const endpoint of endpoints) {
          if (!links.has(endpoint)) links.set(endpoint, []);
          links.get(endpoint).push(segmentIndex);
        }
      }
    }
  }
  const path = new Path2D();
  const contours = [];
  const visited = new Set();
  for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex++) {
    if (visited.has(segmentIndex)) continue;
    const firstNode = segments[segmentIndex][0];
    const points = [nodes.get(firstNode)];
    let currentNode = firstNode;
    let currentSegment = segmentIndex;
    while (!visited.has(currentSegment)) {
      visited.add(currentSegment);
      const endpoints = segments[currentSegment];
      currentNode = endpoints[0] === currentNode ? endpoints[1] : endpoints[0];
      if (currentNode === firstNode) break;
      points.push(nodes.get(currentNode));
      currentSegment = links.get(currentNode).find((candidate) => !visited.has(candidate));
      if (currentSegment === undefined) break;
    }
    if (currentNode !== firstNode || points.length < 3) continue;
    const twiceArea = points.reduce((total, point, pointIndex) => {
      const next = points[(pointIndex + 1) % points.length];
      return total + point.x * next.y - point.y * next.x;
    }, 0);
    if (Math.abs(twiceArea) > (style.embossed ? 0.3 : region.repair ? 2 : 0.8)) contours.push({ points, area: Math.abs(twiceArea) / 2 });
  }
  for (const contour of contours) {
    if (style.embossed && contour.area < 12) {
      const point = contour.points[0];
      const depth = contours.reduce((total, other) => total + (other.area > contour.area && containsPoint(other.points, point) ? 1 : 0), 0);
      const registered = point.x >= 479 && point.x <= 494 && point.y >= 158 && point.y <= 181;
      if (depth % 2 === 0 && !registered) continue;
    }
    appendLoop(path, contour.points);
  }
  return path;
}

// Re-use the traced face contours for the original italic result lettering.
export function resultLetters(source) {
  const {width, height}=source;
  const pixels=source.getContext('2d').getImageData(0,0,width,height).data;
  const mask=new Float32Array(width*height);
  for(let i=0;i<mask.length;i++){
    const p=4*i;
    mask[i]=Math.min(pixels[p],pixels[p+1])*pixels[p+3]/255;
  }
  return traceRegion(width,{}, {bounds:[0,0,width-1,height-1],threshold:136},mask);
}

function regionColor(pixels, width, style, region) {
  const channels = [[], [], []];
  const [left, top, right, bottom] = region.bounds;
  for (let pixelY = top; pixelY <= bottom; pixelY++) {
    for (let pixelX = left; pixelX <= right; pixelX++) {
      if (isSpot(pixelX, pixelY) || metricAt(pixels, width, pixelX, pixelY, style) < (region.colorThreshold ?? region.threshold) * 1.5) continue;
      const offset = (pixelY * width + pixelX) * 4;
      for (let channel = 0; channel < 3; channel++) channels[channel].push(pixels[offset + channel]);
    }
  }
  return channels.map((values) => {
    values.sort((first, second) => first - second);
    return values[Math.floor(values.length * 0.55)] ?? 128;
  });
}

function prepareLogo(slot, originalCanvas) {
  const style = logoStyles[slot];
  const width = originalCanvas.width;
  const height = originalCanvas.height;
  const pixels = originalCanvas.getContext('2d').getImageData(0, 0, width, height).data;
  const fields = style.regions.map((region) => makeFields(pixels, width, height, style, region));
  return {
    layers: style.regions.map((region, regionIndex) => ({
      path: traceRegion(width, style, region, fields[regionIndex]),
      embossed: style.embossed,
      color: regionColor(pixels, width, style, region),
    })),
  };
}

export function drawSharpLogo(context, slot, originalCanvas) {
  if (!logoStyles[slot]) return;
  let prepared = logoCache.get(originalCanvas);
  if (!prepared) {
    prepared = prepareLogo(slot, originalCanvas);
    logoCache.set(originalCanvas, prepared);
  }
  context.save();
  context.beginPath();
  context.moveTo(46, 39);
  context.lineTo(565, 39);
  context.lineTo(575, 48);
  context.lineTo(575, 297);
  context.lineTo(565, 307);
  context.lineTo(46, 307);
  context.lineTo(38, 299);
  context.lineTo(38, 47);
  context.closePath();
  context.clip();
  for (const layer of prepared.layers) {
    if (layer.embossed) {
      context.save();
      context.translate(0.5, 0.5);
      context.globalAlpha *= 0.5;
      context.fillStyle = `rgb(${layer.color.map((channel) => Math.round(channel * 0.6)).join(',')})`;
      context.fill(layer.path, 'evenodd');
      context.restore();
    }
    context.fillStyle = `rgb(${layer.color.join(',')})`;
    context.fill(layer.path, 'evenodd');
  }
  context.restore();
}
