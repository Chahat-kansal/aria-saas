// ARIA-PHONE-4 — the kinds of things a real shop has waiting, and a week of takings, for the pretend shop only. Invented, like the rest of it.
export async function seedWaiting(F) {
const biz='11111111-1111-4111-8111-111111111111'
const {access_token}=await (await fetch(F+'/__session')).json()
const api=(m,p,b)=>fetch(F+'/rest/v1/'+p,{method:m,headers:{'content-type':'application/json',authorization:'Bearer '+access_token,apikey:'stub',prefer:'return=representation'},body:b&&JSON.stringify(b)}).then(async r=>{if(!r.ok)throw new Error(m+' '+p+' '+r.status+' '+(await r.text()).slice(0,200))})
await api('DELETE','aria_autopilot_actions?status=eq.pending')
let n=0;const add=(o,ago)=>api('POST','aria_autopilot_actions',{id:'5ddddddd-0000-4000-8000-'+String(++n).padStart(12,'0'),business_id:biz,status:'pending',action_data:{},requires_stepup:false,amount_cents:null,created_by:'aria',created_at:new Date(Date.now()-ago*36e5).toISOString(),expires_at:null,...o})
await add({kind:'supplier_bills',domain:'money',title:'Pay 3 supplier bills',description:'All due Monday',amount_cents:184000,requires_stepup:true},1)
for(let i=0;i<4;i++)await add({kind:'bas_reminder',domain:'compliance',title:'BAS due in '+(3+i)+' days',description:'BAS due in '+(3+i)+' days (2027-02-28). Status: draft.'},2+i*24)
await add({kind:'leave_request',domain:'people',title:'Leave request from Jordan, 12 to 14 January',description:'3 days of annual leave'},3)
await add({kind:'security_new_sign_in',domain:'compliance',title:'New sign-in from a new device. Was this you?',description:'Safari on iOS, Hamilton',requires_stepup:true},4)
for(let i=0;i<2;i++)await add({kind:'security_new_sign_in',domain:'compliance',title:'New sign-in from a new device. Was this you?',description:'Chrome on Windows, Perth',requires_stepup:true},5+i)
for(let i=0;i<3;i++)await add({kind:'aeo_profile_gaps',domain:'growth',title:'AEO profile gaps',description:'Add your full address to improve local AI search visibility'},6+i*24)
for(const [i,t] of ['Turmeric Latte Stock Depleted','Apple Juice Stock Depleted','Average sale at 4 PM','Single item sold at 11 AM'].entries())await add({kind:'brain_observation',domain:'growth',title:t,description:'Seen by Aria'},7+i)
// today's sales, hour by hour
await api('DELETE','pos_sales?created_at=gte.'+new Date(Date.now()-7*864e5).toISOString())
const now=Date.now();let k=0;const sale=(at,a)=>api('POST','pos_sales',{id:'6ddddddd-0000-4000-8000-'+String(++k).padStart(12,'0'),business_id:biz,status:'completed',total_amount:a,subtotal:a,tax_amount:0,payment_method:'card',created_at:new Date(at).toISOString(),sale_number:'T'+k})
const mel=new Date(new Date().toLocaleString('en-US',{timeZone:'Australia/Melbourne'})),since7=mel.getHours()*60+mel.getMinutes()
for(let h=Math.min(8,mel.getHours());h>=0;h--)await sale(now-h*36e5-6e4,[212,148,260,131,95,178,240,122,90][h])
for(let d=1;d<7;d++)await sale(now-d*864e5-36e5,[0,1480,1902,1100,1240,980,760][d])
for(let w=1;w<5;w++)await sale(now-w*7*864e5-36e5,1119+w)

}
