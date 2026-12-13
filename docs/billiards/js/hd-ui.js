import { imagegenBitmap } from './hd-imagegen.js';
import { fitInk } from './hd-source-art.js';
import { resultLetters } from './hd-logos.js';
import { ballFace } from './hd-balls.js';

const supportedSlots = new Set([47,48,49,50,51,52,53,54,55,56,57,58,62,63,64,65,73,78,79,80,81,83,84,85,86,87,88,997,998,999,1000,1001,1002,1003,1004,1005,1006,1009]);

export function hasSharpUi(slot) {
  return supportedSlots.has(slot);
}

function displayArt(member, paint) {
  const canvas=document.createElement('canvas');
  canvas.width=member.w*8;
  canvas.height=member.h*8;
  const c=canvas.getContext('2d');
  c.scale(8,8);
  c.imageSmoothingQuality='high';
  paint(c,member);
  return canvas;
}

function gradient(c,y,h,colors) {
  const g=c.createLinearGradient(0,y,0,y+h);
  colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));
  return g;
}

function choice(c,{slot}) {
  const stripeY=slot===53 ? 42.5 : 40.5, solidY=slot===54 ? 44 : 40;
  c.fillStyle=gradient(c,0,80,['#bc8448','#a9703f','#956131','#835029']);
  c.fillRect(0,0,171,80);
  c.fillStyle=gradient(c,0,20,['#8c2018','#710703','#610300']);
  c.fillRect(0,0,171,20);
  c.fillStyle='#43120297';c.fillRect(0,19.6,171,0.8);
  c.strokeStyle='#ffe6aa58';c.lineWidth=0.5;c.strokeRect(0.5,0.5,170,79);
  c.font='bold 80px Arial, sans-serif';
  for(const [text,x,y,width] of [['PLEASE CHOOSE YOUR SIDE',13,6,146],['STRIPES',24,59,43],['SOLIDS',104,59,38]]){
    c.fillStyle='#301908ce';fitInk(c,text,x+0.35,y+0.65,width,8);
    c.fillStyle=y===6?'#ecd470':'#fff2be';fitInk(c,text,x,y,width,8);
  }
  for(const [n,x,y] of [[14,45.5,stripeY],[6,121.5,solidY]]){
    c.save();
    c.shadowColor='#260d00b8';
    c.shadowBlur=9;c.shadowOffsetX=5;c.shadowOffsetY=y>41?4:16;
    c.drawImage(ballFace(n),x-8.45,y-8.45,16.9,16.9);
    c.restore();
  }
}

function message(c,{slot,w,h}) {
  const label=['Open','Stripes','Solids'][slot-49];
  c.font='80px Arial, sans-serif';
  c.fillStyle=gradient(c,0,h,['#ffffa4','#fff848','#f8ce24']);
  fitInk(c,label,0.35,0.3,w-0.7,h-0.6);
}

function result(c,{slot,h},source) {
  const path=resultLetters(source);
  c.lineJoin='round';
  c.strokeStyle='#363750';
  c.lineWidth=slot===56?7.4:6.2;
  c.stroke(path);
  c.strokeStyle='#16182e';c.lineWidth-=0.68;c.stroke(path);
  c.fillStyle=gradient(c,0,h,['#ffffeb','#fffdd8','#f8f5cd']);
  c.fill(path,'evenodd');
}

function header(c,text,x,y,w,h) {
  c.font='900 80px "Arial Black", Arial, sans-serif';
  c.fillStyle='#faffee66';
  fitInk(c,text,x,y+0.32,w,h);
  c.fillStyle='#080f11';
  fitInk(c,text,x,y,w,h);
}

function nextBall(c) {
  c.fillStyle='#030707';c.fillRect(0,0,51,36);
  const rim=new Path2D('M0.5 2.8 L3 0.4 H48 L50.5 2.8 V25 L44 35.6 H0.5Z');
  c.fillStyle=gradient(c,0,35,['#d2dfd4','#738781','#2a4442','#172624']);
  c.fill(rim);c.save();c.clip(rim);
  c.fillStyle=gradient(c,0,13,['#b8c6be','#a3b9ae','#526762','#384944']);
  c.fillRect(0,0,51,13.2);
  const grille=new Path2D('M2.5 13.2 H48.8 V24 L43 33.4 H2.5Z');
  c.fillStyle=gradient(c,13,21,['#041111','#1c3031','#102323']);
  c.fill(grille);
  c.save();c.clip(grille);
  for(let row=0;row<10;row++){
    for(let col=0;col<23;col++){
      c.fillStyle='#39545185';
      c.beginPath();c.arc(3.5+col*2,14.5+row*2,0.56,0,Math.PI*2);c.fill();
    }
  }
  c.restore();c.restore();
  c.strokeStyle='#75867b99';c.lineWidth=.36;c.stroke(rim);
  header(c,'NEXT BALL',4.4,3.1,42.2,7.5);
}

export function sharpenUi(member, originalCanvas) {
  const {slot}=member;
  if(slot>=49 && slot<=51) return displayArt(member,message);
  if(slot>=52 && slot<=54) return displayArt(member,choice);
  if(slot>=56 && slot<=58) return displayArt(member,(c,m)=>result(c,m,originalCanvas));
  if(slot===79) return displayArt(member,c=>{
    header(c,'SCORE',3,2,31.8,8);
    header(c,'SCORE',167,2,31.8,8);
  });
  if(slot===83) return displayArt(member,nextBall);
  return hasSharpUi(slot) ? imagegenBitmap(member,originalCanvas) : originalCanvas;
}
