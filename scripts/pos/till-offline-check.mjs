// POS-1 — a real browser and a tiny pretend shop: does the till open with the internet gone?
//   node scripts/pos/till-offline-check.mjs   (needs nothing running; tests public/till-sw.js as it is)
import http from 'node:http';import fs from 'node:fs';import chromiumPack from '@sparticuz/chromium';import {chromium} from 'playwright-core';
let ver=1,signedIn=true;const srv=http.createServer((q,r)=>{const u=q.url;
 if(u==='/till-sw.js'){r.setHeader('content-type','text/javascript');return r.end(fs.readFileSync(new URL('../../public/till-sw.js',import.meta.url)))}
 if(u.startsWith('/_next/static/')){r.setHeader('content-type','text/javascript');return r.end('document.title="till v'+ver+'"')}
 if(u==='/pos/terminal'||u==='/pos/terminal-next'){if(!signedIn){r.writeHead(302,{location:'/login'});return r.end()}r.setHeader('content-type','text/html');return r.end('<h1>TILL '+(u.endsWith('next')?'NEXT ':'')+'v'+ver+'</h1><script src="/_next/static/a.js"></script>')}
 r.setHeader('content-type','text/html');r.end('<h1>LOGIN</h1>')});
(async()=>{await new Promise(r=>srv.listen(4567,r));const b=await chromium.launch({executablePath:await chromiumPack.executablePath(),args:chromiumPack.args.filter(a=>!/disable-web-security|single-process|no-zygote/.test(a)),headless:true});const c=await b.newContext();const p=await c.newPage();const U='http://localhost:4567/pos/terminal';const see=async l=>{try{await p.goto(U,{timeout:15000});console.log(l,await p.textContent('h1'),await p.title())}catch(e){console.log(l,'FAILED',e.message.split('\n')[0])}};
await see('first'); await p.evaluate(async()=>{await navigator.serviceWorker.register('/till-sw.js',{scope:'/pos/terminal'});const r=await navigator.serviceWorker.ready;r.active.postMessage({type:'keep-till',urls:['/_next/static/a.js']})});await p.waitForTimeout(800);
await c.setOffline(true);await see('offline');await c.setOffline(false);ver=2;await see('online, new version');await p.waitForTimeout(300);await c.setOffline(true);await see('offline again');await c.setOffline(false);signedIn=false;await see('signed out');await p.waitForTimeout(300);await c.setOffline(true);await see('offline after sign-out');
// MS-TILL: the other designs are a page of their own, kept beside the first
signedIn=true;await c.setOffline(false);const N=U+'-next';const seeN=async l=>{try{await p.goto(N,{timeout:15000});console.log(l,await p.textContent('h1'),await p.title())}catch(e){console.log(l,'FAILED',e.message.split('\n')[0])}};
await seeN('next: first');await p.evaluate(async()=>{const r=await navigator.serviceWorker.ready;r.active.postMessage({type:'keep-till',urls:['/_next/static/a.js'],page:location.pathname})});await p.waitForTimeout(800);await see('first page too');await p.waitForTimeout(300);await c.setOffline(true);await seeN('next: offline');await see('first page: offline');
await b.close();srv.close()})().catch(e=>{console.log(String(e).slice(0,300));process.exit(1)})
