import { prepareArtwork } from './hd-art.js';

// The original table bitmaps extend four units beyond the Director stage.
// Keep those columns on the HD surface only. Input still uses the 608-wide stage.
export const TABLE_WIDTH = 612;

// The in-game score strip contains several large lettered bitmaps. Resolve
// it once for each score, turn, name or badge change. All fields still
// come from the live movie. The side-selection dialog uses channel 75 on
// the bed itself and must bypass the strip.
function makeScoreStrip(d) {
  let lastKey, canvas, top;
  return function drawScoreStrip(ctx) {
    const {a:sx,d:sy}=ctx.getTransform();
    let key = [d.frame,sx,sy,d.G.score1,d.G.score2].join(',');
    for (let n=70;n<=82;n++) {
      const s=d.sprites[n];
      if (!s.slot || !s.visible || s.h>2000) continue;
      const m=d.spriteMember(s);
      if (!m || d.spriteRect(s).t<345 || s.rotation) {
        d.drawChannels(ctx,70,82);
        return;
      }
      key+='|'+[n,s.slot,s.h,s.v,s.ink,s.fore,s.back,s.blend,m.text].join(',');
    }
    if(key!==lastKey) {
      const width=Math.round(d.canvas.width*sx);
      top=Math.floor(345*sy);
      const height=ctx.canvas.height-top;
      if(!canvas || canvas.width!==width || canvas.height!==height) {
        canvas=document.createElement('canvas');
        canvas.width=width;
        canvas.height=height;
      }
      const panel=canvas.getContext('2d');
      panel.resetTransform();
      panel.clearRect(0,0,width,height);
      panel.setTransform(sx,0,0,sy,0,-top);
      panel.imageSmoothingQuality='high';
      d.drawChannels(panel,70,82);
      lastKey=key;
    }
    ctx.save();
    ctx.resetTransform();
    ctx.drawImage(canvas,0,top);
    ctx.restore();
  };
}

export function attachSharpDisplay(director) {
  const logicalCanvas = director.canvas;
  const surface = document.createElement('canvas');
  surface.id = 'sharp-stage';
  surface.setAttribute('aria-hidden', 'true');
  Object.assign(surface.style, {
    position: 'fixed',
    pointerEvents: 'none',
    imageRendering: 'auto',
    zIndex: '1',
  });
  logicalCanvas.after(surface);
  const context = surface.getContext('2d');
  director.ctx = context;

  // Only the table can extend past the logical stage. Clip every other
  // channel to the original width rather than drawing the whole table
  // again under a four-column clip.
  director.stageClip = new Path2D();
  director.stageClip.rect(0,0,logicalCanvas.width,logicalCanvas.height);
  director.drawScoreStrip=makeScoreStrip(director);

  function resize() {
    const bounds = logicalCanvas.getBoundingClientRect();
    const fullWidth = bounds.width * TABLE_WIDTH / logicalCanvas.width;
    const density = Math.min(window.devicePixelRatio || 1, 8192 / Math.max(fullWidth, 1), 8192 / Math.max(bounds.height, 1));
    const stageWidth = Math.max(logicalCanvas.width, Math.round(bounds.width * density));
    const width = Math.min(8192,Math.round(stageWidth * TABLE_WIDTH / logicalCanvas.width));
    const height = Math.max(director.movie.stage.height, Math.round(bounds.height * density));
    Object.assign(surface.style, {
      left: `${bounds.left}px`,
      top: `${bounds.top}px`,
      width: `${fullWidth}px`,
      height: `${bounds.height}px`,
    });
    if (surface.width !== width || surface.height !== height) {
      surface.width = width;
      surface.height = height;
    }
    director.displayScale = stageWidth / logicalCanvas.width;
    context.setTransform(director.displayScale, 0, 0, height / director.movie.stage.height, 0, 0);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    prepareArtwork(director);
    // A layout-only redraw must not resample a live shot or advance its pose.
    director.render(director.displayFraction);
  }

  return { surface, resize };
}
