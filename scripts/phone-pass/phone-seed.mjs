// ARIA-PHONE-4 — the kinds of things a real shop has waiting, and a week of takings, for the pretend shop only. Invented, like the rest of it.
export async function seedWaiting(F) {
const biz='11111111-1111-4111-8111-111111111111'
const {access_token}=await (await fetch(F+'/__session')).json()
const api=(m,p,b)=>fetch(F+'/rest/v1/'+p,{method:m,headers:{'content-type':'application/json',authorization:'Bearer '+access_token,apikey:'stub',prefer:'return=representation'},body:b&&JSON.stringify(b)}).then(async r=>{if(!r.ok)throw new Error(m+' '+p+' '+r.status+' '+(await r.text()).slice(0,200))})
await api('DELETE','pos_products?id=like.addddddd*').catch(()=>{});await api('DELETE','aria_autopilot_actions?status=eq.pending')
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

// a floor with four tables taken, and a shelf with some gaps in it
const ago=m=>new Date(Date.now()-m*6e4).toISOString(),sid=k=>'7ddddddd-0000-4000-8000-'+String(k).padStart(12,'0'),tid=k=>'8ddddddd-0000-4000-8000-'+String(k).padStart(12,'0')
await api('DELETE','pos_tables?business_id=eq.'+biz);await api('DELETE','pos_sales?id=in.('+[1,2,3].map(sid).join()+')');await api('DELETE','pos_sale_items?sale_id=in.('+[1,2,3].map(sid).join()+')')
const bills={1:[['Flat white',2,5.5],['Eggs benedict',1,21],['Banana bread',1,8]],2:[['Cappuccino',1,5],['Avocado toast',1,18.5]],3:[['Iced latte',3,6.5],['Big breakfast',2,26],['Kids pancakes',1,12]]}
for(const k of [1,2,3]){const t=bills[k].reduce((a,[,q,p])=>a+q*p,0);await api('POST','pos_sales',{id:sid(k),business_id:biz,status:'draft',source:'open_bill',total_amount:t,subtotal:t,tax_amount:0,created_at:ago(40)});for(const [i,[n,q,p]] of bills[k].entries())await api('POST','pos_sale_items',{id:'9ddddddd-0000-4000-8000-'+String(k*10+i).padStart(12,'0'),business_id:biz,sale_id:sid(k),product_name:n,quantity:q,unit_price:p,line_total:q*p,returned_quantity:0,created_at:ago(40)})}
const T=(k,x,y,o={})=>api('POST','pos_tables',{id:tid(k),business_id:biz,name:String(k),table_number:String(k),display_name:null,seats:2,status:'available',shape:'round',element_type:'table',pos_x:x,pos_y:y,width:64,height:64,rotation:0,section:'Main',archived_at:null,current_sale_id:null,occupied_since:null,seated_at:null,...o})
const busy=(k,m)=>({status:'occupied',current_sale_id:k?sid(k):null,seated_at:ago(m)})
await T(1,120,150,busy(1,38));await T(2,260,150);await T(3,120,280,{seats:4,shape:'rectangle',width:110,...busy(3,64)});await T(4,290,280,busy(2,12));await T(5,120,410,{seats:6,shape:'booth',width:150,height:80});await T(6,310,410,busy(0,31));await T(7,440,410,{seats:4,width:80,height:80})
await T(20,440,90,{name:'Counter',element_type:'counter',shape:'rectangle',width:60,height:220,seats:0});await T(21,40,40,{name:'Door',element_type:'entrance',shape:'square',seats:0});await T(22,200,30,{name:'Bar',element_type:'bar',shape:'rectangle',width:180,height:48,seats:0})
const names=['Oat milk 1L','Full cream milk','House blend beans','Decaf beans','Chai syrup','Vanilla syrup','Orange juice','Sparkling water','Cola can','Ginger beer','Takeaway cups','Napkins','Blueberry muffin','Banana bread','Almond croissant','Choc chip cookie','Granola','Raw sugar','Flour 10kg','Green tea','English breakfast tea','Hot chocolate','Coconut yoghurt','Sourdough loaf']
await api('PATCH','pos_products?business_id=eq.'+biz,{is_active:false});for(const [i,n] of names.entries()){const st=[3,18,9,2,11,0,24,30,48,20,160,12,6,4,0,15,7,5,2,22,19,8,1,10][i],rp=[6,8,4,3,3,3,8,10,12,10,60,5,4,4,4,6,3,2,2,6,6,3,3,4][i];await api('POST','pos_products',{id:'addddddd-0000-4000-8000-'+String(i+1).padStart(12,'0'),business_id:biz,name:n,category:i<11?'Drinks and milk':i<16?'Bakery':'Pantry',price:4.5+i,is_active:true,deleted_at:null,stock_quantity:st,reorder_point:rp,target_stock:rp*3,track_inventory:true,image_url:null})}
}
