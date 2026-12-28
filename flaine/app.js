{
const $=i=>document.getElementById(i),esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const COL={g:'#1a8f3c',b:'#1c62cf',r:'#d3202a',k:'#15181c',c:'#6d7a85'},NAME={g:'绿道',b:'蓝道',r:'红道',k:'黑道',c:'连接道'};
const TIP={1:'出发点，回来也到这里。',2:'滑到 Les Molliets。新版官方图上 Blanchot 的箭头和去年的相反，以现场牌子为准。',3:'坐到 Tête des Saix 山顶。',4:'出吊椅后沿山脊约 300 米，要升约 15 米，得蹬几步。',5:'从这里起要 Grand Massif 全区票。10:20 还没坐上，就别下 Flaine：到顶后直接走第 10 步回村。',6:'村边接很短的 Azurite 红道，最后约 80 米走到缆车站。',7:'顶上是全程最高点，官方标 2500 米。风大时会停。',8:'Faust 上段是红道。不想滑红道，就一直走 Serpentine 蓝道，到同一个吊椅。',9:'预报 15:45 停，别误点。',10:'滑到 Corbalanche 吊椅下站。',11:'停了的话：从 Vernant 走 Portet 蓝道到 Les Molliets，坐 Molliets 吊椅，再走 Coin Coin 回来。',12:'Perce-neige 末段先陡下，再上坡约 30 米，别停在坳底。最后不想滑 Timalets 红道，就在山顶坐 Kédeuze 缆车下山，预报到 16:15。'};
const RAMP=[[0,'fffef0'],[.11,'fdf3a0'],[.22,'fddc3c'],[.34,'fdab1c'],[.46,'f97a12'],[.58,'e5381c'],[.7,'b30d22'],[.84,'6a0419'],[1,'1a0206']];
const slope=v=>{v=Math.max(0,Math.min(1,v/45));let i=1;while(RAMP[i][0]<v)i++;const[a,c]=RAMP[i-1],[b,d]=RAMP[i],f=(v-a)/(b-a),q=(s,k)=>parseInt(s.slice(k,k+2),16);return'rgb('+[0,2,4].map(k=>Math.round(q(c,k)+(q(d,k)-q(c,k))*f))+')'};
const QUEUE=6,KEY='flaine-app-1';
let st={mode:'my',part:'all',on:['g','b','r','k','lift','mine'],cur:null,t:0};try{Object.assign(st,JSON.parse(localStorage.getItem(KEY)||'{}'))}catch{}
if(Date.now()-st.t>5*36e5)st.cur=null;
const save=()=>{st.t=Date.now();try{localStorage.setItem(KEY,JSON.stringify(st))}catch{}};
const km=m=>m<1000?Math.round(m/10)*10+' 米':(m/1000).toFixed(1)+' 公里';
const KX=111320*Math.cos(46.02*Math.PI/180),KY=111195,dist=(a,b)=>Math.hypot((a[1]-b[1])*KX,(a[0]-b[0])*KY);
const dir=(a,b)=>['北','东北','东','东南','南','西南','西','西北'][Math.round((Math.atan2((b[1]-a[1])*KX,(b[0]-a[0])*KY)*180/Math.PI+360)%360/45)%8];
const hm=d=>d.getHours()+':'+String(d.getMinutes()).padStart(2,'0'),clock=m=>{m=Math.round(m);return Math.floor(m/60)+':'+String(m%60).padStart(2,'0')};
const pol=document.featurePolicy||document.permissionsPolicy;
const gpsOK=!!navigator.geolocation&&(pol&&pol.allowsFeature?pol.allowsFeature('geolocation'):window.top===window);

const map=L.map('map',{zoomControl:false,minZoom:12,maxZoom:18,zoomSnap:.25,zoomDelta:1,attributionControl:false,maxBounds:[[45.935,6.59],[46.105,6.83]],maxBoundsViscosity:.7});
L.control.attribution({prefix:false,position:'topright'}).addAttribution('© OpenStreetMap').addTo(map);
L.tileLayer('t/{z}-{x}-{y}.jpg',{tileSize:512,zoomOffset:-1,minZoom:12,maxZoom:18,minNativeZoom:13,maxNativeZoom:15,bounds:[[45.9665,6.6138],[46.0884,6.8115]],keepBuffer:3}).addTo(map);
for(const[n,z]of[['halo',385],['lines',400],['route',420],['lab',450]]){map.createPane(n).style.zIndex=z}map.getPane('lab').style.pointerEvents='none';
const cvs=n=>L.canvas({pane:n,padding:.4,tolerance:n==='route'?8:12}),rend={halo:cvs('halo'),lines:cvs('lines'),route:cvs('route')};
let D,view=0,sel=null,me=null,accC=null,pos=null,watch=null,follow=false,track=null,pend=null,wide=[],off=null,offline='';

/* ---------- 路线 ---------- */
const inPart=s=>st.part==='all'||(st.part==='go'?s.i<=7:s.i>=8);
function prep(){for(const s of D.steps){s.c=[0];for(let i=1;i<s.p.length;i++)s.c.push(s.c[i-1]+dist(s.p[i-1],s.p[i]));s.L=s.c[s.c.length-1];
 s.k=s.t==='lift'?'lift':s.d.includes('r')?'r':'b';s.color=s.t==='lift'?'#111':COL[s.k];s.title=(s.t==='lift'?s.kind+' ':'')+s.n;
 if(s.pn){s.seg=[];s.pn.forEach(([a,n],j)=>{const b=j+1<s.pn.length?s.pn[j+1][0]:s.p.length-1;if(!n||n==='raccord TC')return;const l=s.seg[s.seg.length-1];if(l&&l.n===n)l.b=b;else s.seg.push({n,a,b})});s.seg=s.seg.filter(q=>q.b-q.a>12)}}}
const layers={thin:L.layerGroup(),all:{},lift:L.layerGroup(),halo:L.layerGroup(),route:L.layerGroup()};
function add(g,p,w,o){const l=L.polyline(p,{weight:w,interactive:false,lineCap:'round',lineJoin:'round',...o});l.addTo(g);wide.push([l,w]);return l}
function build(){for(const k of'gbrkc')layers.all[k]=L.layerGroup();
 for(const r of D.runs){const c=COL[r.k];if(r.k!=='c')add(layers.thin,r.p,2,{renderer:rend.lines,color:c,opacity:.5});
  add(layers.all[r.k],r.p,r.k==='c'?2.5:7.5,{renderer:rend.lines,color:'#fff',opacity:.9});
  add(layers.all[r.k],r.p,r.k==='c'?2:4.8,{renderer:rend.lines,color:c,dashArray:r.k==='c'?'3 6':null,interactive:true}).on('click',e=>{L.DomEvent.stop(e);info(r)})}
 for(const l of D.lifts){const w={缆车:4,吊椅:3,拖牵:2,魔毯:3}[l.t];add(layers.lift,l.p,w+3,{renderer:rend.lines,color:'#fff',opacity:.85});
  add(layers.lift,l.p,w,{renderer:rend.lines,color:'#3b2a55',dashArray:l.t==='拖牵'?'7 5':l.t==='魔毯'?'2 6':null,interactive:true}).on('click',e=>{L.DomEvent.stop(e);info(l)})}
 for(const s of D.steps)add(layers.halo,s.p,15,{renderer:rend.halo,color:'#ffb000',opacity:.75})}
function drawRoute(){layers.route.clearLayers();wide=wide.filter(w=>w[0]._r!==1);const R=(p,w,o)=>{const l=add(layers.route,p,w,{renderer:rend.route,...o});l._r=1;return l};
 const S=D.steps.filter(inPart),tap=i=>e=>{L.DomEvent.stop(e);show(i)};
 for(const s of S)if(s.t==='lift'){R(s.p,9,{color:'#fff',opacity:.9});R(s.p,4.5,{color:'#111',interactive:true}).on('click',tap(s.i));}
 for(const s of S)if(s.t==='run'){R(s.p,18,{color:'#fff'}).options.interactive=false;
  let a=0;for(let i=1;i<=s.p.length-1;i++)if(i===s.p.length-1||s.d[i]!==s.d[a]){R(s.p.slice(a,i+1),14,{color:COL[s.d[a]],interactive:true,lineCap:'butt'}).on('click',tap(s.i));a=i}
  R(s.p,9,{color:'#fff'});const bin={};for(let i=0;i<s.p.length-1;i++){const b=Math.min(30,Math.round((s.g[i]+s.g[i+1])/3));const q=bin[b]=bin[b]||[],l=q[q.length-1];if(l&&l.e===i){l.push(s.p[i+1]);l.e=i+1}else{const n=[s.p[i],s.p[i+1]];n.e=i+1;q.push(n)}}
  for(const b in bin)R(bin[b],7.5,{color:slope(b*1.5)})}
 wz=0;widths()}
let wz=0;function widths(){const z=map.getZoom(),f=z<12.6?.5:z<13.4?.64:z<14.2?.8:1;if(f!==wz){wz=f;for(const[l,w]of wide)l.setStyle({weight:w*f})}}
function put(){const my=st.mode==='my',tog=(l,v)=>v?l.addTo(map):l.remove();tog(layers.thin,my);tog(layers.route,my);for(const k in layers.all)tog(layers.all[k],!my&&(k==='c'?st.on.some(x=>'gbrk'.includes(x)):st.on.includes(k)));tog(layers.lift,!my&&st.on.includes('lift'));tog(layers.halo,!my&&st.on.includes('mine'));
 for(const b of $('mode').children)b.setAttribute('aria-pressed',b.dataset.m===st.mode);for(const b of $('part').children)b.setAttribute('aria-pressed',b.dataset.p===st.part);for(const b of $('chips').children)b.setAttribute('aria-pressed',st.on.includes(b.dataset.k));$('part').hidden=!my;$('chips').hidden=my;lab.draw()}

/* ---------- 名字、箭头、站点：自己画，避免字压字 ---------- */
const Lab=L.Layer.extend({onAdd(){this.c=L.DomUtil.create('canvas','lab',map.getPane('lab'));map.on('moveend zoomend resize viewreset',this.draw,this);this.draw()},draw(){if(!D||!this.c||!map._loaded)return;
 const s=map.getSize(),p=s.multiplyBy(.25).round(),w=s.x+2*p.x,h=s.y+2*p.y,r=Math.min(devicePixelRatio||1,2),c=this.c,z=map.getZoom(),o=map.containerPointToLayerPoint([-p.x,-p.y]);
 c.width=w*r;c.height=h*r;c.style.width=w+'px';c.style.height=h+'px';L.DomUtil.setPosition(c,o);const x=c.getContext('2d');x.scale(r,r);x.lineJoin='round';x.textAlign='center';x.textBaseline='middle';
 const F=n=>`700 ${n}px system-ui,"PingFang SC","Noto Sans SC","WenQuanYi Zen Hei",sans-serif`,px=q=>map.latLngToLayerPoint(q).subtract(o),box=[],hit=(a,b,c,d)=>box.some(q=>a<q[2]&&c>q[0]&&b<q[3]&&d>q[1]);
 if(me){const q=px(me.getLatLng());box.push([q.x-20,q.y-20,q.x+20,q.y+20])}
 const pill=(t,P,col,size,near)=>{x.font=F(size);const W=x.measureText(t).width+14,H=size+11;if(P.x<-9||P.y<-9||P.x>w+9||P.y>h+9)return 1;
  const g=near?[[0,0]]:[];for(const d of near?[26,44]:[30,48,70])for(const[a,b]of[[1,0],[-1,0],[0,-1],[0,1],[.8,-.8],[-.8,-.8],[.8,.8],[-.8,.8]])g.push([a*(d*.6+W/2*Math.abs(a)),b*d]);
  for(const[dx,dy]of g){const X=P.x+dx,Y=P.y+dy;if(hit(X-W/2,Y-H/2,X+W/2,Y+H/2))continue;box.push([X-W/2-2,Y-H/2-2,X+W/2+2,Y+H/2+2]);if(dx||dy){x.beginPath();x.moveTo(P.x,P.y);x.lineTo(X,Y);x.strokeStyle='#111';x.lineWidth=1.5;x.stroke()}
   x.beginPath();x.roundRect?x.roundRect(X-W/2,Y-H/2,W,H,6):x.rect(X-W/2,Y-H/2,W,H);x.fillStyle=col;x.fill();x.strokeStyle='#fff';x.lineWidth=1.5;x.stroke();x.fillStyle='#fff';x.fillText(t,X,Y+.5);return 1}return 0};
 const halo=(t,X,Y,an,col,size)=>{x.font=F(size);const W=x.measureText(t).width+6,H=size+4,co=Math.abs(Math.cos(an)),si=Math.abs(Math.sin(an)),a=(W*co+H*si)/2,b=(W*si+H*co)/2;if(hit(X-a,Y-b,X+a,Y+b))return 0;box.push([X-a,Y-b,X+a,Y+b]);x.save();x.translate(X,Y);x.rotate(an);x.lineWidth=4;x.strokeStyle='#fffffff0';x.strokeText(t,0,0);x.fillStyle=col;x.fillText(t,0,0);x.restore();return 1};
 const at=(P,cum,d)=>{let i=1;while(i<cum.length-1&&cum[i]<d)i++;const f=(d-cum[i-1])/((cum[i]-cum[i-1])||1);return[P[i-1].x+(P[i].x-P[i-1].x)*f,P[i-1].y+(P[i].y-P[i-1].y)*f]};
 const cum=P=>{const c=[0];for(let j=1;j<P.length;j++)c.push(c[j-1]+P[j].distanceTo(P[j-1]));return c};
 const arrows=(P,every,sz,fill)=>{const c=cum(P),T=c[c.length-1];if(T<every*.6)return;const n=Math.max(1,Math.round(T/every));for(let j=0;j<n;j++){const d=(j+.5)*T/n,A=at(P,c,Math.max(0,d-5)),B=at(P,c,Math.min(T,d+5)),M=at(P,c,d);if(M[0]<0||M[1]<0||M[0]>w||M[1]>h)continue;x.save();x.translate(M[0],M[1]);x.rotate(Math.atan2(B[1]-A[1],B[0]-A[0]));x.beginPath();x.moveTo(sz,0);x.lineTo(-sz*.8,sz*.7);x.lineTo(-sz*.35,0);x.lineTo(-sz*.8,-sz*.7);x.closePath();x.fillStyle='#fff';x.fill();if(fill){x.strokeStyle='#111';x.lineWidth=1.2;x.stroke()}x.restore()}};
 if(st.mode==='my'){const S=D.steps.filter(inPart),PP=S.map(q=>q.p.map(px));
  S.forEach((q,i)=>{if(q.t==='run')arrows(PP[i],z<13.4?46:62,z<13.4?4.5:6.5,1);else{const a=PP[i][0],b=PP[i][PP[i].length-1];x.fillStyle='#111';x.strokeStyle='#fff';x.lineWidth=2;x.beginPath();x.arc(a.x,a.y,6,0,7);x.fill();x.stroke();x.beginPath();x.moveTo(b.x,b.y-8);x.lineTo(b.x+7.5,b.y+6);x.lineTo(b.x-7.5,b.y+6);x.closePath();x.fill();x.stroke()}});
  const full=z>=13.2,job=[];S.forEach((q,i)=>{const P=PP[i],c=cum(P),mid=(a,b)=>{const m=at(P,c,(c[a]+c[b])/2);return L.point(m[0],m[1])};if(q.t==='lift')job.push([full?q.i+' '+q.title:q.i,mid(0,P.length-1),'#111',q.i]);else if(full)for(const g of q.seg){const n={};for(let j=g.a;j<=g.b;j++)n[q.d[j]]=(n[q.d[j]]||0)+1;job.push([q.i+' '+g.n,mid(g.a,g.b),COL[Object.entries(n).sort((a,b)=>b[1]-a[1])[0][0]],q.i])}else job.push([q.i,mid(0,P.length-1),q.color,q.i])});
  job.sort((a,b)=>(b[3]===view)-(a[3]===view));for(const[t,P,col]of job)pill(String(t),P,col,full?14:15,!full)}
 else{const list=[];for(const q of D.runs)if(q.n&&st.on.includes(q.k))list.push([q,COL[q.k],1]);if(st.on.includes('lift'))for(const q of D.lifts)if(q.n&&q.t!=='魔毯')list.push([{...q,p:[q.p]},'#3b2a55',1.3]);
  const J=[];for(const[q,col,pr]of list)for(const l of q.p){const P=l.map(px);if(!P.some(a=>a.x>0&&a.y>0&&a.x<w&&a.y<h))continue;const c=cum(P);J.push([q,col,P,c,c[c.length-1],pr]);if(pr===1&&z>=14)arrows(P,95,4,0)}
  J.sort((a,b)=>b[4]*b[5]-a[4]*a[5]);const done=new Set();for(const[q,col,P,c,T]of J){const id=q.n+col;if(done.has(id))continue;const size=z<13.5?12:14;x.font=F(size);const W=x.measureText(q.n).width;if(T<W*.95)continue;for(const f of[.5,.35,.65,.22,.78]){const d=f*T,A=at(P,c,Math.max(0,d-W/2)),B=at(P,c,Math.min(T,d+W/2));let an=Math.atan2(B[1]-A[1],B[0]-A[0]);if(an>Math.PI/2)an-=Math.PI;if(an<-Math.PI/2)an+=Math.PI;const M=at(P,c,d);if(halo(q.n,M[0]+Math.sin(an)*12,M[1]-Math.cos(an)*12,an,col,size)){done.add(id);break}}}}
 for(const[n,a,b]of[['Les Carroz 村',46.0271,6.6425],['Les Molliets',46.0176,6.6722],['Flaine 村',46.0035,6.6895],['Tête des Saix',46.0278,6.6915],['Samoëns 1600',46.057,6.705],['Morillon 1100',46.0672,6.67]]){const q=px([a,b]);halo(n,q.x,q.y,0,'#33414d',z<13?13:15)}
}}),lab=new Lab();

/* ---------- 位置 ---------- */
function toLine(p,l,c,last){let best=null;for(let i=1;i<l.length;i++){const ax=(l[i-1][1]-p[1])*KX,ay=(l[i-1][0]-p[0])*KY,dx=(l[i][1]-l[i-1][1])*KX,dy=(l[i][0]-l[i-1][0])*KY,t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/((dx*dx+dy*dy)||1))),d=Math.hypot(ax+t*dx,ay+t*dy),s=c?c[i-1]+t*(c[i]-c[i-1]):0,k=d+(last==null?0:Math.min(30,Math.abs(s-last)*.03));if(!best||k<best.k)best={k,d,s,idx:i,to:[l[i-1][0]+t*(l[i][0]-l[i-1][0]),l[i-1][1]+t*(l[i][1]-l[i-1][1])]}}return best}
/* 路线有几处重叠：先认当前这一步，再认下一步，跳到别的步骤要连续两次定位都支持 */
function match(p,acc){const R=Math.max(45,Math.min(90,acc*1.3)),c=st.cur;let a=[],any=null;for(const s of D.steps){const q=toLine(p,s.p,s.c,track&&track.i===s.i?track.s:null);q.i=s.i;if(!any||q.d<any.d)any=q;if(q.d>R)continue;q.cost=q.d+(c==null?s.i*.5:s.i===c?0:s.i===c+1?10:s.i>c?40+s.i-c:60+c-s.i);a.push(q)}
 if(!a.length){pend=null;track=null;off=any;return}off=null;a.sort((x,y)=>x.cost-y.cost);let b=a[0];
 if(c!=null&&b.i!==c&&b.i!==c+1&&pend!==b.i){pend=b.i;const same=a.find(q=>q.i===c);if(same)b=same;else{track=null;off=any;return}}else pend=null;
 if(b.i!==st.cur){const was=st.cur;st.cur=b.i;if(view===was||was==null||follow)view=b.i}track=b;save()}
function near(p){let b=null;for(const r of D.runs)if(r.n&&r.k!=='c')for(const l of r.p){const q=toLine(p,l);if(!b||q.d<b.d)b={...q,r}}return b}
const cardH=()=>map.getSize().x<760?$('dock').offsetHeight:20;
const look=(p,z)=>map.setView(map.unproject(map.project(p,z).add([0,(cardH()-$('top').offsetHeight)/2]),z),z,{animate:true});
function setPos(p,o={}){const first=!pos;pos={p,acc:o.acc||0,t:Date.now(),alt:o.alt,live:!!o.live};
 if(p[0]<45.96||p[0]>46.1||p[1]<6.6||p[1]>6.82){track=null;off={far:1};card();if(first&&!o.live)toast('这个位置不在图的范围里');return}
 if(me)me.setLatLng(p);else me=L.marker(p,{icon:L.divIcon({className:'me',iconSize:[26,26],html:'<i hidden></i><b></b>'}),zIndexOffset:2000,interactive:false}).addTo(map);
 const el=me.getElement(),h=el.querySelector('i'),go=o.speed>1.2&&o.head!=null&&!isNaN(o.head);h.hidden=!go;if(go)h.style.transform=`rotate(${o.head}deg)`;el.classList.remove('old');
 if(accC){accC.remove();accC=null}if(o.acc>20)accC=L.circle(p,{radius:o.acc,color:'#0a6cff',weight:1,fillOpacity:.1,interactive:false}).addTo(map);
 if(o.acc>150){track=null;off={bad:1}}else match(p,o.acc||10);card();if(follow)look(p,first?Math.max(map.getZoom(),15.5):map.getZoom());else lab.draw()}
let failT=0,got=false;
function start(){if(watch!==null)navigator.geolocation.clearWatch(watch);watch=navigator.geolocation.watchPosition(r=>{const c=r.coords;got=true;failT=0;$('loc').querySelector('span').textContent='回到我的位置';$('loc').setAttribute('aria-pressed',true);setPos([c.latitude,c.longitude],{acc:c.accuracy,alt:c.altitude,head:c.heading,speed:c.speed,live:true})},
 e=>{if(e.code===1){stop();sheet('<h1>手机没有允许定位</h1><p>到 iPhone 的“设置 → 隐私与安全性 → 定位服务 → Safari 网站”，选“使用 App 期间”，并打开“精确位置”，再回来点一次“我在哪”。</p>'+pasteHTML());paste()}else{failT=1;card()}},{enableHighAccuracy:true,maximumAge:2000,timeout:20000})}
function stop(){if(watch!==null)navigator.geolocation.clearWatch(watch);watch=null;got=false;follow=false;track=null;off=null;if(me){me.remove();me=null}if(accC){accC.remove();accC=null}pos=null;$('loc').querySelector('span').textContent='我在哪';$('loc').setAttribute('aria-pressed',false);card();lab.draw()}
$('loc').onclick=()=>{if(!D)return;if(!gpsOK){sheet('<h1>标出我在哪</h1><p>这里读不到手机定位，可以粘贴坐标。</p>'+pasteHTML());return paste()}follow=true;if(watch===null){start();card()}else if(pos){if(st.cur&&track)view=st.cur;card();look(pos.p,Math.max(map.getZoom(),15.5))}};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&watch!==null){start()}});
setInterval(()=>{if(pos&&pos.live&&Date.now()-pos.t>30000&&me){me.getElement().classList.add('old');card()}},10000);
map.on('dragstart',()=>{follow=false});
const pasteHTML=()=>'<ol><li>打开 iPhone 自带的“指南针”，长按最下面的坐标，点“拷贝”。</li><li>回到这里，粘贴到下面。</li></ol><div class="row"><input id="ll" autocomplete="off" placeholder="46.0288, 6.6679" aria-label="粘贴坐标"><button id="ok" class="pri">显示</button></div><p id="er" class="warn" role="alert"></p>';
function parse(s){s=s.normalize('NFKC');const f=x=>parseFloat(x.replace(',','.'));let m,a=[];const re=/(\d{1,3})\s*[°º度]\s*(\d{1,2}(?:[.,]\d+)?)\s*['′’‘分]\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*(?:["″”“秒]|''|′′)?)?/g;while(m=re.exec(s))a.push(+m[1]+f(m[2])/60+(m[3]?f(m[3])/3600:0));
 if(a.length<2){m=s.match(/(\d{1,2}\.\d{3,})\D{1,12}?(\d{1,3}\.\d{3,})/)||s.match(/(\d{1,2},\d{3,})\D{1,6}(\d{1,3},\d{3,})/);a=m?[f(m[1]),f(m[2])]:[]}return a.length<2?null:a[0]>a[1]?[a[0],a[1]]:[a[1],a[0]]}
function paste(){const go=()=>{const p=parse($('ll').value);if(!p)return $('er').textContent='没看懂这个坐标。应该像 46.0288, 6.6679。';close();follow=true;pos=null;pend=null;setPos(p);if(off&&!off.far){match(p,10);card()}follow=false};$('ok').onclick=go;$('ll').onkeydown=e=>{if(e.key==='Enter')go()}}

/* ---------- 卡片 ---------- */
const profs={};function prof(s){if(s.t==='lift')return'';if(!profs[s.i]){const n=s.p.length,lo=Math.min(...s.h),hi=Math.max(...s.h),y=v=>3+(hi-v)/(hi-lo)*30;let g='';for(let i=0;i<n;i+=Math.ceil(n/90))g+=`<stop offset="${(i/(n-1)).toFixed(3)}" stop-color="${slope(s.g[i])}"/>`;const pl=s.h.map((v,i)=>(i/(n-1)*300).toFixed(1)+','+y(v).toFixed(1)).join(' ');profs[s.i]=`<svg viewBox="0 0 300 46" preserveAspectRatio="none" role="img" aria-label="高度和坡度变化"><defs><linearGradient id="pg${s.i}">${g}</linearGradient></defs><polygon points="0,46 ${pl} 300,46" fill="url(#pg${s.i})"/><polyline points="${pl}" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`}
 return`<div class="prof">${profs[s.i]}${track&&track.i===s.i?`<i style="left:${(track.s/s.L*100).toFixed(1)}%"></i>`:''}</div>`}
const meta=s=>`${s.h[0]} → ${s.h[s.h.length-1]} 米，`+(s.t==='lift'?`坐约 ${s.min} 分钟`:`${km(s.len)}，滑约 ${Math.round(s.min)} 分钟`);
function left(){const s=D.steps[track.i-1];let m=s.min*(1-track.s/s.L);for(const q of D.steps.slice(track.i))m+=q.min+(q.t==='lift'?QUEUE:0);return m}
function card(){if(!D)return;const T=D.steps[(view||1)-1];let now='';
 if(watch!==null&&!pos)now=`<p class="now">${failT?'收不到定位信号，到开阔的地方等一下':'正在定位，请允许使用位置'}</p>`;
 else if(pos){const old=pos.live&&Date.now()-pos.t>30000?`，${hm(new Date(pos.t))} 的旧位置`:'';
  if(track){const s=D.steps[track.i-1],n=s.seg&&s.seg.find(q=>track.idx>=q.a&&track.idx<=q.b),alt=Math.round(s.h[track.idx]);
   now=`<p class="now">你在第 ${s.i} 步${n?'，'+esc(n.n):''}${old}</p><p class="m">这一步还剩 ${km(s.L-track.s)}，海拔约 ${alt} 米。现在这样走，约 ${hm(new Date(Date.now()+left()*6e4))} 回到村里</p>`}
  else if(off&&off.far)now='<p class="now">你不在这张图的范围里</p>';else if(off&&off.bad)now=`<p class="now">定位还不准，误差约 ${Math.round(pos.acc)} 米</p>`;
  else if(off&&off.to){const r=near(pos.p);now=`<p class="now warn">不在路线上${old}</p><p class="m">路线在${dir(pos.p,off.to)}边，直线 ${km(off.d)}，最近的是第 ${off.i} 步。${r&&r.d<30?'你在 '+esc(r.r.n)+' '+NAME[r.r.k]+'上。':''}</p>`}}
 $('card').innerHTML=`<div class="head"><button id="pv" aria-label="上一步" ${view<=1?'disabled':''}>‹</button>${view?`<h2><span class="no" style="--c:${T.color}">${T.i}</span><span>${esc(T.title)}</span></h2>`:'<h2>② 去 Flaine 最高点，再滑回来</h2>'}<button id="nx" aria-label="下一步" ${view>=12?'disabled':''}>›</button></div>`
 +now+(view?`${track&&track.i===view?'':`<p class="m">${meta(T)}</p>`}${prof(T)}<p class="note">${esc(TIP[T.i])}</p>`:'<p class="m">12 步，约 2 小时 35 分：坐 6 次缆车，滑约 19.5 公里，不走黑道</p>')
 +`<div class="row">${pos&&view&&st.cur!==view?'<button id="here">我在这一步</button>':''}<button id="ls">全部步骤</button><button id="bf">出发前看</button>${pos?'':'<button id="gd">离线保存</button>'}</div>`;if($('gd'))$('gd').onclick=guide;
 $('pv').onclick=()=>show(view-1);$('nx').onclick=()=>show(view+1);$('ls').onclick=list;$('bf').onclick=before;if($('here'))$('here').onclick=()=>{st.cur=view;pend=null;track=null;save();match(pos.p,pos.acc||10);if(!track){st.cur=null;toast('你的位置离这一步太远')}card()}}
function show(i){view=i;follow=false;const s=D.steps[i-1];if(!inPart(s)){st.part='all';drawRoute()}if(st.mode!=='my')st.mode='my';save();close();card();put();fit(s.p)}
function fit(p){map.fitBounds(L.latLngBounds(p),{paddingTopLeft:[map.getSize().x<760?30:440,$('top').offsetHeight+30],paddingBottomRight:[30,cardH()+10],maxZoom:16})}
const fitAll=()=>fit(D.steps.filter(inPart).flatMap(s=>s.p));
function sheet(h){$('sheet').innerHTML='<button id="x" aria-label="关闭">×</button>'+h;$('sheet').hidden=false;$('sheet').scrollTop=0;$('x').onclick=close}
function close(){$('sheet').hidden=true;if(sel){sel.remove();sel=null}}
function info(r){const l=!!r.t;sheet(`<h1>${esc(r.n||(l?r.t:'没有名字的'+NAME[r.k]))}</h1><p>${l?r.t:NAME[r.k]}，${r.top} 到 ${r.bot} 米，长 ${km(r.len)}${l&&r.min?'，坐约 '+Math.round(r.min)+' 分钟':''}</p><p class="m">开没开以现场牌子为准。</p>`);sel=L.polyline(r.p,{pane:'halo',renderer:rend.halo,color:'#00a9c9',weight:20,opacity:.75,interactive:false}).addTo(map)}
function list(){sheet('<h1>12 个步骤</h1><p class="m">时间按 9:00 出发、每次排队 6 分钟估算。</p><div class="list">'+D.steps.map(s=>`<button data-i="${s.i}" ${track&&st.cur===s.i?'aria-current="step"':''}><span class="no" style="--c:${s.color}">${s.i}</span><b>${esc(s.title)}</b><time>${clock(s.at)}</time><small>${meta(s)}</small></button>`).join('')+'</div>');for(const b of $('sheet').querySelectorAll('[data-i]'))b.onclick=()=>show(+b.dataset.i)}
function before(){sheet(`<h1>出发前看一眼</h1><p><b>票：</b>要 Grand Massif 全区票，Villages 票不够。成人 4 小时 56.70 欧，8 到 14 岁 45.40 欧，以售票处为准。4 小时从第一次过闸机开始算。</p><p><b>开没开：</b>风大时缆车会停，出发前看 <a href="https://www.grand-massif.com/en/information-on-trail-openings/">官方开放情况</a>。</p><p><b>时间卡点：</b>10:20 还没坐上 Vernant 吊椅（第 5 步），就别下 Flaine，到顶后直接走第 10、11、12 步回村。</p><p><b>别误点：</b>Grands Vans 吊椅预报 15:45 停，回 Les Carroz 的连接 16:00 关。</p><p><b>急救：</b>Flaine <a href="tel:+33450908058">04 50 90 80 58</a>，Les Carroz <a href="tel:+33450900042">04 50 90 00 42</a>，或 <a href="tel:112">112</a></p>
 <h3>怎么看图</h3><p>我的路线：外圈是绿、蓝、红道，中间的颜色是坡度。黑线是要坐的缆车，圆点上车，三角下车。</p><div class="ramp" style="background:linear-gradient(90deg,${RAMP.map(([a,c])=>`#${c} ${a*100}%`).join()})"></div><div class="ends"><span>平</span><span>22%</span><span>45% 以上</span></div>
 <h3>定位和离线</h3><p>${gpsOK?'定位用手机自己的 GPS，位置只留在手机里，不会发出去。锁屏或切到别的 App 时会停，回来自动继续。':'这一版读不到手机定位。'}</p><p>${offline||(gpsOK?'地图还没有存完，请在有网时多开一会儿。':'关掉再开需要网络。')}</p>${watch!==null?'<div class="row"><button id="off">停止定位，省电</button></div>':''}
 <p class="m">坡度和海拔按公开地形数据估算，路线没有实地核对。这不是官方雪道图，开没开、往哪边走以现场牌子为准。雪道和缆车：© OpenStreetMap 贡献者（ODbL），经 Overture Maps。高程：AWS Terrain Tiles。</p>`);if($('off'))$('off').onclick=()=>{stop();close()}}
const app=navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
const saved=()=>offline?(app?'<b>✓ 地图已存好，没网也能打开。</b>':'<b>✓ Safari 里已经存好。</b>主屏幕图标还要做第 4 步。'):'还在存，请连着网等一会儿。一直不变就关掉重新打开。';
function guide(){sheet(app?`<h1>离线保存</h1><p>你现在是从主屏幕图标打开的，这样是对的。</p><p id="sv">${saved()}</p><h3>试一次</h3><ol><li>点“我在哪”，允许定位。</li><li>打开飞行模式，关掉 Wi-Fi，再把这个 App 从后台划掉。</li><li>重新点图标。能看到地图和蓝点，就可以上山了。</li></ol><p class="m">请不要删掉图标，删了就要重新存。</p>`
 :`<h1>在 iPhone 上离线保存</h1><p>出门前连着 Wi-Fi 做一次，约 2 分钟。</p><ol class="steps"><li><b>用 Safari 打开这个网页。</b>如果是在别的 App 里打开的，先复制网址，再贴到 Safari。</li><li><b>点“分享”按钮</b>（方框加向上箭头）。看不到的话，先点右下角的“⋯”，里面有“共享”或“分享”。</li><li><b>往下滑，点“添加到主屏幕”</b>。如果有“作为网页 App 打开”，让它开着，再点“添加”。</li><li><b>还连着网时，从主屏幕点新图标打开</b>，再输一次密码。图标和 Safari 是分开存的，所以这一步不能省。</li><li><b>等到出现“地图已存好”</b>，再点“我在哪”，允许定位。</li><li><b>试一次没网：</b>打开飞行模式，关掉 Wi-Fi，重新点图标。能看到地图和蓝点，就可以上山了。</li></ol><p id="sv">${saved()}</p><p class="m">定位用手机自己的 GPS，不需要网络。没网时第一次定位可能要等一两分钟，站在开阔的地方会快一些。</p>`)}
function toast(t){const d=document.createElement('div');d.className='toast';d.setAttribute('role','status');d.textContent=t;document.body.append(d);setTimeout(()=>d.remove(),3500)}

$('chips').innerHTML=[['g','绿道'],['b','蓝道'],['r','红道'],['k','黑道'],['lift','缆车'],['mine','我的路线']].map(([k,t])=>`<button data-k="${k}" style="--c:${k==='mine'?'#a35c00':k==='lift'?'#3b2a55':COL[k]}">${t}</button>`).join('');
$('chips').onclick=e=>{const k=e.target.dataset.k;if(!k||!D)return;st.on=st.on.includes(k)?st.on.filter(q=>q!==k):[...st.on,k];save();put()};
$('mode').onclick=e=>{const m=e.target.dataset.m;if(!m||!D)return;st.mode=m;close();save();put()};
$('part').onclick=e=>{const p=e.target.dataset.p;if(!p||!D)return;st.part=p;view=p==='all'?0:p==='go'?1:8;follow=false;save();drawRoute();put();card();fitAll()};
document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});map.on('click',()=>close());map.on('zoomend',widths);

/* 路线数据是加密的：输对一次后，手机记住钥匙，没网也能进 */
const KEYS=KEY+'-k',b64=u=>btoa(String.fromCharCode(...new Uint8Array(u))),un=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0));
const run=d=>{D=d;$('lock').hidden=true;prep();build();map.setView([46.012,6.685],13);drawRoute();lab.addTo(map);put();card();fitAll();if(!app&&!st.guided){st.guided=1;save();guide()}};
const open=async(key,buf)=>JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:buf.slice(16,28)},key,buf.slice(28))));
const derive=async(w,buf)=>crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:buf.slice(0,16),iterations:250000},await crypto.subtle.importKey('raw',new TextEncoder().encode(w),'PBKDF2',false,['deriveKey']),{name:'AES-GCM',length:256},true,['decrypt']);
fetch('data.bin').then(r=>{if(!r.ok)throw 0;return r.arrayBuffer()}).then(async buf=>{
 let k=null;try{k=localStorage.getItem(KEYS)}catch{}
 if(k)try{return run(await open(await crypto.subtle.importKey('raw',un(k),'AES-GCM',false,['decrypt']),buf))}catch{}
 $('lock').hidden=false;$('lock').onsubmit=async e=>{e.preventDefault();$('le').textContent='';let d,key;try{key=await derive($('pw').value.trim().toUpperCase(),buf);d=await open(key,buf)}catch{$('le').textContent='密码不对，再试一次。';$('pw').select();return}
  try{localStorage.setItem(KEYS,b64(await crypto.subtle.exportKey('raw',key)))}catch{}$('pw').blur();run(d)}
}).catch(()=>{$('card').innerHTML='<p>地图没有加载出来，请在有网的地方重新打开。</p>'});

/* 没网也能打开：把整张图存到手机 */
if('serviceWorker'in navigator&&location.protocol.startsWith('http')&&window.top===window){navigator.serviceWorker.register('sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{offline='整张地图已经存到手机，没网也能打开。';if($('sv'))$('sv').innerHTML=saved();if(!st.told){st.told=1;save();toast('地图已存好，没网也能打开')}navigator.storage&&navigator.storage.persist&&navigator.storage.persist().catch(()=>{})}).catch(()=>{})}
}
