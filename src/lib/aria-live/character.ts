/**
 * ARIA-LIVE-1 — Aria herself: a furry shopkeeper drawn live in 3D, who stands on whatever the page gives her to stand on.
 * One world unit is one pixel, so where she is in 3D is where she is on the page. She has weight (jumps, throws, landings
 * press the card), her fur and ears lag behind her, and she does nothing to the shop by herself: the screens tell her what to act out.
 * Browser only. Used by the Today screen, the dashboard and Canopy.
 */
import * as T from 'three'
import { readMotionPref } from '@/lib/ui/motion-pref'
const cl=(v:number,a=0,b=1)=>Math.max(a,Math.min(b,v)),mix=(a:number,b:number,t:number)=>a+(b-a)*t,ez=(t:number)=>t<.5?4*t*t*t:1-(-2*t+2)**3/2
export interface AriaOptions{
 /** She is drawn over this, and every place is measured from its top left corner. */
 stage:HTMLElement
 /** What she can stand on, now. data-p="floor" stands inside at the bottom; data-p="nav" and data-p="sheet" do not press down when she lands. */
 ledges:()=>HTMLElement[]
 usable?:(el:HTMLElement,r:{l:number;t:number;w:number;h:number;b:number},s:{W:number;H:number})=>boolean
 /** Where she goes back to. */
 home:()=>HTMLElement
 /** Pixels per unit: she is about 2.5 units tall. */
 size:()=>number
 start?:{x:number;y:number}
 /** Tapped. Return true when the page answered it itself. */
 onPoke?:()=>boolean
 onLost?:()=>void
 icons?:boolean
 /** Draw only a box around her, for a page as big as the screen. */
 window?:{w:number;h:number}
 /** Fewer frames while she stands still. */
 calm?:boolean
 /** On her own she stays on the ledge she is on. */
 stay?:boolean
 keepDetail?:boolean
}
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { Cast } from './cast'
import { APRONS, CHARACTERS, DRESS_EVENT, DRESS_KEY, FURS, isCast, readDress, type Dress, type Who } from './dress'
export * from './dress'
export type Eyes='open'|'happy'|'sleep'|'wow'|'sad'|'keen';
export type Prop='clipboard'|'box'|'cup'|'lens'|'lantern'|'parcel'
export const can3D=()=>{try{const c=document.createElement('canvas'),g=c.getContext('webgl2');const ok=!!g;g?.getExtension('WEBGL_lose_context')?.loseContext();return ok}catch{return false}}
export function createAria(o:AriaOptions){
const stage=o.stage,still=matchMedia('(prefers-reduced-motion:reduce)').matches||readMotionPref()
let W=stage.clientWidth,H=stage.clientHeight,now=0
const make=(tag:string,cls:string)=>{const e=document.createElement(tag);e.className=cls;stage.append(e);return e}
const gl=make('canvas','al-gl') as HTMLCanvasElement,hit=make('div','al-hit'),bub=make('div','al-bub');gl.setAttribute('aria-hidden','true');hit.setAttribute('aria-hidden','true');bub.setAttribute('role','status')
const rect=(el:Element)=>{const a=stage.getBoundingClientRect(),r=el.getBoundingClientRect();return{l:r.left-a.left,t:r.top-a.top,w:r.width,h:r.height,b:r.bottom-a.top}}
/* ---------- sound: off until asked for ---------- */
let ac:AudioContext|null=null,sound=false
function beep(a:number,b:number,d=.1,g=.08,type:OscillatorType='sine'){if(!sound||!ac)return;const s=ac.createOscillator(),v=ac.createGain(),t=ac.currentTime;s.type=type;s.frequency.setValueAtTime(a,t);s.frequency.exponentialRampToValueAtTime(b,t+d);v.gain.setValueAtTime(g,t);v.gain.exponentialRampToValueAtTime(.001,t+d);s.connect(v).connect(ac.destination);s.start();s.stop(t+d)}
const chirp=()=>{beep(620+Math.random()*200,980,.08);setTimeout(()=>beep(820,1240,.09),80)}
/* ---------- 3D stage: one world unit is one pixel ---------- */
const R=new T.WebGLRenderer({canvas:gl,alpha:true,antialias:true});R.toneMapping=T.NoToneMapping;let dpr=Math.min(devicePixelRatio||1,2);
const scene=new T.Scene(),cam=new T.OrthographicCamera(0,W,0,-H,-2000,2000);
scene.add(new T.HemisphereLight('#ffffff','#e8b98a',2));const key=new T.DirectionalLight('#fff4de',2.6);key.position.set(-1,2,2.4);scene.add(key);
const std=(c:string,o:T.MeshStandardMaterialParameters={})=>new T.MeshStandardMaterial({color:c,roughness:.55,...o}),M=(g:T.BufferGeometry,m:T.Material,p?:T.Object3D)=>{const x=new T.Mesh(g,m);p?.add(x);return x},SP=(r:number,a=24,b=18)=>new T.SphereGeometry(r,a,b);
const tex=(w:number,h:number,f:(g:CanvasRenderingContext2D,w:number,h:number)=>void)=>{const c=document.createElement('canvas');c.width=w;c.height=h;f(c.getContext('2d')!,w,h);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t};
/* fur: the same skin drawn in many layers, each layer keeping only the hairs that reach it */
const U={force:{value:new T.Vector3()},sc:{value:46}};
const FV=`attribute float sh;uniform float len,sc,ap;uniform vec3 force;varying vec3 vP,vN;varying float vS;void main(){vP=position;vS=sh;float m=1.;if(ap>.5&&position.z>.25&&position.y<-.12)m=mix(1.,.3,smoothstep(.92,.7,abs(position.x)));vec3 p=position+normal*len*m*sh;vec4 w=modelMatrix*vec4(p,1.);w.xyz+=(force+vec3(0.,-.35,0.))*sh*sh*len*sc;vN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}`;
const FF=`precision highp float;uniform vec3 root,tip;uniform float ap,fq,sm;varying vec3 vP,vN;varying float vS;
float h1(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
void main(){vec3 q=vP*fq+vec3(sin(vP.y*9.+vP.z*4.),sin(vP.x*8.),sin(vP.y*7.+vP.x*5.))*vS*.9;vec3 c=floor(q),f=fract(q)-.5;float h=h1(c);f+=(vec3(h,h1(c+7.),h1(c+13.))-.5)*.35;float d=length(f);
if(sm<.5&&vS>.03&&(h<vS*.88||d>mix(.68,.2,vS)))discard;
vec3 b=sm>.5?mix(root,tip,.72):mix(root,tip,pow(vS,.7)*.85+h*.15);float mk=sm>1.5?0.:1.;
if(ap>.5){float mz=smoothstep(.62,.2,length((vP-vec3(0.,.02,.98))*vec3(.85,1.25,1.)));b=mix(b,vec3(1.18,1.08,.94)*mix(.95,1.,vS),mz*(sm>.5?.55:.95)*mk);float ck=smoothstep(.27,.05,length(vP-vec3(sign(vP.x)*.62,.02,.78)));b=mix(b,vec3(1.,.5,.42),ck*.62*mk);}
vec3 n=normalize(vN);float l=dot(n,normalize(vec3(-.45,.75,.6)))*.5+.5;float rim=pow(1.-max(n.z,0.),2.5);
vec3 o=b*mix(vec3(.70,.60,.62),vec3(1.1,1.07,1.02),l)*mix(.74,1.,vS)+rim*vec3(1.,.86,.55)*.32*l;if(sm>.5){o=b*mix(vec3(.62,.60,.68),vec3(1.08,1.06,1.02),l)+rim*.22*l+pow(max(dot(reflect(-normalize(vec3(-.45,.75,.6)),n),vec3(0.,0.,1.)),0.),26.)*.55;}gl_FragColor=vec4(o,1.);}`;

const full=new Map<T.Object3D,[count:number,len:number]>();
interface FurOpts{ap?:number;fq?:number;root?:number[];tip?:number[];to?:T.Object3D}
const furs:T.Mesh<T.InstancedBufferGeometry>[]=[];const rgb=(v:number[])=>new T.Color().setRGB(v[0],v[1],v[2]);
function fur(geo:T.BufferGeometry,layers:number,len:number,o:FurOpts={}){const g=new T.InstancedBufferGeometry();g.index=geo.index;g.setAttribute('position',geo.attributes.position);g.setAttribute('normal',geo.attributes.normal);g.setAttribute('sh',new T.InstancedBufferAttribute(Float32Array.from({length:layers},(_,i)=>i/(layers-1)),1));g.instanceCount=layers;
 const m=M(g,new T.ShaderMaterial({vertexShader:FV,fragmentShader:FF,uniforms:{...U,len:{value:len},ap:{value:o.ap||0},sm:{value:0},fq:{value:o.fq||25},root:{value:rgb(o.root||[.95,.60,.29])},tip:{value:rgb(o.tip||[1,.90,.66])}}}),o.to);m.frustumCulled=false;full.set(m,[layers,len]);furs.push(m as unknown as T.Mesh<T.InstancedBufferGeometry>);return m}
const shape=(x:number,y:number,z:number):[number,number,number]=>{const k=1-.13*y;return[x*k,y*1.07,z*k*.96]};
const bend=(g:T.BufferGeometry)=>{const p=g.attributes.position;for(let i=0;i<p.count;i++)p.setXYZ(i,...shape(p.getX(i),p.getY(i),p.getZ(i)));g.computeVertexNormals();return g};
/* ---------- Aria ---------- */
const root=new T.Group(),bod=new T.Group();scene.add(root);root.add(bod);
{const s=SP(1,56,42),p=s.attributes.position,n=s.attributes.normal;for(let i=0;i<p.count;i++)p.setXYZ(i,...shape(p.getX(i),p.getY(i),p.getZ(i)));fur(s,30,.21,{ap:1,to:bod})}
const cloth=std('#2f6b50',{side:T.DoubleSide,roughness:.85}),pocket=std('#3f8767',{side:T.DoubleSide,roughness:.85}),strap=std('#2f6b50');
const patch=(r:number,w:number,a:number,b:number)=>bend(new T.SphereGeometry(r,30,14,Math.PI/2-w,w*2,a,b-a));
M(patch(1.12,.78,1.76,2.62),cloth,bod);M(patch(1.125,.80,1.73,1.81),std('#f1d9ae',{side:T.DoubleSide}),bod);M(patch(1.16,.36,1.98,2.3),pocket,bod);M(patch(1.165,.37,1.95,2.01),std('#f1d9ae',{side:T.DoubleSide}),bod);
for(const s of[-1,1]){const pts:T.Vector3[]=[];for(let i=0;i<=12;i++){const a=1.76-i*.13,w=s*(.74+.03*i);pts.push(new T.Vector3(...shape(Math.sin(w)*Math.sin(a)*1.13,Math.cos(a)*1.13,Math.cos(w)*Math.sin(a)*1.13)))}M(new T.TubeGeometry(new T.CatmullRomCurve3(pts.slice(0,1).concat(pts.slice(1,4))),10,.035,6),strap,bod)}
const dark={root:[.86,.47,.22],tip:[1,.74,.45]};
const limb=(x:number,y:number,z:number,sx:number,sy:number,sz:number,oy:number,layers:number,len:number,o:FurOpts={})=>{const g=new T.Group();g.position.set(x,y,z);bod.add(g);const geo=SP(1,22,18);geo.scale(sx,sy,sz);geo.translate(0,oy,0);geo.computeVertexNormals();fur(geo,layers,len,{to:g,...o});return g};
const aL=limb(-1.04,-.12,.32,.19,.44,.19,-.36,14,.1,dark),aR=limb(1.04,-.12,.32,.19,.44,.19,-.36,14,.1,dark),eL=limb(-.55,.86,0,.23,.52,.14,.42,16,.11,dark),eR=limb(.55,.86,0,.23,.52,.14,.42,16,.11,dark);
const fL=limb(-.42,-1.02,.2,.29,.2,.42,-.05,12,.08,dark),fR=limb(.42,-1.02,.2,.29,.2,.42,-.05,12,.08,dark);
const face=new T.Group();bod.add(face);const blk=new T.MeshPhysicalMaterial({color:'#24120a',roughness:.12,clearcoat:1}),wht=new T.MeshBasicMaterial({color:'#fff'}),line=std('#4a2412');
const eyes=[-1,1].map(s=>{const g=new T.Group();g.position.set(s*.35,.3,1.0);face.add(g);const o=new T.Group();g.add(o);M(SP(.165),blk,o).scale.set(1,1.18,.7);const h=M(SP(.055),wht,o);h.position.set(-.05,.075,.12);const h2=M(SP(.026),wht,o);h2.position.set(.06,-.06,.13);const c=M(new T.TorusGeometry(.13,.035,8,20,Math.PI),line,g);c.position.set(0,-.03,.1);return{g,o,c}});
const nose=M(SP(.075),line,face);nose.scale.set(1.25,.8,.8);nose.position.set(0,.1,1.2);
const smile=M(new T.TorusGeometry(.1,.026,8,20,Math.PI),line,face);smile.rotation.z=Math.PI;smile.position.set(0,-.0,1.18);
const open=new T.Group();open.position.set(0,-.07,1.13);face.add(open);M(SP(.13),std('#5a1420'),open).scale.set(1,.95,.55);const tg=M(SP(.085),std('#f2766f'),open);tg.scale.set(1,.7,.6);tg.position.set(0,-.05,.05);
for(const x of[-.62,.62]){const b=M(new T.CylinderGeometry(.075,.075,.05,18),std('#e9c27a',{roughness:.25,metalness:.3}),bod);b.position.set(...shape(Math.sin(x)*.98*1.15,-.23,Math.cos(x)*.98*1.15));b.rotation.set(1.45,0,-x*.9)}
/* eyes with colour in them, and eyebrows: most of what she feels is said here */
const irisT=tex(64,64,g=>{const r=g.createRadialGradient(32,40,4,32,32,31);r.addColorStop(0,'#d98a3a');r.addColorStop(.55,'#8a4a1c');r.addColorStop(1,'#2a130a');g.fillStyle=r;g.beginPath();g.arc(32,32,31,0,7);g.fill();g.fillStyle='#160a05';g.beginPath();g.arc(32,31,14,0,7);g.fill()});
const irisM=new T.MeshBasicMaterial({map:irisT,transparent:true});for(const e of eyes){e.g.scale.setScalar(1.12);const i=M(new T.CircleGeometry(.118,28),irisM,e.o);i.position.set(0,.004,.1165);i.scale.y=1.12;for(const h of e.o.children.slice(1,3))h.position.z=.128}
const brows=[-1,1].map(s=>{const m=M(new T.CapsuleGeometry(.036,.17,4,10),line,face);m.position.set(s*.37,.66,.94);m.rotation.set(-.3,s*.3,Math.PI/2);return m});
const frown=M(new T.TorusGeometry(.085,.026,8,20,Math.PI),line,face);frown.position.set(0,-.11,1.17);frown.visible=false;
/* mouths share one place, so a character can move or widen them together */
const mouthAt=new T.Group(),mouths:T.Object3D[]=[smile,open,frown].map(m=>{const g=new T.Group();g.add(m);mouthAt.add(g);return g});face.add(mouthAt);let lean:number|null=null;let bR=0,bT=.08;
const BROW:Record<Eyes,[number,number]>={open:[0,-.1],happy:[.07,-.14],sleep:[-.03,-.06],wow:[.14,-.04],sad:[.03,.46],keen:[-.04,-.3]};
/* ---------- the other bodies: what each one has that the puppy has not ---------- */
const parts:Record<Who,T.Group[]>={puppy:[eL,eR],cat:[],bear:[],owl:[],frog:[],robot:[],wizard:[],captain:[],chef:[],barista:[],detective:[],astronaut:[]};
const spare=(w:Who,at:T.Object3D=bod)=>{const g=new T.Group();at.add(g);parts[w].push(g);return g};
const cone=(r:number,h:number)=>{const g=new T.ConeGeometry(r,h,20,10);const p=g.attributes.position;for(let i=0;i<p.count;i++)p.setZ(i,p.getZ(i)*.55);g.computeVertexNormals();return g};
const pink=std('#f0a2a0',{roughness:.8}),orange=std('#f0a033',{roughness:.4});
for(const x of[-1,1]){
 const c=spare('cat');c.position.set(x*.56,1.0,0);c.rotation.z=-x*.34;fur(cone(.36,.62),16,.11,{to:c,...dark});const ci=M(cone(.2,.38),pink,c);ci.position.set(0,-.02,.17);
 const b=spare('bear');b.position.set(x*.66,.96,-.02);const bg=SP(.3,22,18);bg.scale(1,1,.6);bg.computeVertexNormals();fur(bg,16,.11,{to:b,...dark});const bi=M(SP(.17),pink,b);bi.scale.z=.4;bi.position.z=.23;
 const o=spare('owl');o.position.set(x*.6,1.02,.12);o.rotation.set(.1,0,-x*.75);fur(cone(.2,.62),14,.1,{to:o,...dark});
 const f=spare('frog');f.position.set(x*.44,.88,.42);const fg=SP(.36,24,20);fur(fg,2,0,{to:f});
 const w=spare('cat',face);for(let i=0;i<3;i++){const h=M(new T.CapsuleGeometry(.011,.42,3,6),wht,w);h.position.set(x*.62,.02-i*.09,1.02);h.rotation.set(0,-x*.6,Math.PI/2+x*(i-1)*.2)}
 const e=spare('robot');e.position.set(x*1.02,.32,0);const pad=M(new T.CylinderGeometry(.27,.27,.2,28),cloth,e);pad.rotation.z=Math.PI/2;const cap=M(new T.CylinderGeometry(.16,.16,.24,24),std('#e9c27a',{roughness:.25,metalness:.3}),e);cap.rotation.z=Math.PI/2;
 const ring=spare('owl',face);const rg=M(new T.CircleGeometry(.31,30),std('#fff2d8',{roughness:1}),ring);rg.position.set(x*.36,.3,1.03);rg.rotation.y=x*.12}
{const m=spare('bear',face),g=SP(.36,26,20);g.scale(1.1,.78,.62);g.translate(0,-.02,1.0);g.computeVertexNormals();fur(g,10,.05,{to:m,root:[.93,.76,.56],tip:[1,.92,.78]})}
{const k=spare('owl',face),b=M(new T.ConeGeometry(.13,.3,18),orange,k);b.scale.z=.8;b.position.set(0,.04,1.24);b.rotation.x=2.5}
{const t=spare('cat'),c=new T.CatmullRomCurve3([[0,-.75,-.8],[.5,-.7,-1.1],[1.05,-.35,-.95],[1.2,.25,-.75],[1.02,.6,-.7]].map(([x,y,z])=>new T.Vector3(x,y,z)));fur(new T.TubeGeometry(c,26,.13,12),14,.1,{to:t,...dark})}
{const g=spare('robot');M(bend(new T.SphereGeometry(1.03,40,20,Math.PI/2-.82,1.64,.93,.72)),new T.MeshPhysicalMaterial({color:'#0e1f1a',roughness:.12,clearcoat:1,side:T.DoubleSide}),g);const a=M(new T.CylinderGeometry(.035,.035,.34,10),std('#8fa3ab',{roughness:.3}),g);a.position.y=1.2;M(SP(.12),new T.MeshBasicMaterial({color:'#ffd27a'}),g).position.y=1.42}
let who:Who='puppy',eyeY=.3,human:Cast|null=null,wanted:Who='puppy',talkTill=0;
/* ---------- in her paws ---------- */
const hand=new T.Group();hand.position.set(0,-.42,1.42);bod.add(hand);let holding:Prop|null=null,held=0;const things:Partial<Record<Prop,T.Group>>={};
const card='#d9a566',build:Record<Prop,(g:T.Group)=>void>={
 clipboard:g=>{M(new T.BoxGeometry(.8,.98,.06),std('#b9793f'),g);const p=M(new T.PlaneGeometry(.68,.8),std('#fff',{map:tex(96,112,c=>{c.fillStyle='#fffdf6';c.fillRect(0,0,96,112);for(let i=0;i<4;i++){c.fillStyle=i<2?'#3b9a6b':'#d5ddd8';c.fillRect(10,16+i*24,14,14);c.fillStyle='#9fb0a7';c.fillRect(32,20+i*24,[50,42,54,36][i],6)}})}),g);p.position.set(0,-.05,.035);M(new T.BoxGeometry(.32,.12,.1),std('#8fa3ab',{roughness:.3}),g).position.set(0,.47,.04);g.rotation.x=-.35},
 box:g=>{const m=std(card,{side:T.DoubleSide}),d=std('#8a5f31',{side:T.DoubleSide});M(new T.BoxGeometry(1.02,.5,.6),m,g);const i=M(new T.PlaneGeometry(.94,.52),d,g);i.rotation.x=-Math.PI/2;i.position.y=.252;for(const s of[-1,1]){const f=M(new T.PlaneGeometry(.34,.6),m,g);f.position.set(s*.64,.3,0);f.rotation.set(-Math.PI/2,s*.5,0)}const f=M(new T.PlaneGeometry(1.02,.26),m,g);f.position.set(0,.2,.4);f.rotation.x=-.9;g.rotation.x=.22},
 cup:g=>{M(new T.CylinderGeometry(.24,.18,.58,24),std('#fffaf0'),g);M(new T.CylinderGeometry(.232,.2,.28,24),cloth,g).position.y=-.01;M(new T.CylinderGeometry(.25,.265,.09,24),std('#3a2a20',{roughness:.3}),g).position.y=.32;g.rotation.x=.12},
 lens:g=>{M(new T.TorusGeometry(.32,.055,10,30),std('#e0a63a',{roughness:.25,metalness:.4}),g).position.y=.26;const l=M(new T.CircleGeometry(.3,30),new T.MeshBasicMaterial({color:'#cfeaf5',transparent:true,opacity:.45}),g);l.position.y=.26;const h=M(new T.CapsuleGeometry(.05,.34,4,10),std('#6b4022'),g);h.position.y=-.3;g.rotation.z=-.35},
 lantern:g=>{for(const y of[-.32,.32])M(new T.CylinderGeometry(.24,.27,.09,20),std('#3d4245',{roughness:.35}),g).position.y=y;for(let i=0;i<4;i++){const a=i*Math.PI/2+.78,b=M(new T.CylinderGeometry(.02,.02,.6,6),std('#3d4245'),g);b.position.set(Math.cos(a)*.22,0,Math.sin(a)*.22)}M(SP(.15),new T.MeshBasicMaterial({color:'#ffe29a'}),g);const h=M(new T.PlaneGeometry(1.7,1.7),new T.MeshBasicMaterial({map:glowT,transparent:true,depthWrite:false,blending:T.AdditiveBlending}),g);h.position.z=.3;const t=M(new T.TorusGeometry(.17,.022,8,20,Math.PI),std('#3d4245'),g);t.position.y=.37},
 parcel:g=>{M(new T.BoxGeometry(.78,.6,.6),std('#f6e6c9'),g);const r=std('#c9403f');M(new T.BoxGeometry(.13,.62,.62),r,g);M(new T.BoxGeometry(.8,.13,.62),r,g);for(const s of[-1,1]){const b=M(new T.TorusGeometry(.12,.045,8,18),r,g);b.position.set(s*.12,.4,0);b.rotation.z=s*.5}g.rotation.set(.25,-.35,0)}};
const glowT=tex(64,64,g=>{const r=g.createRadialGradient(32,32,0,32,32,32);r.addColorStop(0,'rgba(255,205,110,.4)');r.addColorStop(1,'rgba(255,205,110,0)');g.fillStyle=r;g.fillRect(0,0,64,64)});
/** Something to carry, or nothing. It goes away by itself while her arms are up or she is in the air. */
function hold_(p:Prop|null){if(p===holding)return;for(const k in things)things[k as Prop]!.visible=false;holding=p;if(p){let g=things[p];if(!g){g=things[p]=new T.Group();build[p](g);hand.add(g)}g.visible=true;held=0}}
/* ---------- dressed ---------- */
const head_=new T.Group();head_.position.set(0,.93,-.02);bod.add(head_);const FINISH:Partial<Record<Who,number>>={frog:1,robot:2};
function dismiss(){if(!human)return;root.remove(human.root);bod.add(hand);hand.position.set(0,-.42,1.42);hand.scale.setScalar(1);human.free();human=null}
/** People are fetched the first time somebody picks one. Until they arrive, and if they never do, whoever was here stays. */
function wear(d:Dress){wanted=d.who;if(isCast(d.who)){if(human?.id===d.who)return;const id=d.who;bod.visible=!!first&&!human?false:bod.visible;sky??=(()=>{const g=new T.PMREMGenerator(R),e=new RoomEnvironment(),t=g.fromScene(e,.04).texture;g.dispose();return t})();void import('./cast').then(m=>m.loadCast(id,sky)).then(p=>{if(dead||wanted!==id)return p.free();dismiss();human=p;who=id;root.add(p.root);p.grip.add(hand);hand.position.set(0,0,0);bod.visible=false;first=false}).catch(()=>{if(!human&&wanted===id){bod.visible=true;first=false;dressUp({...d,who:'puppy'})}});return}
 dismiss();first=false;bod.visible=true;dressUp(d)}
let first=true,sky:T.Texture|null=null;
function dressUp(d:Dress){who=d.who;const fin=FINISH[who]??0,f=FURS[d.fur],main=new Set<T.Object3D>([furs[0],...parts.frog.map(g=>g.children[0])]);
 for(const k in parts)for(const g of parts[k as Who])g.visible=k===who;
 const up=who==='frog';eyeY=up?.96:who==='robot'?.24:.3;eyes.forEach((e,i)=>e.g.position.set((i?1:-1)*(up?.45:who==='robot'?.32:.35),eyeY,up?.76:1.0));face.position.z=fin===2?-.02:fin?-.08:0;
 const glow=who==='robot';for(const m of[blk,line]){m.emissive.set(glow?'#8ff5cf':'#000');m.emissiveIntensity=glow?1:0}for(const e of eyes)e.o.children.slice(1).forEach(c=>{c.visible=!glow});
 nose.visible=who==='puppy'||who==='cat'||who==='bear';nose.scale.set(who==='cat'?.8:who==='bear'?1.5:1.25,who==='cat'?.6:who==='bear'?1.05:.8,.8);nose.position.set(0,who==='bear'?.17:.1,who==='bear'?1.24:1.2);
 const beak=who==='owl';mouths.forEach(m=>m.scale.setScalar(beak?.001:1));mouthAt.position.set(0,who==='bear'?-.03:up?.12:glow?-.06:0,who==='bear'?.05:0);mouthAt.scale.x=up?2.3:1;
 for(const m of furs){const mine=(main.has(m)||m.parent!.parent===bod&&m.parent!==eL&&m.parent!==eR)&&fin,[n,len]=full.get(m)!,q=(m.material as unknown as T.ShaderMaterial).uniforms;q.sm.value=mine?fin:0;q.len.value=mine?.012:len;m.geometry.instanceCount=mine?1:Math.min(n,lean??n);
  if(parts.bear.some(g=>g.parent===face&&g===m.parent))continue;
  const u=q,b=main.has(m)?0:2;(u.root.value as T.Color).copy(rgb(f[b]));(u.tip.value as T.Color).copy(rgb(f[b+1]))}
 const a=APRONS[d.apron];cloth.color.set(a[0]);strap.color.set(a[0]);pocket.color.set(a[1]);head_.clear();
 if(d.hat==='cap'){const h=M(new T.SphereGeometry(.8,30,14,0,7,0,1.45),cloth,head_);h.scale.set(1,.72,1);h.position.y=-.14;const v=M(new T.CylinderGeometry(.62,.62,.06,30,1,false,-1.25,2.5),cloth,head_);v.position.set(0,-.06,.42);v.scale.z=1.35;v.rotation.x=.16;M(SP(.07),pocket,head_).position.y=.45}
 if(d.hat==='beanie'){const k=std(a[1],{roughness:.95});const h=M(new T.SphereGeometry(.83,30,14,0,7,0,1.5),k,head_);h.position.y=-.08;const rim=M(new T.TorusGeometry(.79,.12,10,36),cloth,head_);rim.rotation.x=Math.PI/2;rim.position.y=-.02;M(SP(.2),std('#fff6e2',{roughness:1}),head_).position.y=.84}
 if(d.hat==='straw'){const k=std('#e9c681',{roughness:.9});const b=M(new T.CylinderGeometry(1.2,1.26,.07,40),k,head_);b.position.y=.02;const t=M(new T.CylinderGeometry(.62,.74,.44,34),k,head_);t.position.y=.26;const w=M(new T.CylinderGeometry(.735,.755,.13,34),cloth,head_);w.position.y=.12;head_.rotation.x=.12}else head_.rotation.x=0}
const blobT=tex(64,64,(g)=>{const r=g.createRadialGradient(32,32,0,32,32,32);r.addColorStop(0,'rgba(30,40,30,.5)');r.addColorStop(1,'rgba(30,40,30,0)');g.fillStyle=r;g.fillRect(0,0,64,64)});
const shadow=M(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:blobT,transparent:true,depthWrite:false}),scene);shadow.position.z=-400;
/* ---------- props ---------- */
const boxOf=(t:string)=>tex(128,128,(g)=>{g.fillStyle='#d9a566';g.fillRect(0,0,128,128);g.fillStyle='#2D5240';g.fillRect(0,38,128,56);g.fillStyle='#fff';g.font='600 34px Outfit,sans-serif';g.textAlign='center';g.fillText(t,64,78)}),topT=tex(64,64,g=>{g.fillStyle='#e8bb80';g.fillRect(0,0,64,64);g.fillStyle='#f6dcae';g.fillRect(25,0,14,64)});
const crate=(n:string)=>{const s=std('#fff',{map:boxOf('× '+n)}),t=std('#fff',{map:topT});return new T.Mesh(new T.BoxGeometry(44,40,44),[s,s,t,t,s,s])};
const carton=()=>{const g=new T.Group(),m=std('#fbf7ee'),l=std('#fff',{map:tex(128,160,c=>{c.fillStyle='#fbf7ee';c.fillRect(0,0,128,160);c.fillStyle='#e0a24e';c.beginPath();c.arc(64,92,46,0,7);c.fill();c.fillStyle='#fff';c.font='700 40px Outfit,sans-serif';c.textAlign='center';c.fillText('OAT',64,106)})});g.add(new T.Mesh(new T.BoxGeometry(34,44,34),[l,l,m,m,l,l]));const r=M(new T.CylinderGeometry(3,24,14,4,1),std('#2f6b50'),g);r.rotation.y=Math.PI/4;r.position.y=29;M(new T.BoxGeometry(34,8,3),std('#2f6b50'),g).position.y=38;g.position.y=-6;const o=new T.Group();o.add(g);o.rotation.set(.3,-.55,0);return o};
const croiss=()=>{const g=new T.Group();for(let i=0;i<9;i++){const a=(i-4)*.36,s=1-Math.abs(i-4)*.17,m=M(SP(1),std(i%2?'#d98a35':'#e9a34d',{roughness:.35}),g);m.scale.set(9,17*s+3,15*s+2);m.position.set(Math.sin(a)*27,Math.cos(a)*24-14,0);m.rotation.z=-a}g.rotation.set(-.35,-.3,.1);return g};
const clock=()=>{const g=new T.Group(),f=M(new T.CylinderGeometry(26,26,12,40),std('#e8623d',{roughness:.3}),g);f.rotation.x=1.571;const w=M(new T.CylinderGeometry(21,21,1,40),std('#fff'),g);w.rotation.x=1.571;w.position.z=7;for(const[a,l]of[[-.9,15],[.9,11]]){const h=M(new T.BoxGeometry(3.4,l,2),std('#17342a'),g);h.position.set(Math.sin(a)*l/2,Math.cos(a)*l/2,9);h.rotation.z=-a}for(const s of[-1,1]){M(SP(9),std('#f2c37e',{roughness:.3}),g).position.set(s*18,25,0);const l=M(new T.CylinderGeometry(2.5,2.5,12),std('#17342a'),g);l.position.set(s*17,-26,0);l.rotation.z=s*.5}g.rotation.set(.1,-.4,0);return g};
const bag=()=>{const g=new T.Group(),k=std('#c98a4e',{roughness:.8});M(new T.BoxGeometry(44,46,24),k,g);M(new T.BoxGeometry(45,13,25),std('#2f6b50'),g).position.y=-2;for(const z of[-8,8]){const h=M(new T.TorusGeometry(10,2,8,20,Math.PI),std('#8a5a2e'),g);h.position.set(0,23,z)}g.position.y=-6;const o=new T.Group();o.add(g);o.rotation.set(.25,-.5,0);return o};
const starI=()=>{const s=new T.Shape();for(let i=0;i<10;i++){const a=i*Math.PI/5,r=i%2?13:29;s[i?'lineTo':'moveTo'](Math.sin(a)*r,Math.cos(a)*r)}s.closePath();const g=new T.Group(),m=M(new T.ExtrudeGeometry(s,{depth:8,bevelEnabled:true,bevelSize:3,bevelThickness:3,bevelSegments:4}),std('#f4b63f',{roughness:.3}),g);m.position.z=-4;g.rotation.set(.05,-.45,-.1);return g};
const coinsI=()=>{const g=new T.Group(),c=std('#f0b440',{roughness:.25,metalness:.3}),d=std('#d99a2b',{roughness:.3});[[-9,-16],[-7,-8],[-10,0],[13,-16],[12,-8]].forEach(([x,y],i)=>{M(new T.CylinderGeometry(17,17,6.5,36),i%2?d:c,g).position.set(x,y,i>2?8:0)});const t=M(new T.CylinderGeometry(16,16,6,36),c,g);t.position.set(8,16,4);t.rotation.set(1.2,0,.4);g.rotation.set(.4,-.3,0);return g};
const personI=()=>{const g=new T.Group();M(SP(14),std('#e0a478'),g).position.y=14;const h=M(new T.SphereGeometry(15.5,24,18,0,7,0,1.5),std('#3b2a22'),g);h.position.set(0,16,-1);h.rotation.x=-.25;const b=M(new T.CapsuleGeometry(17,8,8,20),std('#4c7fc0'),g);b.position.y=-16;b.scale.z=.8;M(new T.BoxGeometry(20,18,4),std('#2f6b50'),g).position.set(0,-16,13);g.rotation.set(.05,-.35,0);return g};
const mailI=()=>{const g=new T.Group();M(new T.BoxGeometry(56,38,8),std('#fbf7ee'),g);const f=new T.Shape();f.moveTo(-28,19);f.lineTo(0,-4);f.lineTo(28,19);f.closePath();const m=M(new T.ExtrudeGeometry(f,{depth:2,bevelEnabled:false}),std('#e8a07a'),g);m.position.z=4;const s=M(new T.CylinderGeometry(6,6,3,24),std('#c9403f'),g);s.rotation.x=1.571;s.position.set(0,-3,7);g.rotation.set(.1,-.4,.06);return g};
const noteI=()=>{const g=new T.Group();M(new T.BoxGeometry(46,46,8),std('#fbf7ee'),g);M(new T.BoxGeometry(46,13,9),std('#d8573f'),g).position.y=17;for(let i=0;i<9;i++)M(new T.BoxGeometry(8,7,2),std(i===4?'#f0b440':'#cfdcd3'),g).position.set((i%3-1)*13,4-Math.floor(i/3)*10.500,5);for(const x of[-12,12])M(new T.CylinderGeometry(2,2,11),std('#17342a'),g).position.set(x,25,2);g.rotation.set(.1,-.4,0);return g};
const icon=(()=>{const s=new T.Scene(),c=new T.OrthographicCamera(-42,42,42,-42,-200,200);s.add(new T.HemisphereLight('#fff','#e8b98a',2),key.clone());return(o:T.Object3D)=>{s.add(o);R.setPixelRatio(1);R.setSize(180,180,false);R.render(s,c);const u=gl.toDataURL();s.remove(o);return u}})();
const icons=o.icons?{milk:icon(carton()),clock:icon(clock()),bread:icon(croiss()),bag:icon(bag()),star:icon(starI()),coins:icon(coinsI()),person:icon(personI()),mail:icon(mailI()),note:icon(noteI())}:null;
const fx:Array<(dt:number)=>number>=[],heartG=(()=>{const s=new T.Shape();s.moveTo(0,-9);s.bezierCurveTo(-14,2,-8,12,0,5);s.bezierCurveTo(8,12,14,2,0,-9);return new T.ExtrudeGeometry(s,{depth:3,bevelSize:1,bevelThickness:1,bevelSegments:2})})(),coinG=new T.CylinderGeometry(8,8,3,20);coinG.rotateX(1.571);const puffG=SP(7,10,8);
function burst(kind:string,x:number,y:number,n=6){if(still)return;for(let i=0;i<n;i++){const heart=kind==='heart',coin=kind==='coin',m=M(heart?heartG:coin?coinG:puffG,heart?std('#f0605d',{transparent:true}):coin?std('#f3b73e',{transparent:true,metalness:.2,roughness:.25}):new T.MeshBasicMaterial({color:kind==='puff'?'#fff':kind,transparent:true}),scene);let t=0,a=kind==='puff'?(i%2?0:Math.PI)+(Math.random()-.5)*.8:-Math.PI/2+(Math.random()-.5)*2,v=(kind==='puff'?60:heart?90:260)*(1+Math.random()*.6),vx=Math.cos(a)*v,vy=Math.sin(a)*v-(kind==='puff'?20:0),px=x+(Math.random()-.5)*24,py=y;fx.push(dt=>{t+=dt;if(!heart&&kind!=='puff')vy+=700*dt;px+=vx*dt;py+=vy*dt;vx*=.96;m.position.set(px,-py,300);m.rotation.y+=dt*(coin?9:2);const l=cl(1-t/(heart?1.1:kind==='puff'?.45:.9));m.scale.setScalar((heart?.9:.75)*Math.min(1,l*1.8)*(kind==='puff'?.6+t*2:1));m.material.opacity=l;if(l<=0){scene.remove(m);m.material.dispose();return 0}return 1})}}
/* ---------- body, balance and jumping ---------- */
interface Rect{l:number;t:number;w:number;h:number;b:number}interface Hop{t:number;dur:number;sx:number;sy:number;st:()=>[number,number];h:number;res:()=>void;flip?:boolean;el:HTMLElement;go?:number}
const A:{x:number;y:number;vx:number;vy:number;plat:HTMLElement|null;dx:number;off:number;mode:'free'|'stand'|'air'|'crouch'|'held';s:number;j:Hop|null;w:{to:number;res:()=>void}|null;hx?:number;hy?:number}={x:o.start?.x??W*.7,y:o.start?.y??-160,vx:0,vy:0,plat:null,dx:0,off:0,mode:'free',s:o.size(),j:null,w:null};
const P={aL:.25,aR:.25,lean:0,yaw:0,pit:0,sq:1,mouth:0,ear:0,crouch:0,sit:0},Q={...P},PV={...P};type Pose=typeof P;const PK=Object.keys(P) as Array<keyof Pose>;for(const k of PK)PV[k]=0;
let eyeMode:Eyes='open',look:{x:number;y:number;t:number}|null=null,spin=0,flipR=0,lagX=0,lagY=0,earV=0,blink=0,nextB=2,busy=false,idleAt=5,lastTouch=0,asleep=false,shake=0,walkP=0,run=0,carry:HTMLElement|null=null;
const pose=(o:Partial<Pose>,m?:Eyes)=>{Object.assign(Q,{aL:.25,aR:.25,lean:0,mouth:0,crouch:0,sit:0},o);if(m)eyeMode=m};
const vis=(el:HTMLElement,r:Rect)=>el.isConnected&&r.w>0&&(o.usable?.(el,r,{W,H})??(r.t>40&&r.t<=H));
const topOf=(el:HTMLElement,r:Rect)=>el.dataset.p==='floor'?r.b-24:r.t;
const plats=()=>o.ledges().map(el=>({el,r:rect(el)})).filter(p=>vis(p.el,p.r));
function settle(el:HTMLElement,x:number){const r=rect(el);A.plat=el;A.dx=cl(x-r.l,16,Math.max(16,r.w-16));A.mode='stand';A.vx=A.vy=0;
 PV.sq=-7;beep(150,70,.09,.12,'triangle');burst('puff',A.x,A.y-3,5);if(!still&&!el.dataset.p)el.animate([{transform:'none'},{transform:'translateY(7px) scale(.985,.95)'},{transform:'translateY(-2px)'},{transform:'none'}],{duration:380,easing:'ease-out'})}
const guard=<V,>(p:Promise<V>):Promise<V>=>{const g=run;return p.then(v=>{if(g!==run)throw 0;return v})},wait=(ms:number)=>guard(new Promise<void>(r=>setTimeout(r,still?ms*.5:ms)));
function act(f:()=>Promise<unknown>){if(dead)return;const id=++run;busy=true;wake();f().catch(e=>{if(e)console.error(e)}).finally(()=>{if(id===run){busy=false;idleAt=now+2+Math.random()*2.5}})}
/* jump to an element (stands on its top edge) or stomp a point */
function jump(el:HTMLElement,fx_=.5,h:{mid?:number;h?:number;flip?:boolean}={}){return guard(new Promise<void>(res=>{const st=():[number,number]=>{const r=rect(el);return[r.l+r.w*fx_,h.mid?r.t+r.h*h.mid:topOf(el,r)]};
 const[tx,ty]=st(),d=Math.hypot(tx-A.x,ty-A.y);A.mode='crouch';A.plat=null;A.j={t:-.13,dur:cl(.36+d/900,.4,.8),sx:A.x,sy:A.y,st,h:h.h??cl(60+d*.22,60,150),res:()=>{if(h.mid){A.mode='stand';A.plat=el;A.off=h.mid;A.dx=tx-rect(el).l;PV.sq=-9;burst('puff',A.x,A.y,6);beep(190,80,.1,.14,'triangle')}else{A.off=0;settle(el,A.x)}res()},flip:h.flip,el};A.off=0;beep(300,640,.13,.05)}))}
function walk(fx_:number){return guard(new Promise<void>(res=>{if(!A.plat)return res();const w=rect(A.plat).w;A.w={to:cl(w*fx_,26,w-26),res}}))}
let bt=0;function say(t:string,ms=3400){if(dead)return;bub.textContent=t;bub.classList.add('on');chirp();talkTill=now+Math.min(ms,900+t.length*45)/1000;clearTimeout(bt);bt=window.setTimeout(()=>bub.classList.remove('on'),ms)}
const hush=()=>{talkTill=0;bub.classList.remove('on')};
function wake(){lastTouch=now;if(asleep){asleep=false;eyeMode='open';pose({})}}
/* ---------- touch her ---------- */
interface Hold{x:number;y:number;t:number;lx:number;ly:number;vx:number;vy:number;rub:number;dir:number;on:boolean;lt:number}
let hold:Hold|null=null;
hit.onpointerdown=e=>{e.preventDefault();hit.setPointerCapture(e.pointerId);wake();hold={x:e.clientX,y:e.clientY,t:performance.now(),lx:e.clientX,ly:e.clientY,vx:0,vy:0,rub:0,dir:0,on:false,lt:performance.now()}};
hit.onpointermove=e=>{if(!hold)return;const a=stage.getBoundingClientRect(),n=performance.now(),dt=Math.max(8,n-hold.lt)/1000,dx=e.clientX-hold.lx,dy=e.clientY-hold.ly;hold.vx=mix(hold.vx,dx/dt,.4);hold.vy=mix(hold.vy,dy/dt,.4);
 if(!hold.on){const s=Math.sign(dx);if(Math.abs(dx)>1&&s!==hold.dir){hold.dir=s;hold.rub++}if(hold.rub>3){eyeMode='happy';Q.lean=s*.14;if(hold.rub%2===0&&Math.random()<.4)burst('heart',A.x,A.y-A.s*2,1);if(hold.rub===4)say(human?'Ha! Okay, okay.':'That tickles.')}
  if(Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>30&&hold.rub<=3){hold.on=true;run++;busy=true;A.mode='held';A.plat=A.j=A.w=null;pose({aL:2.6,aR:2.6,mouth:1},'wow');hush();beep(500,900,.1)}}
 if(hold.on){A.hx=e.clientX-a.left;A.hy=e.clientY-a.top+A.s*1.32}hold.lx=e.clientX;hold.ly=e.clientY;hold.lt=n};
const words=()=>isCast(who)?['Hi! What do you need?','Yes? I’m listening.','Ready when you are.','Careful, I’m holding stock.','High five.']:pokes;const pokes=['Hey! That’s my belly.','Hehe.','Again, again.','Careful, I’m holding stock.','Boop back.'];let pk=0,landing=0;
const cheer=()=>act(async()=>{pose({mouth:1},'happy');await wait(800);pose({},'open')});
hit.onpointerup=hit.onpointercancel=()=>{const h=hold;hold=null;if(!h)return;if(h.on){A.mode='free';A.vx=cl(h.vx,-1500,1500);A.vy=cl(h.vy,-1700,1200);run++;busy=true;if(Math.hypot(A.vx,A.vy)>700)say('Wheee!',1200);const id=run;clearInterval(landing);landing=window.setInterval(()=>{if(id!==run)return clearInterval(landing);if(A.mode==='stand'){clearInterval(landing);cheer()}},80);return}
 if(h.rub>3)return cheer();
 if(o.onPoke?.())return;
 act(async()=>{const el=A.plat||o.home();{const w=words();say(w[pk++%w.length],1800)};pose({aL:1.6,aR:1.6,mouth:1},'happy');const r=rect(el);await jump(el,(A.x-r.l)/r.w,{h:80,flip:pk%3===0});await wait(600);pose({},'open')})};
const seen=(e:PointerEvent)=>{const a=stage.getBoundingClientRect();look={x:e.clientX-a.left,y:e.clientY-a.top,t:now}};addEventListener('pointermove',seen,{passive:true});addEventListener('pointerdown',seen,{passive:true});
/* ---------- each frame ---------- */
let last=performance.now(),slow=0,ft=0;
const box=o.window;
function resize(){W=stage.clientWidth;H=stage.clientHeight;R.setPixelRatio(dpr);R.setSize(box?box.w:W,box?box.h:H,!!box);if(!box){cam.right=W;cam.bottom=-H;cam.updateProjectionMatrix()}}
let raf=0,skip=0,dead=false;
function frame(n:number){if(dead)return;raf=requestAnimationFrame(frame);
 // Standing still and nobody near: a third of the frames is plenty.
 if(o.calm&&!busy&&!hold&&!fx.length&&A.mode==='stand'&&!A.w&&++skip%3)return;
 const raw=(n-last)/1000,dt=cl(raw,.001,.033);last=n;now+=dt;
 ft=mix(ft,raw,.05);if(!o.keepDetail&&now>3&&!o.calm&&ft>.03&&++slow>50&&slow<9999){slow=0;if(dpr>1)dpr=Math.max(1,dpr-.5),resize();else{furs.forEach(f=>{const g=f.geometry,k=g.attributes.sh,m=Math.max(8,Math.round(g.instanceCount*.6));for(let i=0;i<m;i++)k.setX(i,i/(m-1));k.needsUpdate=true;if(g.instanceCount>1)g.instanceCount=m;lean=m});slow=9999}}
 const px=A.x,py=A.y;let walking=0;
 if(A.j){const j=A.j;j.t+=still?9:dt;if(j.t<0)Q.crouch=1;else{Q.crouch=0;if(!j.go){j.go=1;PV.sq=7}A.mode='air';if(!j.el.isConnected){A.j=null;A.mode='free'}else{const p=cl(j.t/j.dur),[tx,ty]=j.st();A.x=mix(j.sx,tx,p);A.y=mix(j.sy,ty,p)-4*j.h*p*(1-p);flipR=j.flip?-Math.sign(tx-j.sx||1)*ez(p)*6.283:0;Q.yaw=cl((tx-j.sx)/160,-.7,.7);if(p>=1){A.j=null;flipR=0;Q.yaw=0;j.res()}}}}
 else if(A.mode==='stand'){const r=A.plat&&rect(A.plat);if(!A.plat||!vis(A.plat,r!)){A.mode='free';A.plat=null;A.w=null}else{if(A.w){const d=A.w.to-A.dx,s=Math.min(Math.abs(d),130*dt);A.dx+=Math.sign(d)*s;walking=1;Q.yaw=Math.sign(d)*.95;if(Math.abs(d)<1){const f=A.w.res;A.w=null;Q.yaw=0;f()}}A.x=r!.l+Math.min(A.dx,r!.w-8);A.y=A.off?r!.t+r!.h*A.off:topOf(A.plat,r!)}}
 else if(A.mode==='held'){A.x=mix(A.x,A.hx??A.x,.4);A.y=mix(A.y,A.hy??A.y,.4)}
 else if(A.mode==='free'){A.vy+=2300*dt;A.x+=A.vx*dt;const y0=A.y;A.y+=A.vy*dt;if(A.x<34||A.x>W-34){A.x=cl(A.x,34,W-34);A.vx*=-.6;beep(200,120,.06)}if(A.vy>0)for(const p of plats()){const t=topOf(p.el,p.r);if(y0<=t+3&&A.y>=t&&A.x>p.r.l-6&&A.x<p.r.l+p.r.w+6){A.y=t;if(A.vy>950){A.vy*=-.32;A.vx*=.5;PV.sq=-8;burst('puff',A.x,t,5)}else settle(p.el,A.x);break}}if(A.y>H+200){A.y=-120;A.vy=0;A.x=W*.6;A.vx=0}}
 const vx=(A.x-px)/dt,vy=(A.y-py)/dt;lagX=mix(lagX,cl(vx/500,-1.6,1.6),.14);lagY=mix(lagY,cl(vy/600,-1.7,1.7),.14);U.force.value.set(-lagX,lagY,0);
 for(const k of PK){const sp=k==='sq'?[260,11]:[150,18];PV[k]+=((Q[k]-P[k])*sp[0]-PV[k]*sp[1])*dt;P[k]+=PV[k]*dt}
 if(!busy&&!still&&now>idleAt)idle();if(!busy&&!asleep&&now-lastTouch>26){asleep=true;pose({sit:1,lean:.1},'sleep')}if(asleep&&Math.random()<dt*.7)burst('#ffffff',A.x+24,A.y-100,1);
 if(walking)walkP+=dt*13;const wk=walking?Math.sin(walkP):0,br=Math.sin(now*(asleep?1.4:2.6)),air=A.mode==='air'||A.mode==='free'||A.mode==='held';
 const sc=A.s=mix(A.s,o.size(),.1);U.sc.value=sc;
 const sq=human?cl(1+(P.sq-1)*.75-P.crouch*.16-P.sit*.05,.72,1.25):cl(P.sq-P.crouch*.24-P.sit*.07+br*.014+Math.abs(wk)*.04,.6,1.4);
 root.position.set(A.x+(shake?Math.sin(now*60)*shake*3:0),-A.y,100);root.scale.set(sc*(2-sq)**.8,sc*sq,sc*(2-sq)**.8);root.rotation.z=flipR;if(flipR){const c=sc*1.25;root.position.x+=Math.sin(flipR)*c;root.position.y+=c-Math.cos(flipR)*c}
 bod.position.y=1.25-P.sit*.18;let hx=0,hy=0;if(look&&now-look.t<4&&!asleep){const dx=look.x-A.x,dy=look.y-(A.y-sc*1.5);hx=cl(dx/200,-1,1);hy=cl(dy/260,-1,1)}else if(!asleep){hx=Math.sin(now*.7)*.5}
 const lx=hx*.5,ly=hy*.26;bod.rotation.set(mix(bod.rotation.x,ly+P.pit+(air?-.12:.05),.15),mix(bod.rotation.y,(Math.abs(P.yaw)>.1?P.yaw:lx)+spin,.18),mix(bod.rotation.z,-P.lean-lagX*.2+wk*.09+(A.mode==='held'?-lagX*.25:0),.25));
 held=mix(held,holding&&!air&&Math.max(Q.aL,Q.aR)<1.1&&!asleep?1:0,.2);hand.scale.setScalar(Math.max(.001,held));hand.visible=held>.03;const up=(v:number)=>Math.min(v+(air?.5:0),2.3)*(1-held)-held*.42;
 if(human){human.root.rotation.set(mix(human.root.rotation.x,P.pit+(air?-.1:0),.15),mix(human.root.rotation.y,(Math.abs(P.yaw)>.1?P.yaw:hx*.22)+spin,.18),mix(human.root.rotation.z,-P.lean-lagX*.16-(A.mode==='held'?lagX*.25:0),.25));hand.scale.setScalar(Math.max(.001,held*.72))}
 aL.rotation.set(wk*.9*(1-held)-1.2*held,0,-up(P.aL)-br*.03);aR.rotation.set(-wk*.9*(1-held)-1.2*held,0,up(P.aR)+br*.03);
 earV+=((lagY*1.5-P.ear)*120-earV*7)*dt;P.ear+=earV*dt;eL.rotation.z=2.45-cl(P.ear,-.5,1.9)+lagX*.3;eR.rotation.z=-2.45+cl(P.ear,-.5,1.9)+lagX*.3;
 fL.rotation.x=walking?wk*.9:P.sit*-1.1+(air?.5:0);fR.rotation.x=walking?-wk*.9:P.sit*-1.1+(air?.5:0);fL.position.y=-1.02+(walking?Math.max(0,wk)*.2:0)-(P.sit*-.08);fR.position.y=-1.02+(walking?Math.max(0,-wk)*.2:0)-(P.sit*-.08);
 if(now>nextB){blink=1;nextB=now+1.6+Math.random()*3}blink=Math.max(0,blink-dt*6);human?.update({dt,now,walk:walkP,walking:!!walking,air:A.mode==='air'||A.mode==='free',held:A.mode==='held',asleep,talking:now<talkTill,aL:P.aL,aR:P.aR,mouth:P.mouth,sit:P.sit,eyes:eyeMode,carrying:held,holding:held>.05?holding:null,hx,hy,blink,lagX,lagY});const bl=1-Math.sin(blink*Math.PI)*.93;
 for(const e of eyes){const arc=eyeMode==='happy'||eyeMode==='sleep';e.o.visible=!arc;e.c.visible=arc;e.c.rotation.z=eyeMode==='sleep'?Math.PI:0;const k=eyeMode==='wow'?1.25:1;e.o.scale.set(k,k*bl,1);e.o.position.set(hx*.045,-hy*.04,0)}
 {const b=BROW[eyeMode];bR=mix(bR,b[0],.2);bT=mix(bT,b[1],.2);brows.forEach((m,i)=>{const s=i?1:-1;m.position.set(s*(who==='frog'?.45:.37),eyeY+(who==='frog'?.36:who==='robot'?.27:.36)+bR,who==='frog'?.62:who==='robot'?.99:.94);m.rotation.z=Math.PI/2-s*bT})}frown.visible=eyeMode==='sad'&&P.mouth<.3;smile.visible=P.mouth<.3&&!frown.visible;open.visible=P.mouth>=.3;open.scale.setScalar(cl(P.mouth,.4,1.15));
 let g=1e9;for(const p of plats()){const t=topOf(p.el,p.r);if(t>=A.y-4&&t<g&&A.x>p.r.l&&A.x<p.r.l+p.r.w)g=t}if(A.off)g=A.y;const hgt=cl((g-A.y)/200);shadow.visible=g<1e8;shadow.position.set(A.x,-g+1,-400);shadow.scale.set(sc*((human?2.2:2.7)-hgt),sc*(.55-hgt*.2),1);shadow.material.opacity=1-hgt*.75;
 hit.style.transform=`translate(${A.x}px,${A.y}px)`;const bw=bub.offsetWidth,bh=bub.offsetHeight,tall=human?human.tall+.22:2.85,by=A.y-sc*tall-bh-(carry?58:0),hi=by>96;bub.style.transform=`translate(${cl(hi?A.x-bw/2:A.x>W/2?A.x-bw-sc*.95:A.x+sc*.95,10,W-bw-10)}px,${cl(hi?by:A.y-sc*2.3-bh*.4,8,H-bh-(o.window?8:80))}px)`;
 if(carry)carry.style.transform=`translate(${A.x-28}px,${A.y-sc*(human?human.tall:2.55)-56}px) rotate(${-lagX*12}deg)`;
 for(let i=fx.length;i--;)if(!fx[i](dt))fx.splice(i,1);
 if(box){const l=A.x-box.w/2,t=A.y-box.h*.72;cam.left=l;cam.right=l+box.w;cam.top=-t;cam.bottom=-(t+box.h);cam.updateProjectionMatrix();gl.style.transform=`translate(${l}px,${t}px)`}
 R.render(scene,cam)}
/* what she does when nobody asks */
function idle(){const ps=plats().filter(p=>p.el.dataset.p!=='nav'&&p.r.w>120&&topOf(p.el,p.r)>150),k=Math.random(),keep=lastTouch;act(async()=>{lastTouch=keep;
 if(k<.36&&ps.length&&!o.stay){const p=ps[Math.floor(Math.random()*ps.length)];await jump(p.el,.62+Math.random()*.28,{flip:Math.random()<.35})}
 else if(k<.62)await walk(o.stay?.6+Math.random()*.3:.55+Math.random()*.38);
 else if(k<.74){pose({aR:2.7,mouth:1},'happy');for(let i=0;i<4;i++){Q.aR=i%2?1.7:2.3;await wait(170)}}
 else if(k<.86){pose({sit:1});await wait(2200)}
 else{for(let i=0;i<2;i++){pose({aL:1.5,aR:1.5,lean:i%2?.22:-.22,mouth:.6},'happy');await wait(260);PV.sq=4}}
 pose({},'open')});lastTouch=keep}
const dressed=(e:Event)=>wear((e as CustomEvent<Dress>).detail);window.addEventListener(DRESS_EVENT,dressed);{let v:string|null=null;try{v=localStorage.getItem(DRESS_KEY)}catch{/* private window: the usual */}wear(readDress(v))}
const ro=new ResizeObserver(resize);ro.observe(stage);resize();raf=requestAnimationFrame(t=>{last=t;frame(t)});
gl.addEventListener('webglcontextlost',e=>{e.preventDefault();if(!dead)o.onLost?.()/* putting her away loses it too, and that is not a fault */});
let away=false,frozen=false;const run_=()=>{const on=!away&&!frozen;if(!on){cancelAnimationFrame(raf);raf=0}else if(!raf){last=performance.now();raf=requestAnimationFrame(frame)}};
return{A,T,scene,fx,icons,crate,M,std,act,jump,walk,say,hush,pose,wait,burst,beep,wake,rect,Q,PV,
 get busy(){return busy},set busy(v:boolean){busy=v;if(!v)idleAt=now+3},get now(){return now},get still(){return still},
 set shake(v:number){shake=v},cancel(){run++},
 get carry(){return carry},set carry(e:HTMLElement|null){carry=e},
 get sound(){return sound},setSound(on:boolean){sound=on;if(on){ac??=new AudioContext();void ac.resume();beep(520,880,.12)}},
 get ready(){return wanted===who},
 /** Stops drawing her altogether, and goes on from where she was. For a page that is under something else. */
 rest(on:boolean){if(dead||on===away)return;away=on;gl.style.visibility=hit.style.visibility=bub.style.visibility=on?'hidden':'';run_()},
 /** Holds her as she is, still in sight, so that nothing she does takes time from what a thumb is moving. */
 freeze(on:boolean){if(dead||on===frozen)return;frozen=on;run_()},hold:hold_,wear,destroy(){dead=true;dismiss();sky?.dispose();window.removeEventListener(DRESS_EVENT,dressed);run++;cancelAnimationFrame(raf);clearInterval(landing);clearTimeout(bt);ro.disconnect();removeEventListener('pointermove',seen);removeEventListener('pointerdown',seen);scene.traverse(x=>{const m=x as T.Mesh;m.geometry?.dispose();for(const y of[m.material].flat())(y as T.Material|undefined)?.dispose()});R.dispose();R.forceContextLoss();void ac?.close();gl.remove();hit.remove();bub.remove()}}
}
export type Aria=ReturnType<typeof createAria>
