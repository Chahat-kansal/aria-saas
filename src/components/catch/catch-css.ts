/**
 * CATCH-1 — the look. Forest #2D5240 + sage #7FB897, borderless glass, an orb that rises to catch.
 * Self-contained (MICRO-10's motion kit was not on main when this landed). Every animation is
 * switched off under prefers-reduced-motion: the file is simply there, instantly.
 */
export const CATCH_CSS = `
.ac-sr{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important;opacity:0!important}
.ac-pad{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:10px 14px;border-radius:16px;cursor:pointer;
  background:radial-gradient(120% 140% at 0% 0%,rgba(127,184,151,.16),rgba(45,82,64,.10) 55%,rgba(45,82,64,.04));color:inherit;font:inherit;font-size:13px;
  box-shadow:inset 0 0 0 1px rgba(127,184,151,.22);transition:box-shadow .2s ease,transform .2s ease}
.ac-pad:hover{box-shadow:inset 0 0 0 1px rgba(127,184,151,.5),0 6px 24px -10px rgba(127,184,151,.6)}
.ac-pad:focus-visible{outline:2px solid #7FB897;outline-offset:2px}
.ac-pad[aria-disabled=true]{opacity:.55;cursor:not-allowed}
.ac-pad-orb{flex:none;width:34px;height:34px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#d9f0e2,#7FB897 45%,#2D5240);box-shadow:0 0 18px rgba(127,184,151,.55);position:relative}
.ac-pad-orb::after{content:'';position:absolute;inset:-5px;border-radius:50%;border:1px solid rgba(127,184,151,.45);animation:ac-breathe 2.8s ease-in-out infinite}
.ac-pad-t{display:flex;flex-direction:column;gap:2px;min-width:0}
.ac-pad-t b{font-weight:600;font-size:13.5px}
.ac-pad-t span{opacity:.65;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.ac-veil{position:fixed;inset:0;z-index:2147483000;pointer-events:none;background:radial-gradient(60% 50% at 50% 70%,rgba(45,82,64,.35),rgba(8,14,11,.55));
  backdrop-filter:blur(3px) saturate(.9);-webkit-backdrop-filter:blur(3px) saturate(.9);animation:ac-fade .18s ease-out both}
.ac-catcher{position:fixed;left:50%;bottom:16vh;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:14px;color:#eaf5ee;text-align:center}
.ac-orb{width:96px;height:96px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ecfff3,#9fd0b3 35%,#7FB897 55%,#2D5240);
  box-shadow:0 0 60px 10px rgba(127,184,151,.55),inset 0 -8px 20px rgba(0,0,0,.25);animation:ac-rise .42s cubic-bezier(.2,1.4,.4,1) both;position:relative}
.ac-orb i{position:absolute;inset:0;border-radius:50%;border:2px solid rgba(127,184,151,.7);animation:ac-ripple 1.6s ease-out infinite}
.ac-orb i:nth-child(2){animation-delay:.53s}.ac-orb i:nth-child(3){animation-delay:1.06s}
.ac-catcher b{font-family:var(--font-fraunces,Fraunces),Georgia,serif;font-style:italic;font-size:22px;font-weight:500;letter-spacing:.2px;text-shadow:0 2px 16px rgba(0,0,0,.4)}
.ac-catcher span{font-size:13px;opacity:.8}

.ac-dock{position:fixed;z-index:2147483001;right:16px;bottom:16px;display:flex;flex-direction:column;gap:10px;width:min(340px,calc(100vw - 24px));pointer-events:none}
@media (max-width:640px){.ac-dock{right:12px;left:12px;width:auto;bottom:calc(12px + env(safe-area-inset-bottom))}}
.ac-card{pointer-events:auto;display:flex;gap:12px;align-items:flex-start;padding:12px;border-radius:18px;color:#eaf5ee;
  background:linear-gradient(160deg,rgba(32,52,42,.92),rgba(18,28,23,.94));box-shadow:0 18px 50px -18px rgba(0,0,0,.6),inset 0 0 0 1px rgba(127,184,151,.18);
  backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);animation:ac-land .5s cubic-bezier(.2,1.25,.35,1) both}
.ac-card[data-state=flying]{animation:ac-fly .52s cubic-bezier(.3,.9,.3,1) both}
.ac-thumb{flex:none;width:52px;height:52px;border-radius:14px;position:relative;display:grid;place-items:center;font-size:22px;background:rgba(127,184,151,.12);overflow:visible}
.ac-thumb img{width:100%;height:100%;object-fit:cover;border-radius:14px}
.ac-ring{position:absolute;inset:-4px;border-radius:17px;pointer-events:none}
.ac-card[data-state=catching] .ac-ring{background:conic-gradient(from var(--ac-a,0deg),transparent 0 55%,#7FB897 80%,transparent);
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;padding:2px;animation:ac-spin 1.1s linear infinite}
.ac-card[data-state=caught] .ac-ring{box-shadow:0 0 0 2px #7FB897,0 0 18px rgba(127,184,151,.6);animation:ac-glow 1s ease-out both}
.ac-card[data-state=error] .ac-ring{box-shadow:0 0 0 2px #e8a07a}
.ac-body{min-width:0;flex:1;display:flex;flex-direction:column;gap:3px}
.ac-name{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ac-meta{font-size:11.5px;opacity:.6}
.ac-say{font-family:var(--font-fraunces,Fraunces),Georgia,serif;font-style:italic;font-size:14px;color:#cfe9d9}
.ac-detail{font-size:11.5px;opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ac-err{font-size:12.5px;color:#f3c4a8;line-height:1.35}
.ac-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}
.ac-btn{all:unset;box-sizing:border-box;min-height:44px;padding:0 14px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;cursor:pointer;
  background:#7FB897;color:#10211a}
.ac-btn.ghost{background:rgba(127,184,151,.12);color:#cfe9d9}
.ac-btn:focus-visible{outline:2px solid #cfe9d9;outline-offset:2px}
.ac-x{all:unset;flex:none;width:44px;height:44px;margin:-10px -10px 0 0;display:grid;place-items:center;border-radius:12px;opacity:.6;cursor:pointer;font-size:16px}
.ac-x:focus-visible{outline:2px solid #7FB897}

.ac-scrim{position:fixed;inset:0;z-index:2147483002;background:rgba(6,10,8,.45);animation:ac-fade .2s ease-out both}
.ac-sheet{position:fixed;z-index:2147483003;left:50%;bottom:0;transform:translateX(-50%);width:min(560px,100vw);max-height:86vh;overflow:auto;color:#eaf5ee;
  padding:8px 16px calc(18px + env(safe-area-inset-bottom));border-radius:26px 26px 0 0;
  background:linear-gradient(170deg,rgba(34,56,45,.97),rgba(14,22,18,.98));box-shadow:0 -24px 60px -20px rgba(0,0,0,.7),inset 0 1px 0 rgba(127,184,151,.25);
  animation:ac-up .34s cubic-bezier(.2,1.1,.35,1) both;touch-action:pan-x}
@media (min-width:900px){.ac-sheet{bottom:24px;border-radius:26px}}
.ac-grab{display:block;width:100%;height:28px;border:0;background:none;cursor:grab;touch-action:none}
.ac-grab::before{content:'';display:block;margin:0 auto;width:44px;height:5px;border-radius:3px;background:rgba(234,245,238,.28)}
.ac-h{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin:0 2px 12px}
.ac-h b{font-family:var(--font-fraunces,Fraunces),Georgia,serif;font-style:italic;font-weight:500;font-size:21px}
.ac-h span{font-size:12px;opacity:.6}
.ac-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.ac-tile{all:unset;box-sizing:border-box;min-height:84px;padding:12px;border-radius:18px;display:flex;flex-direction:column;justify-content:space-between;gap:6px;cursor:pointer;
  background:rgba(127,184,151,.09);box-shadow:inset 0 0 0 1px rgba(127,184,151,.16);font-size:13px}
.ac-tile:hover{background:rgba(127,184,151,.16)}
.ac-tile:focus-visible{outline:2px solid #7FB897;outline-offset:2px}
.ac-tile em{font-style:normal;font-size:22px}
.ac-tile small{opacity:.6;font-size:11.5px}
.ac-cam{grid-column:1/-1;position:relative;border-radius:20px;overflow:hidden;background:#0b120e;aspect-ratio:4/3;max-height:46vh}
.ac-cam video{width:100%;height:100%;object-fit:cover;display:block}
.ac-snap{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);width:68px;height:68px;border-radius:50%;border:4px solid rgba(255,255,255,.9);background:rgba(127,184,151,.35);cursor:pointer}
.ac-snap:focus-visible{outline:3px solid #7FB897;outline-offset:3px}
.ac-strip-h{font-size:12px;opacity:.65;margin:16px 2px 8px}
.ac-strip{display:flex;gap:10px;overflow-x:auto;padding-bottom:4px;scroll-snap-type:x mandatory}
.ac-chip{all:unset;box-sizing:border-box;flex:none;scroll-snap-align:start;width:96px;min-height:96px;border-radius:16px;padding:8px;display:flex;flex-direction:column;justify-content:flex-end;gap:4px;cursor:pointer;
  background:rgba(127,184,151,.08) center/cover no-repeat;box-shadow:inset 0 0 0 1px rgba(127,184,151,.16);font-size:11px;position:relative;overflow:hidden}
.ac-chip span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 6px rgba(0,0,0,.8)}
.ac-chip:focus-visible{outline:2px solid #7FB897;outline-offset:2px}
.ac-hint{margin:14px 2px 0;font-size:12px;opacity:.55}
.ac-choose{position:fixed;z-index:2147483003;left:50%;bottom:calc(20px + env(safe-area-inset-bottom));transform:translateX(-50%);width:min(440px,calc(100vw - 24px));padding:16px;border-radius:22px;color:#eaf5ee;
  background:linear-gradient(170deg,rgba(34,56,45,.97),rgba(14,22,18,.98));box-shadow:0 24px 60px -20px rgba(0,0,0,.7);animation:ac-up .3s cubic-bezier(.2,1.1,.35,1) both}
.ac-choose b{display:block;font-family:var(--font-fraunces,Fraunces),Georgia,serif;font-style:italic;font-weight:500;font-size:19px;margin-bottom:10px}
.ac-choose .ac-row{flex-direction:column}
.ac-choose .ac-btn{width:100%;justify-content:flex-start}

@keyframes ac-fade{from{opacity:0}to{opacity:1}}
@keyframes ac-rise{from{transform:translateY(60px) scale(.6);opacity:0}to{transform:none;opacity:1}}
@keyframes ac-ripple{from{transform:scale(1);opacity:.8}to{transform:scale(2.4);opacity:0}}
@keyframes ac-breathe{0%,100%{transform:scale(1);opacity:.5}50%{transform:scale(1.12);opacity:1}}
@keyframes ac-land{from{transform:translateY(16px) scale(.96);opacity:0}to{transform:none;opacity:1}}
@keyframes ac-fly{from{transform:translate(var(--fx,0px),var(--fy,0px)) scale(.35) rotate(-6deg);opacity:.2}70%{transform:translate(0,-6px) scale(1.03)}to{transform:none;opacity:1}}
@keyframes ac-spin{to{--ac-a:360deg;transform:rotate(360deg)}}
@keyframes ac-glow{from{box-shadow:0 0 0 2px #7FB897,0 0 40px 6px rgba(127,184,151,.8)}}
@keyframes ac-up{from{transform:translate(-50%,40px);opacity:0}to{transform:translate(-50%,0);opacity:1}}
@media (prefers-reduced-motion:reduce){
  .ac-veil,.ac-orb,.ac-orb i,.ac-pad-orb::after,.ac-card,.ac-card[data-state=flying],.ac-card .ac-ring,.ac-sheet,.ac-scrim,.ac-choose{animation:none!important}
  .ac-orb i{display:none}
}
`
