// Native member space is 612 x 345, with its top row at stage y = -1.
// Profiles are traced independently along each edge of the source artwork.
// These are rendering coordinates only. The original members still own hits.
const finishes = [
  { cloth: '#006634', rubber: ['#164527','#197e40','#15813c','#45945b','#20623c'],
    plate: ['#835019','#d7ac53','#f9d177','#b8862e','#dfbc68','#81511a'],
    edge: '#ffebaa', dark: '#4d2606', inlay: '#edc477' },
  { cloth: '#336699', rubber: ['#163d50','#4888ae','#4387ad','#649bb6','#386e84'],
    plate: ['#777b7e','#c4beb7','#f7f1e4','#aba399','#e4dfd8','#88877f'],
    edge: '#ffffff', dark: '#242d35', inlay: '#a6c4d4' },
  { cloth: '#933939', rubber: ['#642327','#ae4c44','#af4d43','#b95556','#802d31'],
    plate: ['#151517','#302e2c','#44403b','#1d1b1e','#312f2e','#121113'],
    edge: '#a5907c', dark: '#0d090a', inlay: '#ad8d6a' },
];

function ramp(g, colors) {
  colors.forEach((color, i) => g.addColorStop(i / (colors.length-1), color));
  return g;
}
const gradient = (c, x, y, u, v, colors) => ramp(c.createLinearGradient(x,y,u,v), colors);
function stroke(c, path, color, width, x=0, y=0) {
  c.save();
  c.translate(x,y);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke(path);
  c.restore();
}
function fill(c, path, color) {
  c.fillStyle = color;
  c.fill(path);
}
function disc(x,y,r) {
  const path = new Path2D();
  path.arc(x,y,r,0,2*Math.PI);
  return path;
}
function raised(c, path, light, shade, dx, dy, w=0.65) {
  stroke(c,path,shade,w+0.32,dx*0.42,dy*0.42);
  stroke(c,path,light,w,-dx*0.22,-dy*0.22);
}
function lift(c, path, color, size, dx, dy, paint=color) {
  const scale = c.canvas.width / 612;
  c.save();
  c.shadowBlur = size*scale;
  c.shadowColor = color;
  c.shadowOffsetX = dx*scale;
  c.shadowOffsetY = dy*scale;
  fill(c,path,paint);
  c.restore();
}

// All grain is drawn in member units, directly into the requested HD tier.
// The long fibres, pores and milling marks follow each rail's local axes.
// Use a private deterministic generator. Never consume the game's RNG.
function finishRandom(seed) {
  return () => {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function brushed(c, x, y, width, height, seed, intensity=1) {
  const rand = finishRandom(seed);
  c.save();
  c.globalAlpha *= intensity;
  for (let n=0;n<4;n++) {
    const lines = new Path2D();
    for(let j=0;j<width*height*0.048;j++){
      const u=x+width*rand(), v=y+height*rand();
      lines.moveTo(u,v);
      lines.lineTo(Math.min(x+width,u+1+rand()*rand()*20),v);
    }
    stroke(c,lines,['#fffeec39','#080c1b18','#f3fbff28','#14171f26'][n],0.065+0.019*n);
  }
  c.restore();
}

function timber(c, edge, top, depth, length, rose) {
  const rand = finishRandom(904+edge*171+(rose?777:0));
  const phase = rand()*16, knot = length*(0.21+0.54*rand());
  const rings = rose ? 46 : 69;
  // Long rays bend together around a small patch of figure. Smoothing
  // the tangent prevents a staircase where a ray crosses a device row.
  function grainY(x,y) {
    const u=(x-knot)*0.024, d=y/depth;
    return top+y + (rose?1.12:0.75)*(
      0.72*Math.sin(x*0.033+phase+0.18*y) +
      0.24*Math.sin(x*0.113+phase+0.26*y) +
      0.12*Math.sin(x*0.183+0.12*y) +
      1.6*Math.sin(4*d+phase)/(1+u*u));
  }
  for(let n=-6;n<rings+6;n++){
    const y = (n+rand()*0.65)*depth/rings;
    const fibre = new Path2D();
    const width = 0.07 + 0.09*rand() + (n%8===0 ? 0.17 : 0);
    let u=-4,v=grainY(u,y);
    fibre.moveTo(u,v);
    for(let x=0;x<=length+8;x+=4) {
      const next=grainY(x,y)+rand()*0.08;
      fibre.quadraticCurveTo(u,v,(u+x)/2,(v+next)/2);
      u=x;v=next;
    }
    stroke(c,fibre,n%4===0?'#ffd28d3e':n%3===0?'#ffad691d':'#1d050448',width);
    if (n%8===0) stroke(c,fibre,'#370c0729',width*3.2,0,0.1);
  }
  // Tiny tapered pores and sapwood ribbons. Vary both length and width
  // independently of backing density so texture never swims on resize.
  for(let k=0;k<4;k++){
    const pores = new Path2D();
    for(let i=0;i<length*depth/39;i++){
      const x=length*rand(), y=depth*rand(), len=0.5+rand()**3*11;
      const a=grainY(x,y), b=grainY(x+len,y);
      pores.moveTo(x,a);
      pores.quadraticCurveTo(x+len*0.47,(a+b)/2-0.09,x+len,b);
    }
    stroke(c,pores,k%2?'#ffca8836':'#1704024a',0.065+0.03*k);
  }
}

// Measured cross-sections, in table units. The abrupt metal edge and the
// narrow highlight between the lip and the bed have separate stops.
const railProfiles = [
  [
    [[4,'#905b4a'],[4.55,'#ab6c51'],[5.55,'#a36138'],[7.8,'#82401c'],[10,'#813716'],[11.2,'#883a1a'],[13.5,'#70290e'],[14.3,'#491503'],[17,'#582112'],[20.6,'#301503'],[23.6,'#461b11'],[25.5,'#301700']],
    [[4,'#28120a'],[6.5,'#301208'],[8.25,'#441507'],[9.5,'#5a2413'],[12.5,'#591804'],[13.1,'#783116'],[15.5,'#944f2e'],[16.7,'#8a431f'],[19,'#994e2f'],[21.5,'#bb7a55'],[24.2,'#ab6d48'],[25.5,'#766134']],
    [[2,'#72452e'],[3.5,'#a16540'],[4.6,'#8f532b'],[5.6,'#b57648'],[6.7,'#72411b'],[9,'#5f250d'],[11.2,'#6c301a'],[14.4,'#501601'],[16,'#652916'],[19.2,'#491b08'],[22.6,'#381a08'],[24,'#3a3623']],
    [[3,'#3f1c11'],[5.3,'#481f0b'],[7.5,'#370e00'],[10,'#492012'],[13.6,'#471405'],[15.6,'#5d220a'],[16.6,'#863f24'],[18.2,'#7c3015'],[19.65,'#a45b36'],[22.6,'#a4653e'],[24.5,'#613b26']],
  ], [
    [[1,'#050505'],[1.75,'#090705'],[2.6,'#46413c'],[3.5,'#b0a9a3'],[4.4,'#ebe3dc'],[6,'#e2d5c7'],[9,'#e2d4c5'],[12,'#ded6ce'],[13.8,'#ebe9e5']],
    [[1,'#060605'],[1.75,'#030201'],[2.6,'#3c3a35'],[3.5,'#908a85'],[4.4,'#e3dad5'],[6,'#dcd0c5'],[9,'#e2d2c7'],[12,'#ddd0c9'],[13.96,'#eeeae4'],[14.62,'#312c25']],
    [[1,'#0a0a0a'],[1.5,'#252424'],[2.5,'#5d5954'],[3.5,'#a09b95'],[4.5,'#c9beb4'],[7.5,'#c4b6a8'],[12.5,'#c9c0ba'],[14.5,'#a8a6a1']],
    [[0,'#110d0b'],[.7,'#28231f'],[1.5,'#635d57'],[2.5,'#938c86'],[3.6,'#cdc7bd'],[7.5,'#c9b9ac'],[11,'#cec5bb'],[13.1,'#dfded4']],
  ], [
    [[2,'#671e0f'],[2.6,'#844238'],[4,'#853a20'],[6.5,'#762714'],[8,'#701d15'],[11,'#691e10'],[13,'#541505'],[15,'#390e04']],
    [[2,'#240901'],[4,'#461309'],[5.4,'#5c2013'],[7.5,'#702915'],[10,'#692417'],[12,'#6a241a'],[13.9,'#723221'],[15.8,'#5f2919']],
    [[0,'#481000'],[2,'#6d2011'],[4.2,'#83271b'],[7,'#6b2414'],[9.8,'#762916'],[12.4,'#8d3325'],[15.8,'#702c1b']],
    [[0,'#320501'],[1.5,'#521909'],[3.7,'#772812'],[6,'#84301c'],[9.5,'#85301c'],[12.1,'#7e2919'],[14.1,'#612215'],[16,'#451811']],
  ],
];

function railFace(c, edge, t, outer, seam, length) {
  c.save();
  c.beginPath();
  c.rect(0,outer,length,seam-outer);
  c.clip();
  const color = c.createLinearGradient(0,0,0,28);
  for(const [position,pigment] of railProfiles[t][edge]) color.addColorStop(position/28,pigment);
  c.fillStyle = color;
  c.fillRect(0,outer,length,seam-outer);
  if (t===1) brushed(c,0,outer,length,seam-outer,edge+701);
  else timber(c,edge,outer,seam-outer,length,t===2);
  const along = t===1
    ? edge<2 ? ['#29242144','#30241c13','#fff5e353','#fff5e353','#30241c13','#29242144']
             : ['#201a1930','#ffffff01','#ffffff0c','#ffffff01','#10100d2f']
    : t===2 && edge<2 ? ['#1905044b','#50140a11','#ffe69a12','#ffcf8e10','#3d090610','#18030642']
                      : ['#17040418','#32100a03','#ffce8108','#29090408','#ffcf8e05','#22050618'];
  c.fillStyle=gradient(c,0,0,length,0,along);
  const shoulder = t===1 ? outer+2.2 : outer;
  c.fillRect(0,shoulder,length,seam-shoulder);
  const gloss=c.createLinearGradient(0,outer,0,seam);
  for (const [p,tint] of [[0,'#1203002c'],[.048,'#fff1cc34'],[.16,'#ffebdd0b'],[.23,'#ffffff00'],
    [.45,'#ffd7a906'],[.52,'#1905030e'],[.92,'#ffffff00'],[.97,'#ffe1b60e'],[1,'#0b030412']]) {
    gloss.addColorStop(edge%2 ? 1-p : p,tint);
  }
  c.fillStyle=gloss;
  c.globalAlpha=t===1 ? 0.10 : 0.33;
  c.fillRect(0,outer,length,seam-outer);
  c.restore();
}

function material(c, tile, scale, opacity, x, y, w, h) {
  const pattern = c.createPattern(tile,'repeat');
  pattern.setTransform(new DOMMatrix().scale(1/scale));
  c.save();
  c.globalAlpha *= opacity;
  c.fillStyle = pattern;
  c.fillRect(x,y,w,h);
  c.restore();
}

// All rails are drawn with the outside at y=0. Separate dimensions preserve
// the offset of the sight rows and the different widths of the inner trim.
const rails = [
  { matrix: [1,0,0,1,0,0],     outside: [4,1,2], seam: [0,14,15], inner: [25.5,25.5,25.5], sight: [14.8,20,20] },
  { matrix: [1,0,0,-1,0,345],  outside: [4,1,2], seam: [0,14.78,16], inner: [25.5,26,26], sight: [16,21,21] },
  { matrix: [0,1,1,0,0,0],     outside: [2,1,0], seam: [0,14.25,16], inner: [24,27,27], sight: [15,20,20] },
  { matrix: [0,1,-1,0,612,0],  outside: [3,0,0], seam: [0,13.2,16], inner: [24.5,25,26], sight: [14,19,20] },
];
const across = [102.5,169.6,236.4,372.4,439.5,506.4], down = [103.4,170,237];
function sight(c, x, y, t, dx, dy) {
  const ring = disc(x,y,2.57);
  stroke(c,ring,'#ffffff68',0.55,dx*0.28,dy*0.34);
  fill(c,ring,'#110a06bf');
  fill(c,disc(x,y,2.25),gradient(c,x-dx,y-2*dy,x+dx,y+2*dy,
    [t===0?'#986931':'#52595c','#222324',t===0?'#efc782':'#bcc4c4']));
  fill(c,disc(x,y,1.92),gradient(c,x-dx,y-2*dy,x+dx,y+2*dy,
    ['#ffffff','#fffef9',t===1?'#d8edf5':'#eadfc8']));
  fill(c,disc(x-dx*0.69,y-dy*0.85,0.64),'#ffffff');
}

function drawRail(c, edge, t, finish) {
  const profile = rails[edge], horizontal = edge < 2;
  const length = horizontal ? 612 : 345;
  const outer = profile.outside[t], inner = profile.inner[t], seam = profile.seam[t] || inner;
  const dy = edge%2 ? -1 : 1, dx = horizontal ? 0.7 : 1;
  c.save();
  c.transform(...profile.matrix);
  const miter = new Path2D();
  miter.moveTo(0,0); miter.lineTo(length,0);
  miter.lineTo(length-inner,inner); miter.lineTo(inner,inner); miter.closePath();
  c.clip(miter);
  c.fillStyle = '#010000';
  c.fillRect(0,0,length,inner);
  railFace(c,edge,t,outer,seam,length);
  if (t) {
    const trim = t===1
      ? edge<2 ? ['#231f20','#141f25','#101e26','#151f23','#151e23']
               : edge===2 ? ['#24292e','#293335','#2e3435','#303a3d','#294351']
                          : ['#2c3235','#383e45','#414546','#3d4549','#384e53']
      : edge<2 ? ['#301d16','#37241e','#351f1b','#30261f','#34221b']
               : ['#5b4440','#5c5654','#5f605d','#706163','#7e7369'];
    c.fillStyle = gradient(c,0,seam,0,inner,trim);
    c.fillRect(0,seam,length,inner-seam);
    brushed(c,0,seam,length,inner-seam,edge+906,0.42);
    if (!horizontal) {
      c.fillStyle = gradient(c,0,0,length,0,['#15121054','#07080b12','#ffffff0a','#1014190e','#0d0d1044']);
      c.fillRect(0,seam,length,inner-seam);
    }
  }
  c.save();
  c.globalAlpha=t===1?0.17:0.44;
  for (const [at,width,color] of [[outer,0.22,'#1d0c0873'],[outer+0.48,0.23,'#fff4d75a'],
    [outer+1.38,0.21,'#15080063'],[seam-0.69,0.24,'#ffebc552'],[seam-0.25,0.34,'#0b05089e'],
    [inner-1.32,0.19,finish.edge+'58'],[inner-0.52,0.53,'#0d06098d']]) {
    c.fillStyle = color;
    c.fillRect(0,at,length,width);
  }
  c.restore();
  stroke(c,miter,'#120909a8',0.95);
  for (const x of horizontal ? across : down) sight(c,x,profile.sight[t],t,dx,dy);
  c.restore();
}

// Each row is a cushion's two back corners and the two ends of its nose.
// The side pockets and opposing corner jaws are deliberately asymmetric.
const cushions = [
  [[44.2,291.8,57.6,289.1,37.9],[319,568,322.3,554.6,37.9]],
  [[43,291.6,55.3,288.4,37.8],[318.9,567.7,321.7,554.5,37.8]],
  [[45,299.6,58,285.8,37.9]],
  [[44.8,301,57.8,288.4,36.8]],
];
function drawCushion(c,edge,t,f,cloth) {
  const profile = rails[edge], back = profile.inner[t]-0.35;
  c.save();
  c.transform(...profile.matrix);
  for (const [a,b,l,r,front] of cushions[edge]) {
    const p = new Path2D();
    p.moveTo(a,back); p.lineTo(b,back);
    p.lineTo(r+0.26,front-0.8); p.quadraticCurveTo(r,front,r-1.2,front);
    p.lineTo(l+1.2,front); p.quadraticCurveTo(l,front,l-0.23,front-0.8);
    p.closePath();
    const fall = [4.65,-0.35,3.68,-0.55][edge];
    const dx = edge<2 ? 0.5 : fall, dy = edge<2 ? fall : 0.8;
    const shadow = ['#003837','#003342','#390405'][t];
    lift(c,p,shadow+(edge%2?'80':'d4'),3.5,dx,dy,shadow);
    lift(c,p,shadow+(edge%2?'74':'a4'),1.35,dx*0.82,dy*0.82,shadow);
    c.save();
    c.clip(p);
    const [heel,base,nap,light,nose] = f.rubber;
    const bevel = c.createLinearGradient(0,back,0,front);
    const rollOff=edge===1 ? 0.911 : 0.94;
    for (const [at,color] of [[0,heel],[edge<2 ? 0.135 : 0.08,base],[0.5,nap],[edge<2 ? 0.66 : 0.585,nap],[0.864,light],[rollOff,light],[1,edge===1?shadow:nose]]) {
      bevel.addColorStop(at,color);
    }
    fill(c,p,bevel);
    // Fold the baize around the angled end faces, inside the nose line.
    for (const [x,u,sign] of [[a,l,1],[b,r,-1]]) {
      const facing = new Path2D();
      facing.moveTo(x,back); facing.lineTo(u,front);
      facing.lineTo(u+sign*1.8,front); facing.lineTo(x+sign*3.4,back); facing.closePath();
      fill(c,facing,gradient(c,0,back,0,front,[heel,base,nose]));
      const fold = new Path2D();
      fold.moveTo(x+sign*3.4,back); fold.lineTo(u+sign*1.8,front);
      stroke(c,fold,'#ffffff33',0.4);
    }
    material(c,cloth,6,0.59,a-1,back,b-a+2,front-back);
    c.fillStyle = gradient(c,l,0,r,0,['#08080818','#ffffff00','#ffffff00','#0906070d']);
    c.fillRect(a-1,back,b-a+2,front-back);
    stroke(c,p,edge===1?'#08171ac8':'#08171a27',edge===1 ? 0.78 : 0.4);
    c.restore();
  }
  c.restore();
}

// Local fitting axes point into the playing field. Reverse the lighting
// vector with the fitting, so highlights always face the room lamp.
const pockets = [
  // stage centre, inward directions, exterior collar radii
  [29,31, 1,1, 15.25,15.8], [305,24, 0,1, 13.94,15.2],
  [581,31,-1,1, 15.1,15.75], [581,312,-1,-1, 15.15,15.23],
  [305,320,0,-1, 14.03,14.4], [29,312,1,-1, 15.38,15.25],
];

function screw(c,x,y,f,dx,dy,r) {
  fill(c,disc(x,y,r+0.32),f.dark);
  fill(c,disc(x,y,r),gradient(c,x-dx*r,y-dy*r,x+dx*r,y+dy*r,
    [f.edge,f.plate[1],f.dark]));
  const slot = new Path2D();
  slot.moveTo(x-0.58*r,y+0.41*r); slot.lineTo(x+0.58*r,y-0.41*r);
  stroke(c,slot,f.edge+'a1',0.24,0.06*dx,0.18*dy);
  stroke(c,slot,f.dark,0.29);
}

function brassDetail(c, side, dx, dy) {
  const ornament = (d,thickness) => {
    const path = new Path2D(d);
    stroke(c,path,'#512500bf',thickness+0.44,dx*0.34,dy*0.42);
    stroke(c,path,'#a25d16',thickness+0.18);
    stroke(c,path,'#f5c877',thickness,-dx*0.1,-dy*0.1);
    stroke(c,path,'#fff2b0',thickness*0.47,-dx*0.25,-dy*0.31);
  };
  if (side) {
    ornament('M 13.6 5.4 C 18.8 3.1 25.7 4 25 8.7 C 24.5 12.1 19.8 11.2 20.4 8.2 C 20.7 6.5 23.6 6.9 22.6 8.7 M 22 11 C 18.4 11.7 16.5 15.6 18.9 17.5 C 21 19.1 22.4 15.7 20.4 15.5',0.85);
    ornament('M 7.8 5.4 C 14 7.4 16.7 13.4 15.4 19.2 M 15.2 10.2 Q 17.2 6.5 18.6 10.6 Q 16.5 10.2 15.2 10.2',0.56);
  } else {
    ornament('M 13 6.6 C 21 10 29 3.1 37.6 5.8 C 44 7.8 42 15 37.7 13.4 C 34.2 12 36.9 7.6 39 10.1 C 40 11.5 38.4 12.5 38 11.2 M 39.6 13.6 C 44.5 13.4 46.8 17.6 44 19.4 C 41.2 21 39 17 42.7 17',0.89);
    ornament('M 9.8 10.2 C 17.5 3 29.5 17.4 33.2 9.5 C 34.3 6.9 29.2 6.8 30.5 9.7 M 21.2 8.1 Q 24.3 4.7 27.8 6.6 Q 25 8.8 21.2 8.1 M 33.9 13.4 Q 37.4 13.6 38.7 17.5 Q 35 16.9 33.9 13.4',0.55);
  }
}

// Flush corner caps share the rail cross sections. The table outline
// already clips the outside radius, including the extra right-hand strip.
function cornerCap(c,t,sx,sy) {
  const h=rails[sy>0 ? 0 : 1], v=rails[sx>0 ? 2 : 3];
  const top=h.seam[t], left=v.seam[t];
  c.save();
  c.translate(sx>0 ? 0 : 612,sy>0 ? 0 : 345);
  c.scale(sx,sy);
  if (t===1) {
    // A short satin elbow. Its scarf joints end at the charcoal strip.
    const cap=new Path2D();
    cap.moveTo(-1,19);
    cap.lineTo(-1,-1);
    cap.lineTo(19,-1);
    cap.lineTo(24.5,top);
    // Tuck the return beneath the collar so the rail miter cannot show
    // through the narrower right and lower joints.
    cap.quadraticCurveTo(27.6,top,27.6,top+3.5);
    cap.lineTo(left+3.5,28.1);
    cap.quadraticCurveTo(left,28.1,left,25);
    cap.closePath();
    const metal=c.createRadialGradient(19,19,0,19,19,19);
    for(const [at,color] of [[0,'#817f7c'],[.12,'#a6a5a2'],[.25,'#d4d1cc'],
      [.54,'#cfcbc5'],[.73,'#d8d4ce'],[.79,'#fbfaf6'],[.85,'#dfdcd7'],
      [.92,'#625f5c'],[.976,'#22211f'],[1,'#101011']]) metal.addColorStop(at,color);
    lift(c,cap,'#12131770',0.72,0.18*sx,0.24*sy);
    fill(c,cap,metal);
    c.save();
    c.clip(cap);
    fill(c,cap,gradient(c,1,20,20,1,['#42495216','#ffffff12','#fffef839','#ffffff0a','#c5bdb524']));
    c.rotate(-Math.PI/4);
    brushed(c,-21,0,42,35,617,0.37);
    c.restore();
    for (const [x,y,u,w] of [[19,-1,24.5,top],[-1,19,left,25]]) {
      const joint=new Path2D();
      joint.moveTo(x,y); joint.lineTo(u,w);
      stroke(c,joint,'#3033397d',0.38);
      stroke(c,joint,'#fffefa9a',0.25,x<0?0:-0.34,x<0?-0.34:0);
    }
  } else {
    // The dark wrap meets the two wood faces squarely. Its rolled edge
    // follows the outside curve and dies into the wood at each end.
    const cap=new Path2D();
    cap.moveTo(-1,44); cap.lineTo(-1,-1); cap.lineTo(44,-1);
    cap.lineTo(44,top); cap.lineTo(28,top);
    cap.quadraticCurveTo(left,top,left,28);
    cap.lineTo(left,44); cap.closePath();
    lift(c,cap,'#0a07086e',0.76,0.2*sx,0.24*sy);
    fill(c,cap,gradient(c,1,0,32,34,['#323335','#232426','#292a2c','#242527','#202123']));
    c.save();
    c.clip(cap);
    fill(c,cap,gradient(c,0,35,35,0,['#0e10122c','#ffffff04','#07090a0e','#ffffff04','#1011152c']));
    const roll=new Path2D('M1.4 44 V16 A14.6 14.6 0 0 1 16 1.4 H44');
    stroke(c,roll,'#0d0e10b0',3.15);
    stroke(c,roll,'#60626665',1.6,0.55,0.55);
    stroke(c,roll,'#72757952',0.36,0.95,0.95);
    const end=new Path2D();
    end.moveTo(43.7,0);end.lineTo(43.7,top);
    end.moveTo(0,43.7);end.lineTo(left,43.7);
    stroke(c,end,'#08090b99',0.56);
    c.restore();
  }
  c.restore();
}

// Reuse the actual well perimeter for the saddle. Both finishes taper
// out inside the sight strip, leaving the cushion side of the rim alone.
function sideRim(c,t,rim,y,sy) {
  const rail=rails[sy>0 ? 0 : 1];
  const edge=sy>0 ? -y-1 : 344-y;
  const seam=edge+sy*rail.seam[t];
  if (t===1) {
    const arch=c.createLinearGradient(0,edge,0,seam+sy*4);
    arch.addColorStop(0,'#f5f5f2');
    arch.addColorStop(0.41,'#fffefb');
    arch.addColorStop(0.72,'#d7d5cf');
    arch.addColorStop(0.88,'#898886');
    arch.addColorStop(1,'#565b5e00');
    // A narrow reflection at the crown continues the satin frame.
    c.save();
    c.translate(0.44,edge);
    c.scale(1,sy);
    c.fillStyle=gradient(c,-11,0,11,0,
      ['#ffffff00','#fdfdfc54','#fffefcc8','#ffffffdb','#fffefcc8','#fffefc54','#ffffff00']);
    c.fillRect(-11,rail.outside[t]+0.7,22,rail.seam[t]-rail.outside[t]-0.7);
    c.restore();
    stroke(c,rim,arch,3.1);
    stroke(c,rim,gradient(c,0,edge,0,seam+sy*3,['#85868900','#595c6075','#191d2200']),1.43);
  } else {
    // The original wood grain runs uninterrupted up to the black lip.
    stroke(c,rim,gradient(c,0,edge,0,seam+sy*4,['#161719','#141517','#14151700']),1.74);
  }
}

function plate(c, t, f, pocket) {
  const [x,,sx,sy] = pocket;
  if (t!==0) {
    if (sx) cornerCap(c,t,sx,sy);
    return;
  }
  const side = sx===0, dx = sx || 1, dy = sy;
  c.save();
  const originX = side ? x+0.5 : sx>0 ? 0.25 : 611.9;
  const originY = sy>0 ? (side ? 0.36 : 0.15) : (side ? 344.86 : 344.32);
  c.translate(originX,originY);
  c.scale(dx,dy);
  const p = new Path2D(side ?
    'M -29 2 Q -33 2 -31.2 5.6 L -21.7 22.8 Q -20.4 25 -17.8 25 H 17.8 Q 20.4 25 21.7 22.8 L 31.2 5.6 Q 33 2 29 2 Z' :
    'M 1.1 9 Q 1.1 1.6 8.6 1.6 L 51.4 1.6 Q 56 1.6 55 6 L 51 22.1 Q 50.4 25.3 46.6 25.3 H 24.5 L 24.5 46.2 Q 24.5 50.2 21 51 L 5.2 54.4 Q 1 55.5 1 51 Z');
  lift(c,p,'#090303ad',2.1,dx*0.8,dy*1.35);
  fill(c,p,gradient(c,side?-26*dx:0,dy>0?0:37,side?22*dx:35,dy>0?29:0,f.plate));
  c.save();
  c.clip(p);
  brushed(c,-32,0,92,58,139,0.61);
  const bevel = gradient(c,0,dy>0?0:34,0,dy>0?34:0,[f.edge,f.plate[3],f.dark,f.edge,f.dark]);
  stroke(c,p,bevel,4.4);
  stroke(c,p,f.dark+'98',3.1);
  stroke(c,p,f.plate[1],2.25);
  stroke(c,p,bevel,1.56);
  stroke(c,p,f.edge+'bf',0.54,-0.38*dx,-0.42*dy);
  for (let wing=0;wing<2;wing++) {
    c.save();
    if (wing) {
      if (side) c.scale(-1,1);
      else c.transform(0,1,1,0,0,0);
    }
    const lx = !wing ? dx : side ? -dx : dy, ly = wing && !side ? dx : dy;
    brassDetail(c,side,lx,ly);
    if (side) screw(c,27,5.15,f,lx,ly,1.04);
    else screw(c,49.6,6.9,f,lx,ly,1.38);
    c.restore();
  }
  if (!side) {
    const leaf = new Path2D('M 5.2 5.2 Q 11 5 12 12 Q 5 11 5.2 5.2 Z M 6 6 L 11.7 11.7');
    raised(c,leaf,f.edge,f.dark,dx,dy,0.7);
  }
  c.restore();
  stroke(c,p,f.dark+'a6',0.4);
  c.restore();
}

function well(c, t, f, [x,y,sx,sy,rx,ry]) {
  // The black opening is centred at the original registered pocket. The
  // asymmetric padded collar extends back into the metal, away from play.
  c.save();
  c.translate(x,y+1);
  const rim = new Path2D();
  rim.ellipse(0.44-1.55*sx,-sy*(sx ? 2.38 : 2.05)-(sx!==0 ? 0.6 : 0.35),rx,ry,0,0,Math.PI*2);
  lift(c,rim,'#00000093',1,0.14,0.34);
  if (!sx && t!==0) sideRim(c,t,rim,y,sy);
  fill(c,rim,gradient(c,-10,-15,10,14,['#151112','#464345','#171518','#292829','#09090b']));
  stroke(c,rim,'#070606',0.68);
  stroke(c,rim,gradient(c,-8,-15,8,13,['#ffffff68','#ffffff0d','#100d0d66']),0.44,0.1,0.26);
  // The mouth has a narrow, asymmetric inner liner inside the fixed rim.
  c.translate(sx>0 && sy<0 ? 0.18 : 0.47, sx===0 ? -0.14 : sy>0 ? -0.74 : 0.1);
  const mouth = disc(0,0,13.25);
  fill(c,mouth,gradient(c,-5,-12,5,13,['#07080a','#101015','#050507','#383333','#141416']));
  stroke(c,mouth,'#040405',0.6);
  // Light reflected by the leather sits on the near wall. Its direction
  // and reach differ for all six pockets in the reference artwork.
  const throat=disc(0,0,12.88);
  fill(c,throat,'#010103');
  c.save();
  c.clip(throat);
  const side = sx === 0;
  const toward = sx*sy;
  // In the lower-right well the return catches the right wall first,
  // producing a narrower reflection than the opposite corner.
  const rightReturn = sx<0 && sy<0;
  const cx = side ? 0 : toward*(rightReturn ? 11.3 : 9.2);
  const cy = side ? 12.2 : rightReturn ? 8.6 : 10.2;
  c.translate(cx,cy);
  c.rotate(-toward*(rightReturn ? 0.96 : 0.62));
  c.scale(rightReturn ? 1.23 : 1.46,1);
  const depth = c.createRadialGradient(0,0,0,0,0,sy<0?24:15.8);
  depth.addColorStop(0,t===1?'#74777c':'#747071');
  depth.addColorStop(0.28,sy<0?'#57565a':'#525156');
  depth.addColorStop(0.69,sy<0?'#28272b':'#201f23');
  depth.addColorStop(1,'#010103');
  c.fillStyle=depth;
  c.fillRect(-44,-44,88,88);
  c.restore();
  const lip=c.createRadialGradient(0,0,10,0,0,13);
  lip.addColorStop(0,'#09060600');
  lip.addColorStop(0.83,'#0c080927');
  lip.addColorStop(1,'#07070ba9');
  fill(c,throat,lip);
  stroke(c,throat,gradient(c,-7,-12,5,13,['#191615','#0a0808','#96928a66']),0.42);
  const glint = new Path2D();
  glint.arc(0,0,13.19,0.26,1.9);
  stroke(c,glint,f.edge+'29',0.43);
  if (t===2 && sx) {
    const bevel = new Path2D();
    const center = Math.atan2(-sy,-sx);
    bevel.arc(0,0,13.61,center-0.69,center+0.69);
    stroke(c,bevel,gradient(c,-13*sy,13*sx,13*sy,-13*sx,['#31323500','#73757964','#35363700']),0.51);
  }
  c.restore();
}


// The original lamp makes three broad, overlapping pools. Paint the bed
// all the way under the cushion jaws to avoid a hard bitmap boundary.
export function drawBed(c,slot,cloth) {
  const t=slot-1012, f=finishes[t];
  c.fillStyle=f.cloth;
  c.fillRect(0,0,612,345);
  const tint=['#027a40','#407cb8','#b24646'][t];
  for (const x of [104,306,508]) {
    const pool=c.createRadialGradient(x,163,7,x,163,115);
    pool.addColorStop(0,tint);
    pool.addColorStop(0.42,tint+'ae');
    pool.addColorStop(1,tint+'00');
    c.fillStyle=pool;
    c.fillRect(x-116,47,232,232);
  }
  material(c,cloth,6,0.44,0,0,612,345);
}

function spot(c, x, y) {
  fill(c,disc(x,y,4),gradient(c,x,y-4,x,y+4,['#202e28aa','#293734b5','#89988e92']));
  fill(c,disc(x,y,3.32),gradient(c,x-3,y-2,x+3,y+3,['#40524a','#314039','#24362b']));
  fill(c,disc(x,y,1.94),gradient(c,x-1,y-1,x+1,y+2,['#ffffff','#f4f5f2','#c6cdc6']));
}

export function drawTableFrame(c, slot, original, cloth) {
  const t = slot - 1012, f = finishes[t];
  const { width:w, height:h } = original;
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  spot(c,170.5,171.5);
  spot(c,439.5,171.5);
  const outline = new Path2D();
  outline.roundRect(0,0,w,h,[6,19,16][t]);
  c.save();
  const outside = new Path2D(outline);
  outside.rect(0,0,w,h);
  c.fillStyle='#030303';
  c.fill(outside,'evenodd');
  c.clip(outline);
  for (let i=0;i<4;i++) {
    drawCushion(c,i,t,f,cloth);
    drawRail(c,i,t,f);
  }
  for (const pocket of pockets) {
    plate(c,t,f,pocket);
    well(c,t,f,pocket);
  }
  c.restore();
  c.restore();
}
