// Intérprete gráfico para un modelo privado. Sólo datos, sin evaluar código remoto.
// El lienzo se dibuja en coordenadas de diseño; el reloj de audio manda al saltar y pausar.
function bytes(b64) {
  const raw = atob(b64), out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out.buffer;
}
export async function preparar(model) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), pic = new Image();
  c.width = 1600; c.height = 900;
  c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none';
  const imageSource = i => {
    const uri = model.assets[i];
    if (!/^data:image\/(?:jpeg|png|webp);base64,/.test(uri)) throw new Error('Formato de imagen');
    return uri;
  };
pic.src=imageSource(0);
const paper='#fff1d7',gold='#efc480',black='#0c0a08',blue='#0348d6',white='#fffbf1';
const clamp=v=>Math.max(0,Math.min(1,v)),ease=v=>1-(1-clamp(v))**3,curve=v=>clamp(v)**2*(3-2*clamp(v));
function rect(x,y,w,h,color){g.fillStyle=color;g.fillRect(x,y,w,h)}
function txt(str,x,y,size,font='H',color=paper,align='center',track=0,max=1530){
g.save();g.font=size+'px '+font;g.fillStyle=color;g.textAlign=align;g.textBaseline='alphabetic';g.letterSpacing=track+'px';g.fillText(str,x,y,max);g.restore()}
function shot(i,z=1,px=.5,py=.5){
 const w=1254,h=623,k=h/900/z,sw=1600*k,sh=900*k;
 g.drawImage(pic,(w-sw)*px,(i?629:1)+(h-sh)*py,sw,sh,0,0,1600,900)}
function shade(left,right){let grad=g.createLinearGradient(0,0,1600,0);grad.addColorStop(0,left);grad.addColorStop(1,right);rect(0,0,1600,900,grad)}
function glints(t){g.save();g.globalCompositeOperation='lighter';for(let i=0;i<96;i++){
let x=790+((i*107.3)%468)+Math.sin(i+t*1.3)*3,y=826-(i*27+t*(9+i%11))%530;
let alpha=Math.pow(Math.max(0,Math.cos(i*8.93+t*2.1)),8)*.4;
g.fillStyle=model.s[0]+alpha+')';g.beginPath();g.arc(x,y,.75+(i%4)*.58,0,6.29);g.fill()}g.restore()}
function line(x,y,w,col){rect(x,y,w,2,col)}
const gate=new Image();gate.src=imageSource(1);
const bone='#f1efe7',lime='#d4fa52',coral='#ff6947',ink='#111111';
function receipt(t){
 const u=ease((t-5.48)/.53);
 g.save();g.translate(800,450+740*(1-u));g.rotate(.083*(1-u)-.043);
 g.shadowColor='#000b';g.shadowOffsetY=32;g.shadowBlur=48;
 g.beginPath();g.roundRect(-556,-246,1112,492,6);g.fillStyle=bone;g.fill();g.shadowColor=model.s[1];
 txt(model.s[2],-498,-153,46,'H',ink,'left',-1);txt(model.s[3],498,-156,33,'S',ink,'right',1);line(-500,-117,1000,ink);
 txt(model.s[4],-497,-53,26,'S',ink,'left',3);
 if(t>=5.795&&t<6.45){
  const f=clamp((t-5.795)/.655),x=-503+f*1006;
  g.save();g.beginPath();g.rect(-503,-1,1006,168);g.clip();
  const h=g.createLinearGradient(x-110,0,x,0);h.addColorStop(0,'#ff694700');h.addColorStop(1,'#ff694748');
  rect(x-110,-1,110,168,h);rect(x-3,-1,4,168,coral);
  for(let i=0;i<23;i++)rect(-501+i*45,150,2,i%5===0?17:9,'#19171372');g.restore()
 }
 if(t>=6.45){let p=ease((t-6.45)/.13);g.save();g.translate(0,83);g.scale(1.36-.36*p,1.36-.36*p);g.globalAlpha=.25+.75*p;
 rect(-503,-84,1006,168,coral);txt(model.s[5],0,48,115,'H',ink,'center',-3,955);g.restore()}
 g.restore()
}
function locationShot(t){
 const age=t-7.86, z=1.01+.12*age+.13*(1-ease(age/.3)), w=1700/z,h=w*9/16;
 g.drawImage(gate,(1700-w)*.588,(1062-h)*.426,w,h,0,0,1600,900);
 let grad=g.createLinearGradient(0,320,0,900);grad.addColorStop(0,'#140b0300');grad.addColorStop(1,'#0a0806de');rect(0,0,1600,900,grad);
 const u=ease((age-.61)/.4);
 g.globalAlpha=u;
 rect(79,595,59,6,lime);txt(model.s[6],160,610,32,'S',bone,'left',4);
 g.save();g.beginPath();g.rect(67,621,1050,234);g.clip();txt(model.s[7],70,813+224*(1-u),166,'H',bone,'left',-3);g.restore();g.globalAlpha=1
}
function impact(s,u,fill,color){
 rect(0,0,1600,900,fill);g.save();g.translate(800,450);let k=1+.078*(1-ease(u/.145))+.013*u;g.scale(k,k);
 txt(s,0,124,289,'H',color,'center',-5,1415);g.restore()
}
const tau=2*Math.PI,mod=(x,n)=>(x%n+n)%n;
const clock=new Intl.DateTimeFormat('es-AR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
let hora=clock.format(new Date());
function oval(x,y,w,h,color){
 g.beginPath();g.ellipse(x,y,w,h,0,0,tau);g.fillStyle=color;g.fill()
}
function glow(x,y,r,color){
 let q=g.createRadialGradient(x,y,0,x,y,r);q.addColorStop(0,color);q.addColorStop(1,'#0000');rect(x-r,y-r,r*2,r*2,q)
}
function appear(s,t,x,y,w,h,face='H',color=bone,align='center',track=-3){
 if(t<0)return;let q=ease(t/.39);g.save();g.globalAlpha*=q;txt(s,x,y+44*(1-q),h,face,color,align,track,w);g.restore()
}
function small(s,t,x,y){appear(s,t,x,y,1110,33,'S',lime,'left',3)}
function today(t){
 const p=t-2.9;
 if(p<1.94){
  appear(model.s[8],p,800,341,1340,94,'S',bone,'center',-2);
  appear(model.s[9],p-.29,800,598,1390,217,'H',lime,'center',-4)
 }else{
  appear(model.s[10],p-1.94,800,402,1380,152,'H',bone,'center',-2);
  appear(model.s[11],p-2.14,800,626,1380,205,'H',lime,'center',-3)
 }
}
function embers(t){
 let age=t-7;
 rect(0,0,1600,900,'#100b09');glow(960,1110,1050,'#c14009b3');glow(470,940,610,'#ff5c1229');
 g.save();g.globalCompositeOperation='lighter';
 for(let i=1;i<176;i++){
  const q=mod(i*.627+t*(.12+mod(i*.13,.18)),1),x=mod(i*432.345,1720)-60+Math.sin(i+t*1.5)*47*q,y=936-q*995,r=1+mod(i*5.231,2.4);
  g.globalAlpha=.9*(1-q)**1.6;g.save();g.translate(x,y);g.rotate(.23*Math.cos(i+t));oval(0,0,r,i%6?r*2:r*6,i%2?'#ff8c39':'#ff5513');g.restore()
 }
 g.restore();
 if(t<9.23){
   appear(model.s[12],age,800,392,1420,102,'S',bone,'center',-2);
   appear(model.s[13],age+.02,800,623,1470,208,'H',bone,'center',-4);
 }else{
   appear(model.s[14],t-9.23,800,376,1380,104,'S',bone,'center',-3);
   appear(model.s[15],t-9.55,800,641,1430,235,'H',coral,'center',-3)
 }
}
function morning(t){
 if(t<15){
  rect(0,0,1600,900,bone);
  let q=curve((t-12.55)/.34);
  appear(model.s[16],t-11.5,800,514-q*164,1390,156-q*26,'H',ink,'center',-3);
  if(t>=12.86){
   appear(model.s[17],t-12.86,800,532,1300,110,'S','#454540','center',-2);
   appear(model.s[18],t-13.82,800,681,1300,110,'S',ink,'center',-2)
  }
 }else if(t<16.66){
  cascade(t-13,28+45*curve((t-15)/1.6),.58);rect(0,0,1600,900,'#13080273');
  g.save();g.translate(800,450);let a=1+.07*(1-ease((t-15)/.15));g.scale(a,a);
  txt(model.s[19],0,122,278,'H',bone,'center',-5,1400);g.restore()
 }
 else{
   cascade(t-13,72,.58);rect(0,0,1600,900,'#08030199');txt(hora,800,480,297,'H',gold,'center',-6);
   appear(model.s[20],t-16.72,800,654,1400,91,'S',bone,'center',-2)
 }
}
let state=model.seed;
function rand(){state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296}
function surface(w,h){let v=document.createElement('canvas');v.width=w;v.height=h;return v}
const silk=surface(768,768),fizz=surface(800,640),mousse=surface(1600,260);
function prepare(){
 let a=silk.getContext('2d'),b=a.createImageData(768,768),grid=Float32Array.from({length:65536},()=>rand());
 function sample(x,y){
  let i=Math.floor(x),j=Math.floor(y),f=curve(x-i),k=curve(y-j);
  let v=j&255,w=(j+1)&255,l=i&255,r=(i+1)&255;
  return (1-k)*(grid[v*256+l]*(1-f)+grid[v*256+r]*f)+k*(grid[w*256+l]*(1-f)+grid[w*256+r]*f)
 }
 for(let y=0;y<768;y++)for(let x=0;x<768;x++){
  let u=x/768,v=y/768,swirl=sample(7*u,6*v),wave=sample(13*u,10*v);
  let z=v+.087*swirl+.018*wave+.005*sample(u*53,v*39);
  let q=.41*sample(6*u,z*15)+.28*sample(16*u,42*z)+.13*sample(u*31,z*99)+.1*sample(u*121,182*z)+.08*rand();
  let h=clamp((q-.174)*1.45),i=(y*768+x)*4; b.data[i]=255;b.data[i+1]=181+48*h;b.data[i+2]=95+55*h;b.data[i+3]=Math.round(207*h*h);
 }
 a.putImageData(b,0,0);
 let f=fizz.getContext('2d');
 for(let i=0;i<13200;i++){
  let x=rand()*800,y=rand()*640,r=.22+rand()**4*1.37;
  f.fillStyle=model.s[21]+(.15+.8*rand())+')';f.beginPath();f.ellipse(x,y,r,r*1.35,0,0,tau);f.fill()
 }
 let m=mousse.getContext('2d');m.drawImage(pic,676,109,401,71,0,0,1600,270);
 for(let i=0;i<46000;i++){
  let x=rand()*1600,y=rand()*260,r=.15+rand()**5*1.89;
  m.fillStyle=rand()>.45?'#fff9dd58':'#4d2a112e';m.beginPath();m.arc(x,y,r,0,tau);m.fill()
 }
}
function cascade(t,crema,lum=1){
 const front=crema+Math.sin(t*1.35)*5;
 const grad=g.createLinearGradient(0,0,0,900);grad.addColorStop(0,'#9b5829');grad.addColorStop(.42,'#411f0e');grad.addColorStop(1,'#100904');
 rect(0,0,1600,900,grad);
 g.save();g.globalCompositeOperation=model.s[22];
 for(let i=0;i<2;i++){
  let size=i?604:1020,y=mod(t*(i?132:85),size);
  g.globalAlpha=lum*(i?.51:.88);g.drawImage(silk,i?-257:0,y-size,i?2050:1600,size);g.drawImage(silk,i?-257:0,y,i?2050:1600,size);if(y+size<900)g.drawImage(silk,i?-257:0,y+size,i?2050:1600,size)
 }
 for(let i=0;i<3;i++){
  g.globalAlpha=(.66-.16*i)*lum;
  let y=mod(t*(86+i*49),640);for(let k=-1;k<=1;k++)for(let x=-1;x<2;x++)g.drawImage(fizz,x*800+79*i,y+640*k);
 }
 g.restore();
 let cover=g.createLinearGradient(0,front,0,1000);cover.addColorStop(0,'#20080005');cover.addColorStop(.83,'#080201bf');rect(0,0,1600,900,cover);
 if(front>-12){
  g.save();g.beginPath();g.moveTo(0,-14);
  for(let x=0;x<=1600;x+=4)g.lineTo(x,front+6*Math.sin(x*.006+t)+4*Math.sin(x*.011-t*.6)+1.9*Math.sin(x*.119+2*t)+4*Math.cos(x*.003+t*.7));
  g.lineTo(1600,-14);g.clip();g.drawImage(mousse,0,0,1600,front+20);
  const foam=g.createLinearGradient(0,0,0,Math.max(4,front));foam.addColorStop(0,'#fff4daad');foam.addColorStop(.8,'#fcdda22d');foam.addColorStop(1,'#6a321769');rect(0,0,1600,front+16,foam);g.restore()
 }
 let edge=g.createLinearGradient(0,0,1600,0);edge.addColorStop(0,'#12060155');edge.addColorStop(.23,'#04010025');edge.addColorStop(.87,'#190c0300');edge.addColorStop(1,'#08030060');rect(0,0,1600,900,edge)
}
function counter(t){
 const p=t-18.5;
 if(p<.99){
  cascade(t,72,.49);rect(0,0,1600,900,'#070403ac');
  let yr=model.base+Math.min(model.steps,Math.round(model.steps*ease(p/.96)));
  txt(String(yr),800,602,364,'H',bone,'center',-5);
 }else if(p<1.59){
  let u=ease((p-.99)/.25);rect(0,0,1600,900,lime);g.save();g.translate(800,450);g.scale(1.3-.3*u,1.3-.3*u);txt(model.s[23],0,328,773,'H',ink,'center',-18);g.restore();
 }else{
  let u=curve((p-1.59)/.24);rect(0,0,1600,900,ink);
  txt(model.s[23],800-407*u,778-59*u,773-162*u,'H',lime,'center',-15);
  for(const [i,k] of [model.s[24],model.s[25],model.s[26]].entries()){
    appear(k,p-1.71-i*.093,776,329+197*i,755,139,'H',bone,'left',-2)
  }
 }
}
function cascadeTitle(s){
 const d=s-25.55;
 const fill=ease(d/1.65),head=56+128*curve((d-1.04)/1.13)-40*curve((d-3.1)/2.62);
 cascade(d+6,head,.96);shade('#11080396','#09020007');
 if(d<3.14){
  appear(model.s[27],d,92,386,1200,88,'S',bone,'left',-2);
  appear(model.s[28],d+.05,82,674,1190,306,'H',bone,'left',-5);
  appear(model.s[29],d-1.12,93,797,1350,92,'S','#ffdda5','left',-2);
 }else{
  rect(0,0,1600,900,model.s[30]+.41*ease((d-3.14)/1.45)+')');
  appear(model.s[31],d-3.14,92,466,1350,105,'S',bone,'left',-2);
  appear(model.s[32],d-3.36,85,686,1430,205,'H',bone,'left',-3)
 }
}
function ritual(s){
 const p=s-31.48, u=curve((p-.84)/.95),age=Math.max(0,p-1.38),q=1-Math.pow(1-clamp(age/3.73),1.56),settle=curve((age-3.2)/2.54);
 rect(0,0,1600,900,'#0c0906');glow(1144,450,661,'#af68295e');
 g.save();let scale=1.34-.34*u;
 g.translate(800-404*u,446);g.scale(scale,scale);g.translate(-400,-450);
 let n=Math.max(0,Math.ceil(model.count*(1-curve((age-.89)/4.89))));
 g.save();g.translate(400,443);g.scale(.84+.16*ease(p/.26),.84+.16*ease(p/.26));
 txt(String(n).padStart(3,'0'),0,116,317,'H',bone,'center',-4,597);g.restore();
 g.save();
 const change=curve((p-2.04)/.44);
 g.globalAlpha=1-change;txt(model.s[33],400,238-19*change,49,'S',gold,'center',2);
 g.globalAlpha=change;txt(model.s[34],400,238+19*(1-change),49,'S',gold,'center',2);
 g.restore();txt(n===1?model.s[35]:model.s[36],400,639,57,'S',gold,'center',7);
 if(p<3.43){g.globalAlpha=1-curve((p-3.08)/.35);appear(model.s[37],p-1.04,400,764,715,73,'S',paper,'center',-2)}
 else{appear(model.s[38],p-3.43,400,756,721,65,'S',bone,'center',-1);appear(model.s[39],p-4.48,400,846,660,88,'H',gold)}
 g.restore();
 if(p<.87)return;
 const shape=new Path2D(model.s[40]);
 g.save();let entry=ease((p-.87)/.86);g.globalAlpha=entry;g.translate(1149+630*(1-entry),143+35*(1-entry));g.rotate((1-entry)*.15);g.scale(1+.033*q,1+.033*q);
 oval(0,625,223,17,'#000a');g.save();g.clip(shape);rect(-239,-14,480,647,'#f1d7ae10');
 let y=605-577*q,head=(92-settle*30)*q;
 if(q>0){
  g.save();g.beginPath();g.rect(-235,y,470,640-y);g.clip();g.translate(-235,y);g.scale(470/1600,(639-y)/900);
  cascade(age,-50,1-.75*settle);rect(0,0,1600,900,model.s[41]+(.16+.74*settle)+')');g.restore()
 }
 if(age>0&&age<3.69){g.globalAlpha=.88*(1-curve((age-3.24)/.45));let stream=g.createLinearGradient(-14,0,14,0);stream.addColorStop(0,'#7d390c');stream.addColorStop(.44,'#ffd497');stream.addColorStop(1,'#70301a');rect(-13,-12,26,y+21,stream);g.globalAlpha=1}
 if(q>0){g.drawImage(mousse,-240,y,480,head+1);oval(0,y,230,10*q,paper)}
 let glass=g.createLinearGradient(-219,0,227,0);for(let [k,col] of [[0,'#fce5b184'],[.045,'#ffd6880b'],[.089,'#fffae927'],[.14,'#fff0'],[.77,'#fff0'],[.91,'#fce8c021'],[1,'#fff2cb55']])glass.addColorStop(k,col);
 rect(-245,-12,490,634,glass);g.restore();g.strokeStyle='#ebcf9f9e';g.lineWidth=4;g.stroke(shape);g.beginPath();g.ellipse(0,8,218,14,0,0,tau);g.stroke();g.restore()
}
function stamp(t,extra=-1){
 let j=t<24.27?0:t<26.06?1:2,p=t-[22.47,24.27,26.06][j],delay=[.63,.65,1.16][j];
 let s=[model.s[42],model.s[43],model.s[44]][j],r=[model.s[45],model.s[46],model.s[47]][j];
 if(extra>=0){
  j=3+extra;p=t;delay=extra?2.16:.86;
  s=extra?model.s[48]:model.s[49];r=extra?model.s[50]:model.s[51]
 }
 rect(0,0,1600,900,bone);let u=ease(p/.23);
 g.save();g.translate(0,32*(1-u));txt(s,800,406,j===4?108:j===2?120:152,'H',ink,'center',-2,1440);g.restore();
 if(p>=delay){
 let a=ease((p-delay)/.13),w=[430,638,718,530,1014][j];g.save();g.translate(798,598);g.rotate(-.087);g.scale(1.48-.48*a,1.48-.48*a);
 g.strokeStyle='#cc381b';g.lineWidth=10;g.strokeRect(-w/2,-112,w,224);g.lineWidth=2;g.strokeRect(12-w/2,-100,w-24,200);
 txt(r,0,62,143,'H','#cc381b','center',-5,w-50);
 for(let i=0;i<480;i++){rect(mod(i*73.0127,w)-w/2,mod(Math.sin(i*.81)*812,226)-113,2+i%4,1+i%2,'#f1efe7b8')}g.restore()}
}
function paperCut(t){
 const p=t-45.04;
 if(p<1.96){
  shot(0,2.55+.05*(t-45),.71,.045);rect(0,0,1600,900,'#0a0502bf');
  appear(model.s[52],p,800,513,1390,159,'H',bone);
  return
 }
 let r=p-1.96,q=curve(r/.29);rect(0,0,1600,900,'#0b0e0c');glow(800,450,810,'#48392378');
 g.save();g.globalAlpha=.09;for(let j=0;j<=1600;j+=75)rect(j,0,1.4,900,bone);for(let j=0;j<=900;j+=75)rect(0,j,1600,1.4,bone);g.restore();
 let k=curve((r-.23)/1.03);g.save();g.translate(800,450);g.scale(1+.075*k,1+.075*k);g.translate(-800,-450);
 receipt(5.48+Math.min(1,r)*.63+Math.max(0,r-1)*.337);
 g.restore();
 let d=634-18*ease(r/.5),h=320,clr=r<2.03?coral:lime;
 g.save();g.globalAlpha=q;
 for(let i of [-1,1])for(let j of [-1,1]){
  let x=800+d*i,y=450+h*j;
  rect(x,y,-i*44,4,clr);rect(x,y,4,-j*44,clr)
 }
 if(r<2.03){
  let y=158+596*curve((r-.3)/1.73);
  let grad=g.createLinearGradient(0,y-78,0,y);grad.addColorStop(0,'#ff361000');grad.addColorStop(1,'#f7360d36');rect(174,y-78,1250,78,grad);rect(174,y,1250,3,'#ff502eef');
  g.shadowBlur=19;g.shadowColor='#ff4414';rect(174,y,1250,2,'#ff7655');
 }
 g.restore();
}
function actOne(sec){
 const t=sec+2.9-(sec>=51.14?9:0);rect(0,0,1600,900,ink);
 if(sec<0){glow(800,428,660,'#5e492942');txt(model.s[23],775,568,351,'H',bone,'center',-8);rect(963,528,40,40,lime);return}
 if(t<7)today(t);
 else if(t<11.5)embers(t);
 else if(t<18.5)morning(t);
 else if(t<22.47)counter(t);
 else if(sec<25.55)stamp(t);
 else if(sec<31.48)cascadeTitle(sec);
 else if(sec<39.18)ritual(sec);
 else if(sec<43.14){
  const p=ease((sec-39.18)/3.96);shot(0,1.47-.46*p,.54,.23);shade('#000b','#0000');glints(t+5);
  appear(model.s[53],sec-39.18,76,401,604,116,'H',bone,'left',-2);
  appear(model.s[54],sec-40.48,80,523,608,71,'S',gold,'left',-1)
 }
 else if(sec<45.14)stamp(sec-43.14,0);
 else if(sec<47.14){
  shot(0,2.32+.13*(sec-45.14),.69,.043);rect(0,0,1600,900,'#09050291');
  appear(model.s[55],sec-45.14,800,523,1350,163,'H',bone,'center',-2)
 }
 else if(sec<51.14)stamp(sec-47.14,1);
 else if(t<51.05)paperCut(t);
 else if(t<57.04)locationShot(7.86+(t-51.05)*.65);
 else if(t<57.99)rect(0,0,1600,900,'#000');
 else if(t<58.46)impact(model.s[56],t-57.99,bone,ink);
 else if(t<58.93)impact(model.s[57],t-58.46,ink,bone);
 else if(t<60.26)impact(model.s[58],t-58.93,lime,ink);
 else{
 let p=t-60.26;shot(1,1.20-.19*ease(p/5.04),.58,.45);shade('#00131cbe','#00152300');
 let q=ease(p/.19);g.save();g.translate(74,679);g.scale(1+.08*(1-q),1+.08*(1-q));
 txt(model.s[58],0,0,251,'H',bone,'left',-3,974);rect(876,-41,41,41,lime);
 appear(model.s[59],p+.15,6,-274,985,115,'H',white,'left',-2);g.restore()
 }
}
const photos={};
photos.i0=new Image;photos.i0.src=imageSource(2);
photos.i1=new Image;photos.i1.src=imageSource(3);
photos.i2=new Image;photos.i2.src=imageSource(4);
photos.i3=new Image;photos.i3.src=imageSource(5);
photos.i4=new Image;photos.i4.src=imageSource(6);
photos.i5=new Image;photos.i5.src=imageSource(7);
photos.i6=new Image;photos.i6.src=imageSource(8);
photos.i7=new Image;photos.i7.src=imageSource(9);
photos.i8=new Image;photos.i8.src=imageSource(10);
photos.i9=new Image;photos.i9.src=imageSource(11);
const actTwo=(()=>{
const land=new Path2D(model.s[60]);
const ports=model.ports;
const dist=model.dist;
const shades=['#131610','#30342a','#555941'];
function path(d,color,width,fill=false){
 let v=new Path2D(d);g.lineCap='round';g.lineJoin='round';g.lineWidth=width;
 if(fill){g.fillStyle=color;g.fill(v)}else{g.strokeStyle=color;g.stroke(v)}
}
function ring(x,y,r,col,lw){g.beginPath();g.arc(x,y,r,0,tau);g.lineWidth=lw;g.strokeStyle=col;g.stroke()}
function trail(a,b,k,color,sw,bend=0){
 let [x,y]=a,dx=b[0]-x,dy=b[1]-y;g.beginPath();g.moveTo(x,y);
 let m=x,n=y;for(let j=1;j<=48;j++){let q=k*j/48;m=x+dx*q;n=y+dy*q-4*q*(1-q)*bend;g.lineTo(m,n)}
 g.lineCap='round';g.lineWidth=sw;g.strokeStyle=color;g.stroke();return [m,n]
}
function map(n,t){
 let p=curve(t/1.28),travel=curve((t-.06)/1.15),zoom=(n==6?28:82)*(.89+.11*ease(t/2.65)),[cx,cy]=model.axes[n==6?1:0];
 let ax=1135+33*(1-p),ay=449,lat=zoom*1.65;
 let loc=ports.map(([x,y])=>[ax+(x-cx)*zoom,ay-(y-cy)*lat]);
 rect(0,0,1600,900,shades[0]);g.save();g.translate(ax,ay);g.scale(zoom,-lat);g.translate(-cx,-cy);g.fillStyle=shades[1];g.fill(land);g.strokeStyle=shades[2];g.lineWidth=1.15/zoom;g.stroke(land);g.restore();
 for(let x=ax%66;x<1600;x+=66)rect(x,0,1,900,'#e5ffc212');
 for(let y=ay%66;y<900;y+=66)rect(0,y,1600,1,'#e5ffc212');
 let [dx,dy]=loc[5],col=(n==3||n==4||n==6)?coral:lime;
 if(n!=6){
  for(let k=0;k<3;k++)ring(dx,dy,65+k*68,'#edffb019',1.4);
  g.save();g.translate(dx,dy);g.rotate(t*1.8-1.5);let r=g.createRadialGradient(0,0,1,0,0,320);r.addColorStop(0,'#d4fa5224');r.addColorStop(1,'#d4fa5200');g.fillStyle=r;g.beginPath();g.moveTo(0,0);g.arc(0,0,320,-.56,0);g.fill();rect(0,-1,278,1.6,'#d4fa5263');g.restore()
 }
 for(let j=1;j<n;j++){g.setLineDash([5,11]);trail(loc[j-1],loc[j],1,'#fffde29a',3.6,j==1?116:16);g.setLineDash([]);oval(...loc[j],6,6,bone)}
 let [px,py]=trail(loc[n-1],loc[n],travel,col,6,n==1?116:n==6?-32:16);
 if(n<5){g.setLineDash([2,11]);trail([px,py],[dx,dy],1,'#f1efe792',2.4);g.setLineDash([])}
 oval(dx,dy,11,11,lime);ring(dx,dy,21,lime,2.4);
 if(n<6){g.save();g.translate(dx-3,dy-72);path(model.s[61],bone,0,true);path(model.s[62],ink,0,true);g.restore()}
 oval(px,py,14,14,ink);oval(px,py,9,9,col);ring(px,py,22+mod(t,1)*25,col,2);
 let mask=g.createLinearGradient(0,0,895,0);mask.addColorStop(0,'#0e0f0efa');mask.addColorStop(.61,'#0e0f0eef');mask.addColorStop(1,'#0e0f0e00');rect(0,0,900,900,mask);
 let km=n==6?Math.round(100*(1-travel)):Math.round(dist[n-1]+(dist[n]-dist[n-1])*travel);
 rect(84,227,55,5,col);txt(n==6?model.s[63]:model.s[64],163,240,34,'S',bone,'left',3,574);
 txt(km.toLocaleString('es-AR')+(n==6?model.s[65]:model.s[66]),76,509,254,'H',col,'left',-5,688);
 let s=['',model.s[67],model.s[68],model.s[69],model.s[70],model.s[71],model.s[72]][n];
 appear(s,t-(n==5?.35:.59),83,642,704,73,'S',bone,'left',-1)
}
function foto(key,u,z1=1.15,z2=1,x=.5,y=.5){
 let im=photos[key],z=z1+(z2-z1)*clamp(u);
 let k=Math.min(im.width/1600,im.height/900)/z,w=k*1600,h=k*900;
 g.drawImage(im,(im.width-w)*x,(im.height-h)*y,w,h,0,0,1600,900)
}
function bottom(a=.9){
 let r=g.createLinearGradient(0,70,0,900);r.addColorStop(0,'#0000');r.addColorStop(.45,'rgba(0,0,0,'+a*.4+')');r.addColorStop(1,'rgba(0,0,0,'+a+')');rect(0,0,1600,900,r)
}
function panel(x,y,w,h,r,fill){
 g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=fill;g.fill()
}
function flap(letter,i,t){
 const seq=model.s[73];
 let lag=i*.038,num=4+(i%3),u=Math.max(0,t-lag)/.099,step=Math.min(num,Math.floor(u)),q=u-step;
 function glyph(j){return j>=num?letter:seq[(i*13+5*j+letter.charCodeAt(0))%seq.length]}
 function half(c,top,scale=1,shade=0){
  g.save();g.scale(1,scale);g.beginPath();g.rect(-68,top?-109:0,136,109);g.clip();
  let grad=g.createLinearGradient(0,-105,0,105);
  grad.addColorStop(0,'#313232');grad.addColorStop(.49,'#1c1c1d');grad.addColorStop(.5,'#131314');grad.addColorStop(1,'#1a1a19');
  panel(-67,-105,134,210,10,grad);txt(c,0,61,139,'H','#fffdf6','center',0,115);
  if(shade>0)rect(-68,-106,136,212,'rgba(0,0,0,'+shade+')');g.restore()
 }
 half(glyph(step+1),true);half(glyph(step),false);
 if(step<num){
  let a=Math.cos(q*Math.PI);if(a>.01)half(glyph(step),true,a,(1-a)*.66);
  if(a<-.01)half(glyph(step+1),false,-a,(1+a)*.66)
 }
 rect(-67,-2,134,5,'#090909');rect(-66,3,132,1,'#ffffff42');
 for(let m of [-1,1]){panel(m*62-4,-10,8,20,2,'#060607');rect(m*62-3,-5,6,8,'#575658')}
}
function caption(words,t,amount=1){
 if(t<0)return;
 g.save();g.font=model.s[74];g.letterSpacing=model.s[75];
 let w=Math.min(1434,g.measureText(words).width+106),k=ease(t/.255);
 g.translate(70,644);g.beginPath();g.rect(0,0,1440,147);g.clip();g.translate(0,-146*(1-k));
 g.beginPath();g.moveTo(0,0);g.lineTo(w,0);g.lineTo(w,101);g.lineTo(w-27,128);g.lineTo(0,128);g.closePath();g.fillStyle=lime;g.fill();
 rect(0,0,w,9,'#0005');txt(words,39,98,72,'H',ink,'left',-.5,w-80);g.restore()
}
function city(n,s,t,remark){
 g.save();let k=ease(t/.3);g.translate(80,536+52*(1-k));g.globalAlpha=k;
 g.shadowColor='#0009';g.shadowBlur=21;g.shadowOffsetY=9;
 panel(-10,-117,s.length*144+13,233,14,'#070807');g.shadowColor=model.s[1];
 for(let i=0;i<s.length;i++){g.save();g.translate(67+i*144,0);flap(s[i],i,t);g.restore()}
 rect(1,-167,52,6,lime);txt('0'+n+model.s[76],74,-151,38,'S',bone,'left',4,280);g.restore();
 if(remark)caption(remark,t-.73)
}
function carry(t){
 glow(1150,371,600,'#68412364');glimmer(t+.26);
 let u=ease(t/.55);
 g.save();g.translate(1242+500*(1-u),460-18*Math.sin(t*3));g.rotate(-.82-.07*Math.sin(t*2));
 g.lineCap='round';
 path(model.s[77],'#935d30',19);
 path(model.s[78],'#ecc07b',5);
 for(let i=0;i<80;i++){
  let f=i/79-.5,d=-363+29*Math.sin(22*i);
  path(model.s[79]+(f*18)+model.s[80]+(106*f)+model.s[81]+(f*116+13*Math.sin(i))+model.s[82]+d+' '+(f*185+22*Math.cos(i)),['#976533','#dfae5e','#734423','#c28e49'][i%4],3+i%4)
 }
 for(let i=0;i<5;i++)rect(-137+9*i,-24+i*2,7,48-4*i,i%2?ink:gold);
 g.restore();
 appear(model.s[83],t+.05,80,405,935,127,'H',bone,'left',-2);
 appear(model.s[84],t-.47,82,542,948,90,'S',lime,'left',-1)
}
function punch(s,t,x,y,w,size,col=lime,align='left'){
 if(t<0)return;g.save();g.translate(x,y);let q=1+.13*(1-ease(t/.18));g.scale(q,q);txt(s,0,0,size,'H',col,align,-2,w);g.restore()
}
function glimmer(t){
 g.save();g.globalCompositeOperation='lighter';
 for(let i=0;i<156;i++){
  const a=i/156,p=clamp(t/1.72),age=t-a*1.72;if(age<0)break;
  let x=110+1370*a+Math.sin(i*277)*age*41,y=410-280*Math.sin(a*2.7)+Math.cos(212*i)*age*49-age*21;
  g.globalAlpha=Math.exp(-age*1.68);let h=2+4*Math.abs(Math.sin(i*139));oval(x,y,h*.55,h*.55,gold);if(i%11==0){rect(x-2*h,y-1,h*4,2,white);rect(x-1,y-2*h,2,h*4,white)}
 }
 if(t<1.72)glow(110+1370*clamp(t/1.72),410-280*Math.sin(clamp(t/1.72)*2.7),105,'#ffcf78b8');g.restore()
}
function item(t,x,ang,shade,num){
 if(t<0)return;let v=ease(t/.26);g.save();g.translate(x,514+710*(1-v)-10*Math.sin(t*19)*Math.exp(-5*t));g.rotate(ang*(2-v));
 function R(x,y,w,h,r,c){g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=c;g.fill()}
 R(-60,-265,120,155,14,ink);R(-45,-241,90,147,3,bone);
 for(let i of [-1,1]){R(i*87-17,183,34,55,16,ink);oval(i*87,219,8,8,bone)}
 R(-146,-170,292,380,41,ink);R(-134,-158,268,356,31,shade);
 for(let i=-2;i<=2;i++)R(i*47-7,-130,14,298,7,'#0002');
 g.rotate(-.12);R(-110,-56,220,120,4,bone);txt(model.s[85],0,42,101,'H',ink,'center',-2);
 g.restore()
}
function stamp(t){
 if(t<0)return;g.save();g.translate(820,657);g.rotate(-.057);let z=1+.4*(1-ease(t/.12));g.scale(z,z);
 rect(-588,-77,1176,154,coral);txt(model.s[86],0,34,94,'H',ink,'center',-1,1110);g.restore()
}
function draw(t){
 g.save();rect(0,0,1600,900,ink);
 if(t<0){
  shot(1,1.05,.58,.45);rect(0,0,1600,900,'#050910ac');txt(model.s[87],800,505,187,'H',bone,'center',-2,1435);
 }else if(t<2.31){
  shot(1,1.01+.043*t,.58,.45);shade('#06100ee6','#0002');bottom(.56);
  let count=Math.round(model.dist[0]*ease(t/.8));
  txt(count.toLocaleString('es-AR')+model.s[66],70,492,255,'H',lime,'left',-4,1255);
  appear(model.s[88],t-.35,80,665,1350,136,'H',bone,'left',-2)
 }else if(t<4.26){
  appear(model.s[89],t-2.38,800,527,1410,155,'H',bone)
 }else if(t<6.5){
  rect(0,0,1600,900,bone);appear(model.s[90],t-4.22,800,395,1420,145,'H',ink);punch(model.s[91],t-4.94,800,636,1420,220,ink,'center')
 }else if(t<7)impact(model.s[92],t-6.5,lime,ink);
 else if(t<7.46)impact(model.s[93],t-7,ink,bone);
 else if(t<8)impact(model.s[94],t-7.46,lime,ink);
 else if(t<10.5)map(1,t-8);
 else if(t<13.5){
  foto(model.s[95],(t-10.5)/3,1.24,1,.94);bottom();shade('#05030654','#0000');city(1,model.s[96],t-10.5,model.s[97])
 }else if(t<15.4){
  foto(model.s[98],(t-13.5)/1.9,1,1.09,.55,0);bottom();shade('#0c0c0cb0','#0002');
  punch(model.s[99],t-13.5,77,446,1150,173,bone);punch(model.s[100],t-14.25,77,654,1150,173,lime)
 }else if(t<17){
  foto(model.s[95],(t-15.4)/1.6,2.32,2.53,.954,.17);shade('#080606ba','#0000');
  appear(model.s[101],t-15.46,73,544,817,136,'H',bone,'left',-3)
 }else if(t<20){
  foto(model.s[102],(t-17)/3,1.16,1,.39,.4);bottom(.78);shade('#1007018c','#0000');
  appear(model.s[103],t-16.99,78,531,850,98,'H',bone,'left',-1);
  punch(model.s[104],t-17.81,73,747,838,206,lime);
  if(t>17.84){let k=ease((t-17.84)/.36);g.globalAlpha=k;
   txt(model.s[105],1510,739+24*(1-k),40,'S',white,'right',3,589);
   rect(1464,663+24*(1-k),46,6,lime)
  }
 }else if(t<22.5)map(2,t-20);
 else if(t<25){
  foto(model.s[106],(t-22.5)/2.5,1,1.15,.52,0);bottom();shade('#0503067a','#0000');
  appear(model.s[107],t-22.49,75,529,1250,143,'H',bone,'left',-1);
  appear(model.s[108],t-22.9,75,697,1440,143,'H',bone,'left',-1)
 }else if(t<27.5){
  rect(0,0,1600,900,bone);appear(model.s[109],t-24.99,800,373,1380,138,'H',ink);
  if(t>=25.93){
   let k=ease((t-25.93)/.28);rect(800-536*k,447,1072*k,211,lime);
   punch(model.s[110],t-25.99,800,625,991,181,ink,'center')
  }
 }else if(t<32){
  foto(model.s[111],(t-27.5)/4.5,1.055,1,.5,0);bottom(.97);
  city(2,model.s[112],t-27.5,'');
  if(t<29.87)caption(model.s[113],t-28.51);
  else caption(model.s[114],t-29.87)
}else if(t<35.2)map(3,t-32);
 else if(t<40){
  const walk=(t-35.2)/4.8, night=curve((t-37.71)/.46);
  if(night<1)foto(model.s[115],walk,1,1.115,.45,.615);
  if(night>0){g.save();g.globalAlpha=night;foto(model.s[116],walk,1,1.115,.32,.632);g.restore()}
  shade('#0c08042e','#0000');bottom(.54-.28*night);
  city(3,model.s[117],t-35.2,'');
  if(t<37.86)caption(model.s[118],t-35.87);
  else caption(model.s[119],t-37.86)
}else if(t<42.8)map(4,t-40);
 else if(t<46.95){
  foto(model.s[120],(t-42.8)/4.15,1.32,1,.56,.15);rect(0,0,1600,900,'#110f3338');bottom();glimmer(t-43.21);city(4,model.s[121],t-42.8,'');
  if(t<44.78)caption(model.s[122],t-43.41);
  else caption(model.s[123],t-44.78)
}else if(t<50.2)carry(t-46.95);
 else if(t<53.6)map(5,t-50.2);
 else finale(t-8);
 g.restore()
}
function finale(t){
 g.save();if(t<48){
  shot(0,1.02+.34*(1-ease((t-45.6)/2.4)),.59,.27);shade('#0007','#0000');glints(t);punch(model.s[124],t-45.64,82,546,682,233,gold)
 }else if(t<52){
  foto(model.s[125],(t-48)/4,1.36,1,.52,.56);bottom();shade('#05030654','#0000');city(5,model.s[7],t-48,model.s[126])
 }else if(t<54){
  shot(0,1.32+.26*(t-52),.6,.18);shade('#000b','#0000');glints(t);punch(model.s[127],t-52,66,565,909,245,lime)
 }else if(t<56)map(6,t-54);
 else if(t<58.5){
  foto(model.s[128],(t-56)/4.8,1,1.21,.73);bottom();shade('#05030654','#0000');city(6,model.s[129],t-56,model.s[130])
 }else if(t<60.8){
  foto(model.s[128],(t-56)/4.8,1,1.21,.73);bottom();shade('#05030654','#0000');city(6,model.s[129],t-56,'');
  caption(model.s[131],t-58.5)
 }else if(t<64){
  rect(0,0,1600,900,bone);appear(model.s[132],t-60.79,74,385,778,135,'H',ink,'left',-2);
  item(t-61.86,1041,-.13,lime);item(t-62.5,1368,.083,coral);
  punch(model.s[133],t-62.5,74,560,801,126,ink)
 }else if(t<65)impact(model.s[134],t-64,lime,ink);
 else if(t<66)impact(model.s[135],t-65,ink,bone);
 else if(t<67)impact(model.s[136],t-66,bone,ink);
 else{
  shot(0,1.7-.46*ease((t-67)/4.4),.58,.22);rect(0,0,1600,900,'#03030182');punch(model.s[137],t-67,800,483,1420,249,bone,'center');stamp(t-68.85)
 }
 g.restore()
}
return draw
})();
const actThree=(()=>{
 const shadow='#101110',fog='#eae8dc',red='#e84829',grey='#b5b6ad';
 function round(x,y,w,h,r,col){g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=col;g.fill()}
 function label(s,x,y,w,col=lime,size=33,align='left'){txt(s,x,y,size,'S',col,align,3,w)}
 function grid(t){
  rect(0,0,1600,900,shadow);glow(1080,365,900,'#42483855');
  for(let i=0;i<28;i++)rect(i*64+t*3%64,0,1,900,'#e0ffc80c');
  for(let i=0;i<15;i++)rect(0,i*64,1600,1,'#e0ffc810');
 }
 function corners(x,y,w,h,col,len=44){
  for(let i of [0,1])for(let j of [0,1]){
   rect(x+w*i,y+h*j,(1-i*2)*len,(1-j*2)*4,col);
   rect(x+w*i,y+h*j,(1-i*2)*4,(1-j*2)*len,col)
  }
 }
 function tap(s,t,x,y,size,w,color=bone,align='left'){
  if(t<0)return;let k=ease(t/.18);g.save();g.translate(x,y);g.scale(1+.075*(1-k),1+.075*(1-k));txt(s,0,0,size,'H',color,align,-2,w);g.restore()
 }
 function seal(s,t,x,y,w,h,angle=-.075){
  if(t<0)return;let k=ease(t/.16);g.save();g.translate(x,y);g.rotate(angle);g.scale(1+.55*(1-k),1+.55*(1-k));g.globalAlpha=k;
  g.strokeStyle='#cb3519';g.lineWidth=9;g.strokeRect(-w/2,-h/2,w,h);g.lineWidth=2;g.strokeRect(10-w/2,10-h/2,w-20,h-20);
  txt(s,0,h*.263,h*.62,'H','#cb3519','center',-1,w-50);
  g.globalCompositeOperation=model.s[138];g.fillStyle='#efe9d680';for(let i=0;i<1800;i++){let a=(i*73.348)%w,b=(i*i*11.37)%h;g.fillRect(a-w/2,b-h/2,1+(i%4),2)}g.restore()
 }
 function timeMachine(t){
  let u=clamp((t-6)/1.97),month=Math.floor(u*6),p=u*6-month;
  const list=[model.s[139],model.s[140],model.s[141],model.s[142],model.s[143],model.s[144],model.s[145]];
  grid(t);g.save();g.translate(800,450);g.rotate(-.028*curve((t-8)/.55));let k=1-.06*curve((t-8)/.65);g.scale(k,k);
  g.shadowColor='#000a';g.shadowBlur=53;g.shadowOffsetY=23;round(-682,-350,1364,700,10,fog);g.shadowColor=model.s[1];
  rect(-682,-349,1364,110,lime);label(model.s[146],-620,-279,830,shadow,37);label(model.s[147],614,-279,360,shadow,37,'right');
  g.save();g.beginPath();g.rect(-665,-213,1330,268);g.clip();
  for(let j=0;j<(month<6?2:1);j++){
   let m=month+j,dy=(j-curve(p))*282;
   txt(list[m],-625,dy+9,206,'H',ink,'left',-3,926);
   txt(m<2?model.s[148]:model.s[149],617,dy+9,112,'H',ink,'right',-1,280)
  }
  g.restore();rect(-619,65,1242,3,shadow);
  appear(model.s[150],t-7.94,-618,184,1220,83,'S',ink,'left',-2);
  tap(model.s[151],t-9.13,-620,305,116,1180,red);g.restore()
 }
 function file(t){
  grid(t);let z=ease(t/.4);g.save();g.translate(800,478+870*(1-z));g.rotate(-.045+.011*t);g.scale(.93+.019*t,.93+.019*t);
  g.shadowColor='#000a';g.shadowBlur=40;g.shadowOffsetY=18;
  round(-640,-380,469,131,24,'#c8ab72');round(-640,-322,1280,684,20,'#d2b37a');g.shadowColor=model.s[1];
  label(model.s[152],-584,-339,402,ink,26);
  g.save();g.rotate(.055);round(-582,-294,1178,616,6,'#f4f0de');g.restore();
  round(-640,-267,1280,635,12,'#dfc28c');rect(-599,-217,1198,3,ink);rect(-599,276,1198,3,ink);
  label(model.s[153],-586,-149,790,ink,30);
  for(let i=0;i<67;i++)rect(339+i*3.78,-196,1+(i*7%3),52,ink);
  tap(model.s[154],t-.12,-597,22,144,1100,ink);
  tap(model.s[2],t-.61,-601,237,224,745,ink);
  if(t>.16&&t<1.3){let y=-232+(t-.16)*490;rect(-635,y,1270,6,red);rect(-635,y-48,1270,48,'#ff633020')}
  seal(model.s[155],t-1.72,386,54,446,134,-.154);g.restore()
 }
 function proof(n,title){
  rect(79,79,263,64,lime);label(model.s[156]+n,102,124,222,ink,32);
  label(title,376,124,1080,bone,33);rect(77,164,1446,2,'#fff3')
 }
 function bag(x,y,k,t,color,w){
  if(t<0)return;
  g.save();g.translate(x,y+695*(1-ease(t/.38)));g.scale(k,k);
  for(let i of [-1,1]){
   rect(i*69-9,-370,18,171,'#a7b1ad');round(i*112-20,218,40,64,16,'#060708');oval(i*112,258,11,11,'#687270')
  }
  round(-87,-381,174,29,12,'#a5aea8');round(-58,-229,116,43,13,ink);
  let h=g.createLinearGradient(-180,0,180,0);h.addColorStop(0,'#ffffffba');h.addColorStop(.12,'#ffffff18');h.addColorStop(.7,'#0002');h.addColorStop(.94,'#0006');h.addColorStop(1,'#fff4');
  round(-168,-206,336,449,52,color);round(-168,-206,336,449,52,h);
  for(let i=-3;i<=3;i++){round(i*41-10,-172,20,377,10,'#0003');round(i*41-12,-172,6,377,3,'#fff3')}
  g.rotate(-.12);rect(-129,-17,258,69,fog);txt(w,0,34,39,'H',ink,'center',0,236);g.restore()
 }
 function objects(t){
  grid(t);proof(1,model.s[157]);corners(787,234,728,577,'#efffc577',35);
  bag(1257,559,.845,t+.06,'#e0c480',model.s[158]);bag(963,617,.644,t-.44,lime,model.s[159]);
  let y=236+mod(t*254,574);rect(790,y,723,3,lime);rect(790,y-39,723,39,'#ddff5510');
  appear(model.s[160],t-.15,76,409,654,119,'H',bone,'left',-2);
  appear(model.s[161],t-.56,76,557,664,119,'H',bone,'left',-2);
  tap(model.s[162],t-2.67,80,716,95,663,lime)
 }
 function rowCards(t){
  grid(t);proof(2,model.s[163]);
  const names=[model.s[164],model.s[165],model.s[166]];
  for(let i=0;i<3;i++){
   const p=t-i*.39;if(p<0)continue;
   let k=ease(p/.23),x=79+494*i,y=251+42*(1-k);
   g.save();g.translate(x,y);g.globalAlpha=k;
   round(0,0,451,288,13,fog);
   rect(0,0,451,13,lime);
   label(model.s[167]+(i+1),30,71,356,ink,28);
   rect(31,96,389,2,'#14141475');
   txt(names[i],224,238,117,'H',ink,'center',-1,378);
   g.restore()
  }
  tap(model.s[168],t-.99,800,758,157,1305,lime,'center')
 }
 function screenPanel(t){
  grid(t);proof(3,model.s[169]);
  g.save();g.translate(800,502+639*(1-ease(t/.28)));let z=.975+.012*t;g.scale(z,z);g.translate(-800,-502);
  round(106,198,1388,618,27,'#505252');round(110,202,1380,610,24,'#050606');rect(126,220,1348,564,'#1a1a1b');
  round(183,259,93,65,17,'#f22');g.fillStyle=model.s[170];g.beginPath();g.moveTo(218,273);g.lineTo(248,291);g.lineTo(218,308);g.fill();
  txt(model.s[171],289,311,53,'H',bone,'left',-1,230);
  label(model.s[172],1404,307,791,grey,32,'right');
  const images=[model.s[95],model.s[120],model.s[128]],names=[model.s[96],model.s[121],model.s[129]],titles=[model.s[173],model.s[174],model.s[175]];
  for(let i=0;i<3;i++){
   let a=t-.27-i*.41;if(a<0)continue;
   g.save();g.translate(182+i*420,377+47*(1-ease(a/.27)));g.globalAlpha=ease(a/.19);let img=photos[images[i]];
   g.drawImage(img,0,0,img.width,img.width*.5625,0,0,393,221);
   rect(0,113,393,108,'#0008');txt(names[i],15,197,66,'H',bone,'left',-1,365);txt(titles[i],0,672-377,47,'S',bone,'left',-1,393);
   if(t>1.66+i*.31){g.lineWidth=6;g.strokeStyle='#ff5741';g.strokeRect(-7,-7,407,235)}
   g.restore()
  }
  oval(800,798,4,4,red);g.restore()
 }
 function origin(t){
  grid(t);let p=ease(t/.26);
  g.save();g.globalAlpha=p;g.translate(0,24*(1-p));
  oval(127,108,49,49,lime);
  for(let i of [-1,1]){let y=105+i*3;oval(127+i*13,y-8,9,9,ink);oval(127+i*13,y+14,14,9,ink)}
  txt(model.s[176],207,106,56,'H',bone,'left',-.7,678);
  txt(model.s[177],208,152,34,'S',bone,'left',0,650);label(model.s[178],1510,120,650,lime,35,'right');rect(79,181,1430,2,'#fff3');
  g.restore();
  function bubble(u,x,y,w,h,mine,name,time,lines){
   if(u<0)return;let k=ease(u/.26),col=mine?'#214c40':fog,fg=mine?bone:ink;
   g.save();g.globalAlpha=k;g.translate(x+(mine?88:-88)*(1-k),y+22*(1-k));
   round(0,0,w,h,30,col);
   g.fillStyle=col;g.beginPath();g.moveTo(mine?w-49:49,0);g.lineTo(mine?w+16:-16,0);g.lineTo(mine?w-5:5,36);g.fill();
   if(name)label(name,39,49,w-151,mine?lime:'#994017',33);
   label(time,w-32,h-26,121,mine?'#b0cabd':'#525853',28,'right');
   lines.forEach((line,i)=>txt(line,38,(name?126:75)+i*77,69,'S',fg,'left',-1.5,w-174));
   g.restore()
  }
  bubble(t-.10,104,221,1308,161,false,model.s[164],'',[model.s[179]]);
  bubble(t-2.54,528,419,965,161,true,model.s[166],'',[model.s[180]]);
  if(t>4.46){
   g.save();let k=ease((t-4.46)/.26);g.globalAlpha=k;g.translate(0,25*(1-k));
   rect(80,648,1440,161,lime);
   txt(model.s[181],800,766,98,'H',ink,'center',-1.5,1340);
   g.restore()
  }
 }
function draw(sec){
  const t=sec<18?sec:sec<29?sec-6:sec-3;
  g.save();rect(0,0,1600,900,ink);
  if(t<0){grid(0);label(model.s[182],800,281,680,lime,40,'center');txt(model.s[183],800,565,163,'H',bone,'center',-2,1390)}
  else if(t<4.06){
   grid(t);corners(71,77,1458,746,'#d4fa5277',39);
   appear(model.s[184],t,800,303,1338,96,'S',bone,'center',-1);
   appear(model.s[185],t-.95,800,537,1310,213,'H',lime);
   appear(model.s[186],t-1.93,800,684,1310,117,'H',bone)
  }else if(t<6){rect(0,0,1600,900,lime);tap(model.s[187],t-4.06,800,539,182,1440,ink,'center')}
  else if(sec<11)timeMachine(t);
  else if(sec<18)origin(sec-11);
  else if(sec<29&&t<15.55)file(t-12);
  else if(t<18){
   appear(model.s[188],t-15.55,800,411,1450,151,'H',bone);
   appear(model.s[189],t-16.03,800,603,1450,151,'H',lime)
  }else if(t<23)objects(t-18);
  else if(t<28.6)rowCards(sec-29);
  else if(t<31.97){
   rect(0,0,1600,900,bone);
   appear(model.s[190],t-28.6,800,376,1388,135,'H',ink);
   appear(model.s[191],t-29.42,800,571,1450,127,'H',red)
  }else if(t<36.65)screenPanel(t-31.97);
  else if(t<39.37)impact(model.s[192],t-36.65,bone,ink);
  else if(t<42)impact(model.s[193],t-39.37,ink,bone);
  else{
   rect(0,0,1600,900,lime);
   tap(model.s[194],t-42,800,486,234,1434,ink,'center');
   if(t>44)seal(model.s[195],t-44,959,624,641,161,-.092)
  }
  g.restore()
 }
 return draw
})();
function panel(x,y,w,h,r,fill){
 g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=fill;g.fill()
}
function flap(letter,i,t){
 const seq=model.s[73];
 let lag=i*.038,num=4+(i%3),u=Math.max(0,t-lag)/.099,step=Math.min(num,Math.floor(u)),q=u-step;
 function glyph(j){return j>=num?letter:seq[(i*13+5*j+letter.charCodeAt(0))%seq.length]}
 function half(c,top,scale=1,shade=0){
  g.save();g.scale(1,scale);g.beginPath();g.rect(-68,top?-109:0,136,109);g.clip();
  let grad=g.createLinearGradient(0,-105,0,105);
  grad.addColorStop(0,'#313232');grad.addColorStop(.49,'#1c1c1d');grad.addColorStop(.5,'#131314');grad.addColorStop(1,'#1a1a19');
  panel(-67,-105,134,210,10,grad);txt(c,0,61,139,'H','#fffdf6','center',0,115);
  if(shade>0)rect(-68,-106,136,212,'rgba(0,0,0,'+shade+')');g.restore()
 }
 half(glyph(step+1),true);half(glyph(step),false);
 if(step<num){
  let a=Math.cos(q*Math.PI);if(a>.01)half(glyph(step),true,a,(1-a)*.66);
  if(a<-.01)half(glyph(step+1),false,-a,(1+a)*.66)
 }
 rect(-67,-2,134,5,'#090909');rect(-66,3,132,1,'#ffffff42');
 for(let m of [-1,1]){panel(m*62-4,-10,8,20,2,'#060607');rect(m*62-3,-5,6,8,'#575658')}
}
const backdrop=new Image();backdrop.src=imageSource(12);
const actFour=(()=>{
function box(x,y,w,h,r,col){g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=col;g.fill()}
function tag(s,x,y,w,co=ink,size=31,align='left'){txt(s,x,y,size,'S',co,align,2.5,w)}
function shadow(){g.shadowBlur=45;g.shadowOffsetY=20;g.shadowColor='#0007'}
function symbol(x,y,sc,col){
 g.save();g.translate(x,y);g.scale(sc,sc);g.fillStyle=col;
 g.fill(new Path2D(model.s[196]));g.restore()
}
function tiles(t){
 let q=curve((t-2.94)/.51),p=curve((t-5.39)/.39)
 glow(860,415,845,'#3943315c');
 for(let i=0;i<30;i++)rect(i*64+(t*3)%64,0,1,900,'#e0ffc80b');
 for(let i=0;i<15;i++)rect(0,i*64,1600,1,'#e0ffc80c');
 g.save();g.translate(800,284+q*8);g.scale(1-.12*q,1-.12*q);
 for(let i=0;i<4;i++){
  const d=t-[.24,.66,1.09,5.45][i],u=ease(d/.26),col=i===3?lime:bone;
  if(d<0&&i<3)continue;
  g.save();g.translate((i-1)*375-187.5*q,0);
  if(i==3&&t<5.56){
   g.save();g.globalAlpha=q*(1-p);g.setLineDash([13,10]);g.lineWidth=4;g.strokeStyle=lime;g.beginPath();g.roundRect(-169,-136,338,272,11);g.stroke();
   txt(model.s[197],0,59,156,'H',lime);g.restore()
  }
  if(d>=0){
   g.globalAlpha=u;g.translate(0,87*(1-u));g.rotate((i%2?1:-1)*.06*(1-u));
   g.save();shadow();box(-169,-136,338,272,11,col);g.restore()
   tag('0'+(i+1),-138,-76,90,ink,36);symbol(116,-90,.45,ink);
   line(-139,-48,278,ink);
   txt([model.s[164],model.s[165],model.s[166],model.s[198]][i],0,84,95,'H',ink,'center',-1,280)
  }g.restore()
 }g.restore();
 if(t<3.02){
  appear(model.s[199],t-.12,800,608,1410,120,'H',bone);
  appear(model.s[200],t-1.03,800,763,1420,118,'H',lime)
 }else{
  appear(model.s[201],t-3.02,800,608,1410,120,'H',bone);
  appear(model.s[202],t-3.89,800,754,1440,105,'H',lime)
 }
}
function sky(t){
 const k=1.005+.05*ease(t/6.5);
 const w=backdrop.width/k,h=w*9/16;
 g.drawImage(backdrop,(backdrop.width-w)*.78,(backdrop.height-h)*.45,w,h,0,0,1600,900);
 shade('#07121a8c','#07121a00');
}
function card(t){
 sky(t+2.50);rect(0,0,1600,900,'#02071761');
 let p=ease(t/.45),z=.966+.035*curve(t/5.7);g.save();g.translate(800,450+840*(1-p));g.rotate(-.018+.015*t/5.7+.11*(1-p));g.scale(z,z);g.translate(-714,-294);
 const shape=new Path2D(model.s[203]);
 g.save();shadow();g.fillStyle=bone;g.fill(shape);g.restore();g.clip(shape);
 rect(1064,0,364,588,lime);
 for(let i=32;i<559;i+=19)rect(1062,i,4,11,'#14151290');
 symbol(84,68,.54,ink);tag(model.s[204],147,79,612);tag(model.s[136],1002,79,283,ink,31,'right');
 line(58,117,944,ink);
 tag(model.s[205],60,204,439,ink,51);tag(model.s[206],1000,204,300,ink,51,'right');
 let u=curve((t-.47)/1.15);
 for(let i=475;i<762;i+=17)rect(i,185,8,3,'#1618166b');
 symbol(468+272*u,186,.47,ink);
 let date=model.s[207];g.save();g.translate(65,346);
 for(let i=0;i<date.length;i++){
  let letter=date[i];if(letter===' '){g.translate(38,0);continue}
  g.save();g.translate(48,0);g.scale(.71,.79);flap(letter,i,Math.max(0,t-.22)*1.32);g.restore();g.translate(97,0)
 }
 g.restore();line(58,469,944,ink);tag(model.s[208],60,541,496);txt(model.s[209],1000,548,61,'H',ink,'right',-.7,440);
 const when=new Date(),dias=Math.max(0,(Date.UTC(...model.until)-Date.UTC(when.getFullYear(),when.getMonth(),when.getDate()))/86400000);
 tag(dias===1?model.s[210]:model.s[211],1246,103,294,ink,40,'center');txt(String(Math.round(dias+model.steps*(1-ease((t-.48)/1.12)))),1241,354,242,'H',ink,'center',-5,297);
 tag(dias===1?model.s[212]:model.s[213],1246,429,287,ink,54,'center');
 for(let i=1109;i<1383;){let w=(i%7)+1;rect(i,488,w,50,ink);i+=w+3+i%3}
 g.restore()
}
function greeting(t){
 rect(0,0,1600,900,ink);glow(367,422,710,'#5247354d');
 let p=ease(t/.47);
 g.save();g.translate(360,431);g.scale(1.15-.15*p,1.15-.15*p);txt(model.s[23],0,197,462,'H',lime,'center',-10,548);g.restore();
 rect(695,211,3,470*ease(t/.5),'#f1efe757');
 appear(model.s[214],t-.09,761,355,755,131,'H',bone,'left',-2);
 appear(model.s[215],t-.38,757,591,696,230,'H',bone,'left',-4);
 appear(model.s[177],t-1.25,766,696,744,56,'S',lime,'left',-.5)
}
return function(t){
 g.save();rect(0,0,1600,900,ink);
 if(t<0){glow(800,450,700,'#46493046');tag(model.s[216],800,302,600,lime,43,'center');txt(model.s[217],800,569,204,'H',bone,'center',-4,1428)}
 else if(t<7.12)tiles(t);
 else if(t<7.39)rect(0,0,1600,900,'#000');
 else if(t<8.87)impact(model.s[218],t-7.39,lime,ink);
 else if(t<11.37){
  const d=t-8.87;sky(d);
  appear(model.s[219],d+.09,83,457,762,179,'H',bone,'left',-4);
  appear(model.s[220],d-.24,81,682,747,210,'H',lime,'left',-4)
 }else if(t<17.09)card(t-11.37);
 else if(t<21.99)greeting(t-17.09);
 else if(t<25.88){
  cascade(t-19.75,75,.58);rect(0,0,1600,900,'#08030199');
  txt(clock.format(new Date()),800,480,297,'H',gold,'center',-6);
  appear(model.s[221],t-22.62,800,655,1400,91,'S',bone,'center',-2)
 }else{
  let d=t-25.88;shot(0,1.11-.1*ease(d/3),.59,.24);shade('#080401d9','#07030100');glints(t);
  appear(model.s[222],d+.16,90,377,757,151,'H',bone,'left',-2);
  appear(model.s[223],d+.09,80,614,650,227,'H',gold,'left',-5)
 }g.restore()
}
})();
function draw(sec){if(sec<71.4)actOne(sec);else if(sec<150.8)actTwo(sec-71.4);else if(sec<200.3)actThree(sec-150.8);else actFour(sec-200.3)}
  const fonts = model.fonts.map((b, i) => new FontFace(i ? 'S' : 'H', bytes(b)));
  const [track] = await Promise.all([
    new OfflineAudioContext(2, 1, 44100).decodeAudioData(bytes(model.audio)),
    ...fonts.map(f => f.load()),
    ...[pic, gate, backdrop, ...Object.values(photos)].map(image => image.decode())
  ]);
  if (Math.abs(track.duration - 229.05) > .2) throw new Error('Duración incorrecta');
  prepare();
  delete model.assets; delete model.audio; delete model.fonts;
  return { track, credits: model.credits, abrir(box, ctx) {
    for (const f of fonts) document.fonts.add(f);
    hora = clock.format(new Date());
    box.append(c);
    const total = track.duration;
    let start = 0, offset = 0, stopped = false, src, raf;
    const now = () => Math.min(total, offset + (stopped ? 0 : Math.max(0, ctx.currentTime - start)));
    function stop() {
      cancelAnimationFrame(raf);
      if (src) { src.stop(); src.disconnect(); src = null; }
    }
    function tick() {
      const t = now();
      draw(t);
      if (t < total && !stopped) raf = requestAnimationFrame(tick);
    }
    function seek(t) {
      stop();
      offset = Math.min(total, Math.max(0, t));
      start = ctx.currentTime;
      if (!stopped && offset < total) {
        src = ctx.createBufferSource(); src.buffer = track; src.connect(ctx.destination);
        src.start(start, offset);
      }
      tick();
    }
    return {
      empezar() { seek(0); },
      saltar: seek,
      ir(d) { seek(now() + d * 5); },
      acto(n) { seek([0, 71.4, 150.8, 200.3][n]); },
      pausa(on) { const t = now(); stopped = on; if (!on) ctx.resume(); seek(!on && t >= total ? 0 : t); },
      donde() { return { seg: now(), total, espera: false }; },
      cerrar() { stop(); c.remove(); for (const f of fonts) document.fonts.delete(f); }
    };
  }};
}
