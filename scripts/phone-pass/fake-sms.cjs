// pretend shop only: no text leaves this machine
const fs=require('fs'),real=globalThis.fetch
globalThis.fetch=async(u,i)=>{const s=String(u&&u.url||u);if(!s.includes('clicksend.com'))return real(u,i)
const m=JSON.parse(i.body).messages[0];const n=fs.existsSync('/tmp/sms.log')?fs.readFileSync('/tmp/sms.log','utf8').split('\n').length-1:0
const cap=fs.existsSync('/tmp/sms.cap')?+fs.readFileSync('/tmp/sms.cap','utf8'):1e9
if(n>=cap)return new Response(JSON.stringify({response_code:'SUCCESS',data:{messages:[{status:'INSUFFICIENT_CREDIT'}]}}),{status:200})
fs.appendFileSync('/tmp/sms.log',m.to+'\n');return new Response(JSON.stringify({response_code:'SUCCESS',data:{messages:[{message_id:'x'+n,status:'SUCCESS'}]}}),{status:200})}
