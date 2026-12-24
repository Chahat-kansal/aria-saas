export const runtime = 'edge'
export const dynamic = 'force-dynamic'

import { supabaseAdmin } from '@/lib/supabase-admin'
import { domainList } from '@/lib/widget/origin'
import { publicOrigin } from '@/lib/public/site-url'
import { inkOn } from '@/lib/widget/ink'

export async function GET(
  _req: Request,
  { params }: { params: { api_key: string } }
) {
  const apiKey = params.api_key
  if (!apiKey) return new Response('// missing api_key', { headers: { 'Content-Type': 'application/javascript; charset=utf-8' } })

  // Verify api_key is valid and widget is enabled; also fetch chat_token for the emitted JS
  const { data: config } = await supabaseAdmin
    .from('widget_configs')
    .select('business_id, allowed_domain, bot_name, primary_color, greeting, enabled, chat_token')
    .eq('api_key', apiKey)
    .eq('enabled', true)
    .maybeSingle()

  if (!config) {
    return new Response('// Widget not found or disabled', {
      headers: { 'Content-Type': 'application/javascript; charset=utf-8' }
    })
  }

  // SECURITY-P1 (C-14) — the old .replace(/'/g, "\\'") only escaped single quotes; a bot_name
  // ending in a backslash (e.g. tenant-controlled input like `Foo\`) would escape the closing
  // quote itself and break out of the JS string literal, letting attacker-controlled trailing
  // content execute as script. JSON.stringify() produces a fully-escaped, self-contained JS string
  // literal (quotes, backslashes, newlines, everything) — this is the correct primitive for
  // interpolating an untrusted string into a JS source string, not manual char-class replacement.
  const botName = JSON.stringify(config.bot_name ?? 'Aria')
  // COLOR is concatenated as a RAW (unquoted) CSS value throughout the stylesheet below
  // ('background:' + COLOR + ...), so it can't be JSON.stringify()'d like the others (that would
  // embed literal quote characters into the CSS and break every rule using it). Instead validate
  // it's actually a hex color — the only shape that's ever valid there — and fall back otherwise.
  const rawColor = (config.primary_color as string | null) ?? '#1D9E75'
  const color = /^#[0-9a-fA-F]{3,8}$/.test(rawColor) ? rawColor : '#1D9E75'
  const greeting = JSON.stringify(config.greeting ?? 'Hi! How can I help you today?')
  const chatToken = JSON.stringify((config.chat_token as string | null) ?? '')
  // Always the www address: the bare one answers with a redirect, which a browser refuses to follow here.
  const baseUrl = JSON.stringify(publicOrigin())
  const { data: biz, error: readErr } = await supabaseAdmin.from('businesses').select('website').eq('id', config.business_id as string).maybeSingle()
  if (readErr) console.error('[widget/embed] read failed:', readErr.message)
  const domains = JSON.stringify([...domainList(config.allowed_domain as string | null, biz?.website as string | null), new URL(publicOrigin()).hostname.replace(/^www\./, '')])

  const js = `
(function() {
  if (window.__ariaWidget) return;
  window.__ariaWidget = true;

  // This chat only runs on its business's own website. Anywhere else, no bubble, and a note for whoever
  // installed it, instead of a chat that opens and then cannot answer.
  var DOMAINS = ${domains};
  var HOST = location.hostname.toLowerCase();
  if (!DOMAINS.some(function(d) { return HOST === d || HOST.slice(-(d.length + 1)) === '.' + d; })) {
    if (window.console) console.warn('Aria chat: ' + HOST + ' is not on the list of websites for this chat. Add it in Aria under Website chat, Security.');
    return;
  }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; }

  var CHAT_TOKEN = ${chatToken};
  var BOT_NAME = ${botName};
  var COLOR = '${color}';
  var INK = '${inkOn(color)}'; // words and icons on the shop's own colour: white, or dark when the colour is pale
  var GREETING = ${greeting};
  var BASE_URL = ${baseUrl};
  var conversationId = null;
  var messages = [];
  // The visitor id is what lets this browser read its own conversation, so it has to be hard to guess.
  var visitorId = store('aria_visitor_id') || (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
  store('aria_visitor_id', visitorId);
  var greeted = false;

  // ── Inject styles ─────────────────────────────────────────────────
  var style = document.createElement('style');
  style.textContent = [
    '#aria-widget-btn{position:fixed;bottom:24px;right:24px;width:56px;height:56px;border-radius:50%;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 24px rgba(0,0,0,0.25);z-index:99999;transition:transform 0.2s,box-shadow 0.2s;background:' + COLOR + '}',
    '#aria-widget-btn:hover{transform:scale(1.08);box-shadow:0 8px 32px rgba(0,0,0,0.3)}',
    '#aria-widget-btn svg{width:26px;height:26px;fill:' + INK + '}',
    '#aria-widget-badge{position:absolute;top:-4px;right:-4px;width:18px;height:18px;background:#ef4444;border-radius:50%;font-size:11px;font-weight:700;color:#fff;display:none;align-items:center;justify-content:center;border:2px solid #fff}',
    '#aria-widget-panel{position:fixed;bottom:92px;right:24px;width:360px;height:520px;border-radius:20px;background:#fff;box-shadow:0 16px 64px rgba(0,0,0,0.22);z-index:99998;display:none;flex-direction:column;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;transition:opacity 0.2s,transform 0.2s;opacity:0;transform:translateY(12px) scale(0.97)}',
    '#aria-widget-panel.open{display:flex;opacity:1;transform:translateY(0) scale(1)}',
    '@media(max-width:480px){#aria-widget-panel{width:calc(100vw - 16px);height:calc(100vh - 100px);height:calc(100dvh - 100px);bottom:88px;right:8px;box-sizing:border-box;border-radius:16px}}',
    '#aria-w-header{background:' + COLOR + ';color:' + INK + ';padding:10px 8px 10px 16px;display:flex;align-items:center;gap:10px;flex-shrink:0}',
    '#aria-w-avatar{width:36px;height:36px;border-radius:50%;background:rgba(255,255,255,0.2);display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0}',
    '#aria-w-name{color:inherit;font-weight:700;font-size:16px}',
    '#aria-w-status{color:inherit;font-size:13px}',
    '#aria-w-close{margin-left:auto;background:none;border:none;color:inherit;cursor:pointer;font-size:26px;line-height:1;width:44px;height:44px;padding:0;border-radius:8px}',
    '#aria-w-close:hover{background:rgba(255,255,255,0.15)}',
    '#aria-w-messages{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;scroll-behavior:smooth}',
    '#aria-w-messages::-webkit-scrollbar{width:4px}',
    '#aria-w-messages::-webkit-scrollbar-thumb{background:rgba(0,0,0,0.1);border-radius:2px}',
    '.aria-msg{max-width:82%;padding:10px 13px;border-radius:16px;font-size:15px;line-height:1.5;word-break:break-word}',
    '.aria-msg-bot{background:#f3f4f6;color:#111;border-bottom-left-radius:4px;align-self:flex-start}',
    '.aria-msg-user{background:' + COLOR + ';color:' + INK + ';border-bottom-right-radius:4px;align-self:flex-end}',
    '.aria-typing{display:flex;gap:5px;align-items:center;padding:10px 14px}',
    '.aria-dot{width:7px;height:7px;border-radius:50%;background:#9ca3af;animation:aria-bounce 1.2s infinite}',
    '.aria-dot:nth-child(2){animation-delay:0.2s}.aria-dot:nth-child(3){animation-delay:0.4s}',
    '@keyframes aria-bounce{0%,60%,100%{transform:translateY(0)}30%{transform:translateY(-6px)}}',
    '#aria-w-footer{padding:10px 12px;border-top:1px solid #f0f0f0;display:flex;gap:8px;flex-shrink:0;align-items:flex-end}',
    '#aria-w-input{flex:1;border:1.5px solid #e5e7eb;border-radius:12px;padding:10px 13px;font-size:16px;color:#111;background:#fff;font-family:inherit;box-sizing:border-box;resize:none;outline:none;max-height:100px;min-height:44px;transition:border-color 0.15s;line-height:1.45}',
    '#aria-w-input:focus{border-color:' + COLOR + '}',
    '#aria-w-send{width:44px;height:44px;border-radius:11px;background:' + COLOR + ';border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:opacity 0.15s}',
    '#aria-w-send:hover{opacity:0.85}',
    '#aria-w-send svg{width:18px;height:18px;fill:' + INK + '}',
    '#aria-w-powered{text-align:center;padding:4px 0 8px;font-size:12px;color:#666}',
    '#aria-w-powered a{color:#444;text-decoration:underline;font-weight:600}',
    '.aria-booking-card{background:linear-gradient(135deg,' + COLOR + '18,' + COLOR + '08);border:1.5px solid ' + COLOR + '33;border-radius:12px;padding:12px;margin-top:4px;font-size:14px;color:#111}',
    '.aria-booking-card strong{color:#111}',
  ].join('');
  document.head.appendChild(style);

  // ── Build DOM ─────────────────────────────────────────────────────
  var btn = document.createElement('button');
  btn.id = 'aria-widget-btn';
  btn.setAttribute('aria-label', 'Chat with us');
  btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-2 12H6v-2h12v2zm0-3H6V9h12v2zm0-3H6V6h12v2z"/></svg><div id="aria-widget-badge"></div>';
  document.body.appendChild(btn);

  var panel = document.createElement('div');
  panel.id = 'aria-widget-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Chat with ' + BOT_NAME);
  panel.innerHTML = [
    '<div id="aria-w-header">',
    '  <div id="aria-w-avatar">✦</div>',
    // SECURITY-P1 (C-14) — BOT_NAME is tenant-controlled input; it used to be concatenated
    // straight into this innerHTML string, so a crafted bot_name containing markup (e.g.
    // "<img src=x onerror=...>") would execute as HTML/script the moment innerHTML was assigned,
    // regardless of how safely BOT_NAME was JS-string-escaped above. The div is left empty here
    // and its text is set via .textContent below (DOM text nodes, never parsed as markup).
    '  <div><div id="aria-w-name"></div><div id="aria-w-status">● Online</div></div>',
    '  <button id="aria-w-close" aria-label="Close chat">×</button>',
    '</div>',
    '<div id="aria-w-messages" role="log" aria-live="polite"></div>',
    '<div id="aria-w-footer">',
    '  <textarea id="aria-w-input" placeholder="Type a message..." rows="1" aria-label="Chat message"></textarea>',
    '  <button id="aria-w-send" aria-label="Send message"><svg viewBox="0 0 24 24"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg></button>',
    '</div>',
    '<div id="aria-w-powered">Powered by <a href="https://www.ariaos.site" target="_blank" rel="noopener">Aria OS</a></div>',
  ].join('');
  document.body.appendChild(panel);
  document.getElementById('aria-w-name').textContent = BOT_NAME;

  var msgContainer = document.getElementById('aria-w-messages');
  var input = document.getElementById('aria-w-input');
  var isOpen = false;
  var sending = false;
  function badge() { return document.getElementById('aria-widget-badge'); } // the button's picture is redrawn, so look it up each time

  function addMsg(role, text, isBooking) {
    var div = document.createElement('div');
    div.className = 'aria-msg aria-msg-' + (role === 'user' ? 'user' : 'bot');
    if (isBooking) {
      div.innerHTML = text;
      div.className = '';
    } else {
      div.textContent = text;
    }
    msgContainer.appendChild(div);
    msgContainer.scrollTop = msgContainer.scrollHeight;
    return div;
  }

  function showTyping() {
    var t = document.createElement('div');
    t.className = 'aria-typing aria-msg-bot';
    t.innerHTML = '<div class="aria-dot"></div><div class="aria-dot"></div><div class="aria-dot"></div>';
    t.id = 'aria-typing';
    msgContainer.appendChild(t);
    msgContainer.scrollTop = msgContainer.scrollHeight;
  }
  function hideTyping() { var t = document.getElementById('aria-typing'); if (t) t.remove(); }

  function openPanel() {
    isOpen = true;
    panel.style.display = 'flex';
    setTimeout(function() { panel.classList.add('open'); input.focus(); }, 10);
    btn.setAttribute('aria-label', 'Close chat');
    btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>';
    if (messages.length === 0 && !greeted) {
      greeted = true;
      setTimeout(function() { addMsg('bot', GREETING); }, 300);
    }
  }

  function closePanel() {
    isOpen = false;
    panel.classList.remove('open');
    setTimeout(function() { if (!isOpen) panel.style.display = 'none'; }, 220);
    btn.setAttribute('aria-label', 'Chat with us');
    btn.focus();
    btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-2 12H6v-2h12v2zm0-3H6V9h12v2zm0-3H6V6h12v2z"/></svg><div id="aria-widget-badge" style="display:none"></div>';
  }

  btn.addEventListener('click', function() { isOpen ? closePanel() : openPanel(); });
  document.getElementById('aria-w-close').addEventListener('click', closePanel);
  panel.addEventListener('keydown', function(e) { if (e.key === 'Escape') closePanel(); });

  async function sendMessage() {
    var text = input.value.trim();
    if (!text || sending) return;
    sending = true;
    input.value = ''; input.style.height = '44px';
    addMsg('user', text);
    messages.push({ role: 'user', content: text });
    showTyping();

    try {
      var res = await fetch(BASE_URL + '/api/public/widget/chat?w=' + encodeURIComponent(CHAT_TOKEN), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_token: CHAT_TOKEN,
          message: text,
          conversation_id: conversationId,
          visitor_id: visitorId,
          messages: messages.slice(-8),
        }),
      });
      var data = await res.json();
      hideTyping();

      if (data.reply) {
        addMsg('bot', data.reply);
        messages.push({ role: 'assistant', content: data.reply });
        if (data.conversation_id) conversationId = data.conversation_id;

        // Show booking confirmation card
        if (data.booking_created) {
          var card = document.createElement('div');
          card.className = 'aria-booking-card';
          card.innerHTML = '<strong>✅ Appointment booked</strong><br>See you then!';
          msgContainer.appendChild(card);
          msgContainer.scrollTop = msgContainer.scrollHeight;
        }
      } else {
        failed(text, 'Sorry, something went wrong. Your message is back in the box, so you can send it again.');
      }
    } catch(e) {
      hideTyping();
      failed(text, 'That did not send. Check your internet. Your message is back in the box, so you can send it again.');
    }
    sending = false;
  }
  // A message that got no answer is not lost: it goes back in the box, unless the person is already writing another.
  function failed(text, words) {
    addMsg('bot', words);
    if (messages.length && messages[messages.length - 1].role === 'user') messages.pop();
    if (!input.value) input.value = text;
  }

  // INBOX-1 — replies a person sends from the Aria inbox appear here while the chat is open.
  var lastTeamAt = new Date().toISOString();
  setInterval(async function() {
    if (!isOpen || !conversationId) return;
    try {
      var r = await fetch(BASE_URL + '/api/public/widget/thread?chat_token=' + encodeURIComponent(CHAT_TOKEN) + '&conversation_id=' + encodeURIComponent(conversationId) + '&visitor_id=' + encodeURIComponent(visitorId) + '&since=' + encodeURIComponent(lastTeamAt));
      if (!r.ok) return;
      var d = await r.json();
      (d.messages || []).forEach(function(m) {
        addMsg('bot', m.content);
        messages.push({ role: 'assistant', content: m.content });
        if (m.at > lastTeamAt) lastTeamAt = m.at;
      });
    } catch (e) {}
  }, 10000);

  document.getElementById('aria-w-send').addEventListener('click', sendMessage);
  input.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
  input.addEventListener('input', function() {
    this.style.height = '44px';
    this.style.height = Math.min(this.scrollHeight, 100) + 'px';
  });

  // ── Auto-open hint after 8 seconds (first visit only) ─────────────
  if (!store('aria_widget_seen')) {
    setTimeout(function() {
      if (!isOpen) {
        badge().textContent = '1';
        badge().style.display = 'flex';
        store('aria_widget_seen', '1');
      }
    }, 8000);
  }
})();
`

  return new Response(js, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'Access-Control-Allow-Origin': '*',
    }
  })
}
