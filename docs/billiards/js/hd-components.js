import { sharpenSourceBitmap } from './hd-source-art.js';
import { imagegenBitmap } from './hd-imagegen.js';

const componentSlots = new Set([13, 14, 15, 16, 23, 24, 77, 90, 91, 92, 93, 94, 95]);

const hands = [[6.5,2.5],[9.5,3.5],[9.5,9.5],[6.5,10.5],[3.5,9.5],[3.5,3.5]];

function clockFace(slot) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=156;
  const ctx=canvas.getContext('2d');
  ctx.scale(12,12);
  ctx.lineCap=ctx.lineJoin='round';
  const dial=new Path2D('M4 0.65 H9 L12.35 4 V9 L9 12.35 H4 L0.65 9 V4 Z');
  const edge=ctx.createLinearGradient(1,0,12,13);
  edge.addColorStop(0,'#606763');edge.addColorStop(.64,'#171b18');edge.addColorStop(1,'#060b0a');
  ctx.strokeStyle=edge;
  ctx.lineWidth=1.12;
  ctx.stroke(dial);
  const enamel=ctx.createRadialGradient(4,3,1,7,7,6.2);
  enamel.addColorStop(0,'#fffde7');enamel.addColorStop(.68,'#f6f2c8');enamel.addColorStop(1,'#c7bd88');
  ctx.fillStyle=enamel;
  ctx.fill(dial);
  ctx.strokeStyle='#fcf7df';ctx.lineWidth=.21;ctx.stroke(dial);
  ctx.strokeStyle='#131b1d';
  ctx.lineWidth=0.94;
  ctx.beginPath();ctx.moveTo(9.5,6.5);ctx.lineTo(6.5,6.5);ctx.lineTo(...hands[slot-90]);ctx.stroke();
  return canvas;
}

export function hasSharpComponent(slot) {
  return componentSlots.has(slot);
}

export function sharpenComponent(member, originalCanvas) {
  if (member.slot === 14) {
    // The pointer is a four-pixel indexed cross in the atlas. Its centre
    // gives us the player's live red or yellow ink; keep the same bounds.
    const [r,g,b]=originalCanvas.getContext('2d').getImageData(2,2,1,1).data;
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=64;
    const ctx=canvas.getContext('2d');
    ctx.scale(16,16);
    const bead=ctx.createRadialGradient(1.45,1.25,0.1,2,2,1.99);
    bead.addColorStop(0,'#fffdf3');
    bead.addColorStop(.34,`rgb(${r},${g},${b})`);
    bead.addColorStop(.8,`rgb(${r},${g},${b})`);
    bead.addColorStop(1,`rgb(${r*.72},${g*.72},${b*.72})`);
    ctx.fillStyle=bead;
    ctx.beginPath();ctx.arc(2,2,1.99,0,2*Math.PI);ctx.fill();
    return canvas;
  }
  if (member.slot>=90 && member.slot<=95) return clockFace(member.slot);
  if (member.slot === 23 || member.slot === 24) {
    return imagegenBitmap(member, originalCanvas);
  }
  if (member.slot === 16) {
    const pixels = originalCanvas.getContext('2d').getImageData(0, 0, originalCanvas.width, originalCanvas.height).data;
    if (pixels[3] === 0 && pixels[(6 * originalCanvas.width + 6) * 4 + 3] === 255) {
      const canvas = document.createElement('canvas');
      canvas.width = member.w * 8;
      canvas.height = member.h * 8;
      const context = canvas.getContext('2d');
      context.scale(8, 8);
      // Registration (5,2) already offsets this shadow from the overhead lamp.
      // Feather just the penumbra and retain the game's channel opacity.
      const shadow = context.createRadialGradient(6.1, 5.8, 2.6, 6.5, 6.5, 6.5);
      shadow.addColorStop(0, '#010508');
      shadow.addColorStop(0.55, '#02060bdc');
      shadow.addColorStop(0.8, '#04080c7a');
      shadow.addColorStop(1, '#060a0c00');
      context.fillStyle = shadow;
      context.beginPath();
      context.arc(6.5, 6.5, 6.5, 0, Math.PI * 2);
      context.fill();
      return canvas;
    }
  }
  return hasSharpComponent(member.slot) ? sharpenSourceBitmap(member, originalCanvas) : originalCanvas;
}
