// pretend shop only: no text leaves this machine
const fs=require('fs'),real=globalThis.fetch
globalThis.fetch=async(u,i)=>{const s=String(u&&u.url||u);if(process.env.AI_STUB&&s.includes('api.anthropic.com/v1/messages'))return ai(i);if(!s.includes('clicksend.com'))return real(u,i)
const m=JSON.parse(i.body).messages[0];const n=fs.existsSync('/tmp/sms.log')?fs.readFileSync('/tmp/sms.log','utf8').split('\n').length-1:0
const cap=fs.existsSync('/tmp/sms.cap')?+fs.readFileSync('/tmp/sms.cap','utf8'):1e9
if(n>=cap)return new Response(JSON.stringify({response_code:'SUCCESS',data:{messages:[{status:'INSUFFICIENT_CREDIT'}]}}),{status:200})
fs.appendFileSync('/tmp/sms.log',m.to+'\n');return new Response(JSON.stringify({response_code:'SUCCESS',data:{messages:[{message_id:'x'+n,status:'SUCCESS'}]}}),{status:200})}

// AI_STUB=1: a pretend AI company. Writes down exactly what it was sent, and repeats back every stand-in it was given, a few letters at a time when streaming.
function ai(i){fs.appendFileSync('/tmp/ai.log',i.body+'\n');const b=JSON.parse(i.body),last=JSON.stringify(b.messages),found=[...new Set(last.match(/\[(?:phone|email)#\d+\]/g)||[])]
const text='STUB '+(found.join(' ')||'nothing hidden'),use={input_tokens:10,output_tokens:5}
if(!b.stream)return new Response(JSON.stringify({id:'m',type:'message',role:'assistant',model:b.model,stop_reason:'end_turn',content:[{type:'text',text}],usage:use}),{status:200,headers:{'content-type':'application/json'}})
const ev=d=>'event: '+d.type+'\ndata: '+JSON.stringify(d)+'\n\n'
return new Response(ev({type:'message_start',message:{id:'m',type:'message',role:'assistant',model:b.model,content:[],usage:use}})+ev({type:'content_block_start',index:0,content_block:{type:'text',text:''}})+text.match(/.{1,4}/g).map(t=>ev({type:'content_block_delta',index:0,delta:{type:'text_delta',text:t}})).join('')+ev({type:'content_block_stop',index:0})+ev({type:'message_delta',delta:{stop_reason:'end_turn'},usage:use})+ev({type:'message_stop'}),{status:200,headers:{'content-type':'text/event-stream'}})}
