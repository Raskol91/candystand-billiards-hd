import { L } from '../../js/lingo.js';

// Matched to the saturated, non-specular areas of the original sixteen
// strips. The striped balls intentionally share the seven solid pigments.
const colors = ['ffffff', 'ffe916', '3e43af', 'df0e0b', '88078a', 'fa7b0c', '087907', '740710', '090b0f']
  .map(hex => hex.match(/../g).map(s => parseInt(s, 16)));
const white = [255, 255, 252];
const ballNo = slot => Math.floor((slot - 97) / 48);
const poses = new WeakMap();
const identity = () => new Float64Array([0, 0, 0, 1]);

// Multiply on the left because the rolling axis is in table coordinates.
function rotate(out, q, dx, dy, distance, angle) {
  const k = Math.sin(angle * 0.5) / distance;
  const a = -dy * k, b = dx * k, c = Math.cos(angle * 0.5);
  const [x, y, z, w] = q;
  const i = c*x + a*w + b*z, j = c*y - a*z + b*w;
  const l = c*z + a*y - b*x, s = c*w - a*x - b*y;
  const norm = 1 / Math.hypot(i, j, l, s);
  out[0] = i*norm; out[1] = j*norm; out[2] = l*norm; out[3] = s*norm;
}

// The four original strips start with a diagonal or horizontal belt.
// Seed from the actual selected member, including the movie's reversal for
// east/south travel. This also respects the special 8- and 9-ball seeds.
const stripBearings = [-Math.PI/2, Math.PI/4, Math.PI*3/4, Math.PI];
function seedPose(d, ball, n) {
  const g=d.G;
  const channel = g.ballchan + (g.balldark[0] >= 10 ? n : (n+15)%16);
  const slot = d.sprites[channel]?.slot;
  // On the first match tick, every object channel still points at cue
  // member 97. Wait for dispball to assign the actual numbered member.
  // Otherwise a live start and a redraw of the very same rack disagree.
  ball.awaitingMember = ballNo(slot)!==n;
  if (ball.awaitingMember) return;
  const index = slot - 97 - 48*n;
  const group = Math.floor(index / 12);
  const yaw = (group===0 || group===3) ? Math.PI/4 : 0;
  const heading = stripBearings[group];
  ball.q.set([0, 0, Math.sin(yaw/2), Math.cos(yaw/2)]);
  rotate(ball.q,ball.q,Math.cos(heading),Math.sin(heading),1,(index%12)*2*Math.PI/g.seqlen);
  ball.revision++;
}

// The game moves through 12 phase units at a maximum of four per tick.
// Two units select one of twelve frames. A bounce may first remap the
// counter using nextframe. That change of basis isn't additional travel.
function paintAdvance(g, ball, phase, direction, speed) {
  const period = L.num(g.seqlen);
  let base = ball.phase;
  if (direction !== ball.direction && g.nextframe) {
    const bin = a => Math.round(((a+22)%360)/45) & 7;
    const key = (bin(ball.direction)*8 + bin(direction))*period + Math.floor(base);
    base = L.num(g.nextframe[key]);
  }
  let units = (phase-base+period)%period;
  // A multi-contact tick can change direction more than once. The final
  // speed recovers the original increment in that case. Below the cap
  // the movie subtracts half of its friction constant after animating.
  const expected = Math.min(4,speed+L.num(g.friction)*0.5);
  if (units>4+1e-8 || (direction!==ball.direction && speed>0 && Math.abs(units-expected)>1e-8)) {
    units = speed>0 ? expected : 0;
  }
  return units * (2*Math.PI / (period * L.num(g.motion)));
}

export function resetBallDisplay(d) {
  poses.delete(d);
}

// Sample only completed live ticks. A suspended AI search temporarily
// substitutes hypothetical positions. Ball IDs stay stable across scratches
// even though the sprite channels and the ball-in-hand cursor move.
export function sampleBalls(d) {
  const g = d.G;
  if (!d.inGame || d.thinking || L.truth(g.eval) || !g.ballh) return false;
  let state = poses.get(d);
  if (!state || (g.breaking && !state.wasBreaking && g.mode !== '#move')) {
    state = { balls: [] };
    poses.set(d, state);
  }
  const playing = g.mode === '#move' || g.mode === '#juststopped';
  let active = false;
  for (let i = 0; i < g.numballs; i++) {
    const x = L.num(g.ballh[i]), y = L.num(g.ballv[i]);
    const phase = L.num(g.ballanim[i]), direction = L.num(g.balldir[i]);
    const live = L.truth(g.ballenab[i]) && g.balldark[i] < 10 && x < d.canvas.width;
    let ball = state.balls[i];
    if (!ball) {
      ball = state.balls[i] = { q: identity(), prior: identity(), temp: identity(), x, y, revision: 0 };
    }
    const dx = x - ball.x, dy = y - ball.y;
    const distance = Math.hypot(dx, dy);
    ball.distance = 0;
    if (live && ball.live && !ball.awaitingMember && playing && distance > 0) {
      ball.prior.set(ball.q);
      ball.dx = dx; ball.dy = dy;
      ball.distance = distance;
      ball.angle = paintAdvance(g,ball,phase,direction,L.num(g.ballspeed[i]));
      rotate(ball.q, ball.prior, dx, dy, distance, ball.angle);
      ball.revision++;
      active = true;
    } else if (live && (!ball.live || ball.awaitingMember || (!playing && (distance>0 || phase!==ball.phase || direction!==ball.direction)))) {
      seedPose(d,ball,i);
    }
    ball.x=x; ball.y=y; ball.live=live;
    ball.direction=direction; ball.phase=phase;
    // Registration is (7,7) for a 15x15 member. Cancel both integer
    // rounding and the half-pixel bias, including on stationary rack rows.
    ball.fracX = live ? x - Math.round(x) - 0.5 : 0;
    ball.fracY = live ? y - Math.round(y) - 0.5 : 0;
  }
  state.wasBreaking = !!g.breaking;
  return active;
}

export function presentBalls(d, fraction) {
  const state = poses.get(d);
  if (!state) return;
  for (const ball of state.balls) {
    const t = ball.distance && fraction < 1 ? Math.max(0,fraction) : 1;
    if (t !== 1) rotate(ball.temp, ball.prior, ball.dx, ball.dy, ball.distance, t*ball.angle);
    ball.pose = t === 1 ? ball.q : ball.temp;
    ball.time = t;
    ball.offsetX = ball.fracX + (t === 1 ? 0 : (t-1)*ball.dx);
    ball.offsetY = ball.fracY + (t === 1 ? 0 : (t-1)*ball.dy);
  }
}

// A single, table-stationary light rig for every rolling frame. Encode the
// diffuse falloff and reflected light together in a source-over glaze. The
// underlying stripes and badges move while the overhead reflections stay put.
function resinLight(size) {
  const resin = document.createElement('canvas');
  resin.width = resin.height = size;
  const ctx = resin.getContext('2d');
  const light = ctx.createImageData(size, size);
  for (let row = 0, p = 0; row < size; row++) {
    const y = (row + 0.5) * 2 / size - 1;
    for (let col = 0; col < size; col++, p += 4) {
      const x = (col + 0.5) * 2 / size - 1;
      const z = Math.sqrt(Math.max(0, 1 - x*x - y*y));
      const diffuse = Math.min(1, 0.38 + 0.46*z + 0.26*Math.max(0, 0.84*z - 0.33*x - 0.43*y));
      const u = (x + 0.35) * 0.91 - (y + 0.46) * 0.41;
      const v = (x + 0.35) * 0.41 + (y + 0.46) * 0.91;
      const lamp = Math.exp(-((u / 0.212) ** 4 + (v / 0.079) ** 4));
      const bloom = Math.exp(-15 * (u*u + v*v));
      const fill = Math.exp(-75 * ((x - 0.48) ** 2 + (y + 0.61) ** 2));
      const rim = Math.exp(-42 * (z - 0.36) ** 2) * Math.max(0, -0.77*y - 0.48*x);
      const shine = Math.min(0.98, 0.72*lamp + 0.31*bloom + 0.32*fill + 0.23*rim);
      const bounce = 0.075 * Math.max(0, y) * Math.exp(-13 * (z - 0.43) ** 2);
      const alpha = 1 - diffuse * (1 - shine) * (1 - bounce);
      if (alpha < 1 / 510) continue;
      light.data[p] = (255*shine + 148*bounce) / alpha;
      light.data[p + 1] = (255*shine + 202*bounce) / alpha;
      light.data[p + 2] = (251*shine + 215*bounce) / alpha;
      light.data[p + 3] = 255*alpha;
    }
  }
  ctx.putImageData(light, 0, 0);
  return resin;
}

// Rasterize each numeral once at a high sampling density. The glyph lies
// in the same local coordinates as its white cap, even at the horizon.
const glyphs = new Map();
function glyph(number) {
  if (!glyphs.has(number)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.font = 'bold 196px Arial, sans-serif';
    const label = String(number);
    const m = ctx.measureText(label);
    const h=m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const w=m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const scale = Math.min(177/h, 208/w, 244/Math.hypot(w,h));
    ctx.translate(128, 128);
    ctx.scale(scale, scale);
    ctx.fillText(label, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) * 0.5,
      (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) * 0.5);
    const src = ctx.getImageData(0, 0, 256, 256).data;
    const alpha = new Uint8Array(65536);
    for (let p = 0; p < alpha.length; p++) alpha[p] = src[4*p+3];
    glyphs.set(number, alpha);
  }
  return glyphs.get(number);
}

function inkAt(alpha, x, y) {
  const u = x * 280 + 127.5, v = y * 280 + 127.5;
  if (u < 0 || u >= 255 || v < 0 || v >= 255) return 0;
  const i = (v|0)*256 + (u|0), a = u - (u|0), b = v - (v|0);
  return ((1-b)*((1-a)*alpha[i] + a*alpha[i+1])
    + b*((1-a)*alpha[i+256] + a*alpha[i+257])) / 255;
}

// One orthographic hemisphere per density. The 15-pixel collision diameter
// includes edge pixels that the old soft-focus alpha painted mostly clear.
const grids = new Map();
function hemisphere(size) {
  if (grids.has(size)) return grids.get(size);
  const radius = size / 2;
  const xyz = new Float32Array(size*size*3);
  for (let y = 0, i = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x+0.5-size/2) / radius, v = (y+0.5-size/2) / radius;
      const r2 = u*u + v*v, k = r2 > 1 ? 1 / Math.sqrt(r2) : 1;
      xyz[i++] = u*k;
      xyz[i++] = v*k;
      xyz[i++] = Math.sqrt(Math.max(0, 1-r2));
    }
  }
  // One smooth silhouette shared across every frame of every strip.
  const mask = document.createElement('canvas');
  mask.width = mask.height = size;
  const ctx = mask.getContext('2d');
  ctx.beginPath();
  ctx.arc(size/2,size/2,radius,0,Math.PI*2);
  ctx.fill();
  // All pigments share the same lighting. Cache their fully lit colours.
  // Most pixels then need just one packed copy, even on striped balls.
  const light = resinLight(size);
  const cover = ctx.getImageData(0,0,size,size).data;
  const pigments = [...colors,white,[6,8,11]].map((color,index) => {
    ctx.fillStyle = 'rgb(' + color.join(',') + ')';
    ctx.fillRect(0,0,size,size);
    // The original lamp is fixed on the table. Keep it off the dense
    // black centre of the numerals so that 6 and 9 stay distinguishable.
    ctx.globalAlpha = index===10 ? 0.17 : 1;
    ctx.drawImage(light,0,0);
    ctx.globalAlpha = 1;
    const rgba = ctx.getImageData(0,0,size,size).data;
    return { rgba, packed:new Uint32Array(rgba.buffer) };
  });
  const grid = { xyz, radius, pigments, cover };
  grids.set(size, grid);
  return grid;
}

function surface(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const pixels = ctx.createImageData(size,size);
  return { canvas, ctx, pixels, packed:new Uint32Array(pixels.data.buffer) };
}

// Two opposite number circles and an equatorial belt, measured from the
// roll strips. The visible circle has a right-handed basis on both sides.
// Transport the screen axes to the cap without twisting through a pole.
// Following the stripe with a bounded tilt keeps numerals easy to read
// through rebounds and ensures that a 6 never becomes an upside-down 9.
function badgeAxes(nx,ny,nz,sx,sy,sz) {
  const k = 1/(1+nz);
  const ax = 1-nx*nx*k, ay = -nx*ny*k, by = 1-ny*ny*k;
  const u = sx - nx*sz*k, v = sy - ny*sz*k;
  const tilt = -0.94*u*v;
  const co = Math.cos(tilt), si = Math.sin(tilt);
  return [co*ax+si*ay,co*ay+si*by,co*ay-si*ax,co*by-si*ay];
}

const clamp = x => Math.max(0,Math.min(1,x));
const smooth = t => t*t*(3-2*t);
const capCosine = 0.877;
function project(target, number, q, iconSource=null) {
  const { canvas, ctx, pixels, packed } = target;
  const size = canvas.width;
  const { xyz, radius, pigments, cover } = hemisphere(size);
  const [a,b,c,w] = q;
  // Columns of the rotation matrix in camera space.
  const sx=2*(a*b-c*w), sy=1-2*(a*a+c*c), sz=2*(b*c+a*w);
  const side = a*a+b*b > 0.5 ? -1 : 1;
  const nx=side*2*(a*c+b*w), ny=side*2*(b*c-a*w), nz=side*(1-2*(a*a+b*b));
  const [ux,uy,vx,vy] = badgeAxes(nx,ny,nz,sx,sy,sz);
  const solid = pigments[number > 8 ? number-8 : number];
  const paper = pigments[9], black = pigments[10].rgba;
  const alpha = number && glyph(number);
  const rgba = pixels.data;
  // When both labels lie edge-on the source shows plain paint. Do not
  // leave disconnected specks of a digit on the silhouette.
  const visibility = number ? smooth(clamp((nz-0.09)/0.24)) : 0;
  const inkVisibility = smooth(clamp((nz-0.20)/0.26));
  // The projected centre of the circular boundary lies at cos(radius)
  // times the cap normal. Invert the projected basis vectors so both
  // digits stay centred in that ellipse.
  const centerX=nx*capCosine, centerY=ny*capCosine;
  const det=Math.max(0.2,nz);
  const ax=vy/det, ay=-vx/det, bx=-uy/det, by=ux/det;
  const step = 0.25/radius;
  const du=ax*step,eu=ay*step,dv=bx*step,ev=by*step;
  for (let p=0,j=0;p<rgba.length;p+=4,j+=3) {
    if (!iconSource && !cover[p+3]) continue;
    const x=xyz[j], y=xyz[j+1], z=xyz[j+2];
    const normal = nx*x+ny*y+nz*z;
    let ivory=0, ink=0;
    if (number > 8) {
      const belt = Math.abs(sx*x+sy*y+sz*z)-0.622;
      if (Math.abs(belt)>0.09) ivory = belt>0 ? 1 : 0;
      else {
        const dz = sz/Math.max(0.12,z);
        const width = Math.max(0.7,Math.abs(sx-x*dz),Math.abs(sy-y*dz));
        ivory = clamp(belt*radius/width+0.5);
      }
    }
    if (visibility && normal>0.81) {
      const dz = 1 / Math.max(0.12,z);
      const width = Math.max(0.46, Math.abs(nx-nz*x*dz), Math.abs(ny-nz*y*dz));
      const cap = visibility*clamp((normal-capCosine)*radius/width+0.5);
      ivory = Math.max(ivory, cap);
      if (cap && inkVisibility) {
        const u=ax*(x-centerX)+ay*(y-centerY), v=bx*(x-centerX)+by*(y-centerY);
        ink = 0.25*cap*inkVisibility*(inkAt(alpha,u-du-eu,v-dv-ev)+inkAt(alpha,u+du-eu,v+dv-ev)
          + inkAt(alpha,u-du+eu,v-dv+ev)+inkAt(alpha,u+du+eu,v+dv+ev));
      }
    }
    if (!ink && (ivory===0 || ivory===1)) {
      packed[p>>2] = (ivory ? paper : solid).packed[p>>2];
    } else {
      const base = (1-ivory)*(1-ink), badge = ivory*(1-ink);
      for (let i=p;i<p+3;i++) rgba[i]=solid.rgba[i]*base + paper.rgba[i]*badge + black[i]*ink;
    }
    rgba[p+3] = iconSource ? 255 : cover[p+3];
  }
  ctx.putImageData(pixels, 0, 0);
  if (iconSource) {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(ballMask(iconSource,size), 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
  return canvas;
}

// Reconstruct the decoded sprite's coverage without fitting a second circle.
// A partial native pixel has a known area. Its alpha gradient gives the inward
// normal. Subdivide along that normal, conserving the exact covered area.
function applyCoverage(context, source) {
  const { width, height } = source;
  const scale = context.canvas.width / width;
  const mask = source.getContext('2d').getImageData(0, 0, width, height).data;
  const image = context.getImageData(0, 0, width * scale, height * scale);
  const coverage = (x, y) => x < 0 || x >= width || y < 0 || y >= height
    ? 0 : mask[(y * width + x) * 4 + 3];
  const weights = new Float64Array(scale * scale);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = coverage(x, y);
      if (alpha === 255) continue;
      const total = alpha * weights.length;
      if (alpha > 0) {
        let dx = 0, dy = 0;
        for (let i = -1; i <= 1; i++) {
          const w = i === 0 ? 2 : 1;
          dx += w * (coverage(x + 1, y + i) - coverage(x - 1, y + i));
          dy += w * (coverage(x + i, y + 1) - coverage(x + i, y - 1));
        }
        const norm = Math.hypot(dx, dy) || 1;
        for (let v = 0; v < scale; v++) {
          for (let u = 0; u < scale; u++) {
            weights[v * scale + u] = (dx * (u + 0.5 - scale / 2) + dy * (v + 0.5 - scale / 2)) / norm;
          }
        }
        let lo = -scale, hi = scale;
        for (let pass = 0; pass < 20; pass++) {
          const mid = (hi + lo) / 2;
          let area = 0;
          for (const t of weights) area += Math.min(1, Math.max(0, t + mid));
          if (area * 255 < total) lo = mid;
          else hi = mid;
        }
        for (let i = 0; i < weights.length; i++) weights[i] = 255 * Math.min(1, Math.max(0, weights[i] + lo));
      }
      let residual = 0;
      for (let v = 0; v < scale; v++) {
        let p = ((y * scale + v) * image.width + x * scale) * 4 + 3;
        for (let u = 0; u < scale; u++, p += 4) {
          const exact = alpha ? weights[v * scale + u] + residual : 0;
          image.data[p] = exact;
          residual = exact - image.data[p];
        }
      }
    }
  }
  context.putImageData(image, 0, 0);
}

// Several frames share exactly the same 225 decoded alpha bytes. Reuse only
// identical masks, including fractional pixels, for non-playing icons.
const masks = new Map();
function ballMask(source, size) {
  const key = source.alpha && size + ':' + String.fromCharCode(...source.alpha);
  if (key && masks.has(key)) return masks.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillRect(0, 0, size, size);
  applyCoverage(ctx, source);
  if (key) masks.set(key, canvas);
  return canvas;
}

// HUD and selection sprites are icons. They never borrow a moving ball's pose.
export function sharpenBall(member, source) {
  return project(surface(member.w * 6), ballNo(member.slot), identity(), source);
}

// The menu, player panel and side selector share the actual game pigments.
const faces = new Map();
export function ballFace(number) {
  if (!faces.has(number)) faces.set(number,project(surface(192),number,identity()));
  return faces.get(number);
}

// The reference's printed rack diagrams have fixed numbers, independent of
// the game's random deck. Every thumbnail and its rollover uses this pass.
const triangle = [[1],[10,12],[4,8,5],[11,2,15,9],[3,13,7,14,6]];
const diamond = [[1],[5,4],[3,9,8],[2,7],[6]];
export function drawRackIcon(ctx,x,y,pitch,nine=false) {
  const rows=nine?diamond:triangle;
  const rise=pitch*Math.sqrt(3)/2, bottom=y+4*rise;
  const outline=new Path2D();
  outline.moveTo(x,y);
  if(nine){
    outline.lineTo(x+pitch,y+2*rise);outline.lineTo(x,bottom);
    outline.lineTo(x-pitch,y+2*rise);
  } else {
    outline.lineTo(x+2*pitch,bottom);outline.lineTo(x-2*pitch,bottom);
  }
  outline.closePath();
  ctx.save();
  ctx.lineJoin='round';
  ctx.fillStyle='#0d0b0b';
  ctx.fill(outline);
  const trim=ctx.createLinearGradient(x-44,y,x+25,bottom+4);
  for(const [at,color] of [[0,'#663310'],[.28,'#ffdf84'],[.61,'#98501c'],[.82,'#eac27a'],[1,'#784017']])
    trim.addColorStop(at,color);
  for(const [width,color] of [[pitch+6.9,'#090907'],[pitch+6.1,trim],[pitch+4.3,'#432611'],[pitch+3.8,'#fbd996'],[pitch+3,'#0d0b0b']]){
    ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke(outline);
  }
  ctx.fill(outline);
  for (const [row,balls] of rows.entries()) {
    for (const [col,n] of balls.entries()) {
      const u=x+(col-(balls.length-1)/2)*pitch,v=y+row*rise;
      ctx.drawImage(ballFace(n),u-pitch/2,v-pitch/2,pitch,pitch);
    }
  }
  ctx.restore();
}

export function drawRollingSprite(d, ctx, sprite, member, shadowImage, rect) {
  const state = poses.get(d);
  if (!state || (!d.inGame && d.frame!==10 && d.frame!==11) || member.lib !== 1) return false;
  const shadowChannel = sprite.n >= 2 && sprite.n <= 17;
  if (!shadowChannel && (sprite.n < 20 || sprite.n > 35)) return false;
  const shadow = shadowChannel && member.slot === 16;
  const slot = shadow ? d.sprites[sprite.n + 18].slot : member.slot;
  if (slot < 97 || slot > 864) return false;
  const number = ballNo(slot), ball = state.balls[number];
  if (!ball?.pose) return false;
  const dx = ball.offsetX, dy = ball.offsetY;
  const left = rect.l + dx, top = rect.t + dy;
  const width = rect.r - rect.l, height = rect.b - rect.t;
  if (left >= 608 || top >= 344 || left+width < 0 || top+height < 0) return true;
  if (shadow) {
    ctx.drawImage(shadowImage,left,top,width,height);
    return true;
  }
  const size = member.w * ballScale(d.displayScale);
  if (ball.image?.canvas.width !== size) ball.image = surface(size);
  const img = ball.image;
  if (img.revision === undefined || (number && (img.revision !== ball.revision || img.time !== ball.time))) {
    project(img, number, ball.pose);
    img.revision = ball.revision;
    img.time = ball.time;
  }
  ctx.drawImage(img.canvas,left,top,width,height);
  return true;
}

const ballScale = density => Math.max(6, Math.ceil(density || 1));
