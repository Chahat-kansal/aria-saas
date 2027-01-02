/* ARIA-LIVE-1 — who Aria is and what she wears, kept on the device. No 3D in here, so Settings can use it. */
import type { CastId } from './cast'

/** What she wears. Kept on the device. */
export interface Dress{who:Who;fur:keyof typeof FURS;apron:keyof typeof APRONS;hat:Hat}
/** Twelve bodies, one Aria: the same jumps, jobs and feelings in each. */
export type Who=CastId|'puppy'|'cat'|'bear'|'owl'|'frog'|'robot'
export const CHARACTERS:Array<{id:Who;name:string;about:string;fur:keyof typeof FURS}>=[{id:'wizard',name:'Wizard',about:'Old, kind, knows a trick',fur:'honey'},{id:'captain',name:'Captain',about:'Steady in any weather',fur:'honey'},{id:'chef',name:'Chef',about:'Runs a tight kitchen',fur:'honey'},{id:'barista',name:'Barista',about:'Quick hands, big smile',fur:'honey'},{id:'detective',name:'Detective',about:'Finds where it went',fur:'honey'},{id:'astronaut',name:'Astronaut',about:'Up for anything',fur:'honey'},{id:'puppy',name:'Puppy',about:'Floppy ears, always keen',fur:'honey'},{id:'cat',name:'Cat',about:'Quick, neat, a little proud',fur:'slate'},{id:'bear',name:'Bear',about:'Big, soft and steady',fur:'cocoa'},{id:'owl',name:'Owl',about:'Sees everything, says little',fur:'teal'},{id:'frog',name:'Frog',about:'Shiny, loves a jump',fur:'leaf'},{id:'robot',name:'Robot',about:'A glowing face and no nonsense',fur:'cream'}]
export const PEOPLE:Who[]=['wizard','captain','chef','barista','detective','astronaut'];export const isCast=(w:Who):w is CastId=>PEOPLE.includes(w)
export type Hat='none'|'cap'|'beanie'|'straw'
type Coat=[root:number[],tip:number[],root2:number[],tip2:number[]]
export const FURS={honey:[[.95,.60,.29],[1,.90,.66],[.86,.47,.22],[1,.74,.45]],cream:[[.86,.76,.62],[1,.98,.92],[.78,.62,.46],[1,.90,.76]],cocoa:[[.42,.25,.16],[.74,.52,.37],[.30,.17,.11],[.55,.36,.25]],berry:[[.84,.36,.42],[1,.74,.74],[.70,.25,.36],[.97,.56,.60]],sky:[[.36,.55,.80],[.78,.91,1],[.27,.43,.70],[.58,.76,.96]],teal:[[.13,.42,.44],[.56,.85,.80],[.08,.31,.36],[.31,.65,.65]],leaf:[[.24,.52,.20],[.58,.83,.36],[.18,.42,.18],[.44,.72,.29]],slate:[[.40,.43,.50],[.82,.85,.90],[.28,.31,.38],[.60,.64,.71]]} satisfies Record<string,Coat>
export const APRONS={green:['#2f6b50','#3f8767'],red:['#b8433c','#d2645a'],navy:['#2c4a7c','#41649c'],mustard:['#cf8f25','#e3ab4a'],black:['#26292b','#3d4245'],plum:['#6f3a66','#8c5282']} satisfies Record<string,[string,string]>
export const DRESS_KEY='aria_dress',DRESS_EVENT='aria:dress'
export const PLAIN:Dress={who:'puppy',fur:'honey',apron:'green',hat:'none'}
/** Anything unknown is the usual. */
export function readDress(raw:string|null):Dress{try{const d=JSON.parse(raw??'null') as Partial<Dress>|null;const who=CHARACTERS.find(c=>c.id===d?.who)??CHARACTERS.find(c=>c.id==='puppy')!;return{who:who.id,fur:d?.fur&&d.fur in FURS?d.fur:who.fur,apron:d?.apron&&d.apron in APRONS?d.apron:'green',hat:d?.hat&&['cap','beanie','straw'].includes(d.hat)?d.hat:'none'}}catch{return PLAIN}}
export function saveDress(d:Dress){try{localStorage.setItem(DRESS_KEY,JSON.stringify(d))}catch{/* private window: until this page closes */}window.dispatchEvent(new CustomEvent(DRESS_EVENT,{detail:d}))}
// Canopy opens Settings in a window of its own, and the owner may have Aria open in two tabs: the browser tells the others what was kept, and they change her there and then.
if(typeof window!=='undefined')window.addEventListener('storage',e=>{if(e.key===DRESS_KEY)window.dispatchEvent(new CustomEvent(DRESS_EVENT,{detail:readDress(e.newValue)}))})
