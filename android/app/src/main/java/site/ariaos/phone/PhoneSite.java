package site.ariaos.phone;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.SystemClock;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * ARIA-PHONE-8: a real website on this phone, that Aria uses in front of the owner. It lies BEHIND Aria's own page, which turns to glass
 * over it, so her character can stand on its buttons; a touch in the glass goes through to the website, so he can always do it himself.
 *
 * The website gets nothing of Aria's: no message port, no camera, no location, and only a file he picks himself. Aria's page cannot run code of its own in it either,
 * only the few fixed verbs below, and a password or card box is refused here as well as in the page. Aria's own address never opens in it.
 */
@SuppressLint("SetJavaScriptEnabled")
final class PhoneSite {
  private final Activity a;
  private final FrameLayout root;
  private final WebView web;
  private WebView site;
  private String look;
  private int top = 0, height = 0;
  private boolean through = false;
  private Consumer<Object> opening;

  /** What only the app itself can do for a website: his file picker and his downloads. */
  interface Host { boolean pick(android.webkit.ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams p); void save(String url, String ua, String disposition, String mime); }
  private final Host host;
  PhoneSite(Activity a, FrameLayout root, WebView web, Host host) {
    this.a = a; this.root = root; this.web = web; this.host = host;
    web.setOnTouchListener((v, e) -> pass(e));
  }
  private float d() { return a.getResources().getDisplayMetrics().density; }

  private static boolean plain(Uri u) {
    String h = u.getHost();
    return "https".equals(u.getScheme()) && h != null && h.contains(".") && u.getUserInfo() == null && !h.matches("[0-9.]+") && !h.contains(":") && !h.endsWith(".local") && !h.endsWith(".internal") && !Aria.isOurs(u);
  }

  /** A finger that lands in the glass belongs to the website until it lifts. */
  private boolean pass(MotionEvent e) {
    if (site == null) return false;
    if (e.getActionMasked() == MotionEvent.ACTION_DOWN) { through = e.getY() >= top && e.getY() < top + height; if (through) site.requestFocus(); else web.requestFocus(); }
    if (!through) return false;
    MotionEvent m = MotionEvent.obtain(e);
    m.offsetLocation(0, -top);
    site.dispatchTouchEvent(m);
    m.recycle();
    return true;
  }

  void handle(String cmd, Object arg, Consumer<Object> done) {
    try {
      if ("siteClose".equals(cmd)) { close(); done.accept(true); return; }
      JSONObject o = arg instanceof JSONObject ? (JSONObject) arg : new JSONObject();
      if ("siteOpen".equals(cmd)) { open(o, done); return; }
      if (site == null) { done.accept(null); return; }
      int n = arg instanceof Number ? ((Number) arg).intValue() : o.optInt("n", -1);
      // the control, and how far its own frame is from the corner of the page: it can sit inside a frame or a closed-off part (look.js numbers those too)
      String el = "(function f(d,x,y,k){var e=d.querySelector('[data-aria-n=\"" + n + "\"]');if(e){e.__ariaAt=[x,y];return e}if(k>3)return null;var l=d.querySelectorAll('*');for(var i=0;i<l.length;i++){var h=l[i],r=null;if(h.shadowRoot)r=f(h.shadowRoot,x,y,k+1);else if(h.tagName==='IFRAME'){var c=null;try{c=h.contentDocument}catch(_){}if(c){var b=h.getBoundingClientRect();r=f(c,x+b.left,y+b.top,k+1)}}if(r)return r}return null})(document,0,0,0)";
      String box = "var q=e.getBoundingClientRect(),o=e.__ariaAt||[0,0],r={left:q.left+o[0],top:q.top+o[1],width:q.width,height:q.height};";
      switch (cmd) {
        case "siteRead": js("(function(){window.__ariaDeep=1;var r=" + look() + ";r.url=location.href;return r})()", done); return;
        case "siteSpot": js("(function(){var e=" + el + ";if(!e)return null;e.scrollIntoView({block:'center'});e=" + el + ";" + box + "var v=visualViewport,k=" + wide() + "/v.width;return{l:(r.left-v.offsetLeft)*k,t:(r.top-v.offsetTop)*k,w:r.width*k,h:r.height*k}})()", done); return;
        case "siteWords": js("(function(){var e=" + el + ";return e?(e.innerText||e.value||e.getAttribute('aria-label')||'').replace(/\\s+/g,' ').trim():''})()", done); return;
        case "sitePress":
          js("(function(){var e=" + el + ";if(!e)return null;" + box + "var x=r.left+r.width/2,y=r.top+Math.min(r.height/2,r.height-2),g=e.getRootNode(),t=(g.elementFromPoint?g:document).elementFromPoint(x-o[0],y-o[1]);return t&&(e.contains(t)||t.contains(e))?{x:(x-visualViewport.offsetLeft)*" + wide() + "/visualViewport.width,y:(y-visualViewport.offsetTop)*" + wide() + "/visualViewport.width}:(e.click(),{x:-1,y:-1})})()", r -> {
            if (!(r instanceof JSONObject)) { done.accept(null); return; }
            double x = ((JSONObject) r).optDouble("x"), y = ((JSONObject) r).optDouble("y");
            if (x >= 0) tap((float) (x * d()), (float) (y * d()));
            done.accept(true);
          });
          return;
        case "siteType":
          js("(function(t){var e=" + el + ";if(!e)return false;var k=[((e.labels&&e.labels[0])||e.previousElementSibling||{}).textContent,e.type,e.name,e.id,e.autocomplete,e.placeholder,e.getAttribute('aria-label')].join(' ');if(e.type==='password'||/pass(word|code|port)|card.?(number|no)|cvv|cvc|cc-|security.?code|\\bbsb\\b/i.test(k))return false;e.focus();"
              + "var w=e.ownerDocument.defaultView;if(e.isContentEditable){e.textContent=t}else{var P=e.tagName==='TEXTAREA'?w.HTMLTextAreaElement:w.HTMLInputElement;Object.getOwnPropertyDescriptor(P.prototype,'value').set.call(e,t)}e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})(" + JSONObject.quote(o.optString("text")) + ")", r -> {
            if (Boolean.TRUE.equals(r) && o.optBoolean("enter")) for (int k : new int[]{KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP}) site.dispatchKeyEvent(new KeyEvent(k, KeyEvent.KEYCODE_ENTER));
            done.accept(r);
          });
          return;
        case "siteSelect": js("(function(t){var e=" + el + ";if(!e||!e.options)return false;var l=[].slice.call(e.options),h=l.filter(function(x){return x.text.trim().toLowerCase()===t})[0]||l.filter(function(x){return x.text.toLowerCase().indexOf(t)>=0})[0];if(!h)return false;e.value=h.value;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})(" + JSONObject.quote(o.optString("text").toLowerCase(java.util.Locale.ROOT)) + ")", done); return;
        case "siteScroll": js(o.optBoolean("top") ? "(window.scrollTo({top:0,behavior:'smooth'}),true)" : "(window.scrollBy({top:innerHeight*.8,behavior:'smooth'}),true)", done); return;
        case "siteReload": site.reload(); done.accept(true); return;
        case "sitePlace": place(o); done.accept(true); return;
        case "siteBack": if (site.canGoBack()) site.goBack(); done.accept(true); return;
        default: done.accept(null);
      }
    } catch (RuntimeException | IOException e) { done.accept(null); }
  }

  private void tap(float x, float y) {
    long t = SystemClock.uptimeMillis();
    for (int k : new int[]{MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) { MotionEvent m = MotionEvent.obtain(t, t + (k == MotionEvent.ACTION_UP ? 60 : 0), k, x, y, 0); m.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN); site.dispatchTouchEvent(m); m.recycle(); }
  }
  /** How wide the website is on Aria's own ruler. A site made for a computer is shown smaller, so its own numbers are not the phone's. */
  private float wide() { return site.getWidth() / d(); }
  private String look() throws IOException {
    if (look == null) try (InputStream in = a.getAssets().open("look.js")) { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192]; for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n); look = new String(o.toByteArray(), StandardCharsets.UTF_8); }
    return look;
  }
  private void js(String code, Consumer<Object> done) {
    site.evaluateJavascript(code, r -> { Object v = null; try { v = new JSONTokener(r == null ? "null" : r).nextValue(); } catch (JSONException ignored) { /* nothing */ } done.accept(v == JSONObject.NULL ? null : v); });
  }

  private void open(JSONObject o, Consumer<Object> done) {
    Uri u = Uri.parse(o.optString("url"));
    if (!plain(u)) { done.accept(null); return; }
    if (site == null) make();
    place(o);
    web.setBackgroundColor(Color.TRANSPARENT);
    if (opening != null) opening.accept(true);
    opening = done;
    final Consumer<Object> mine = done;
    site.postDelayed(() -> { if (opening == mine) { opening = null; mine.accept(true); } }, 20_000); // a page that never finishes can still be read
    site.loadUrl(u.toString());
  }
  /** Where the glass is, in Aria's own page. It moves when her strip grows or the keyboard comes up. */
  private void place(JSONObject o) {
    int t = Math.round((float) o.optDouble("t", 0) * d()), h = Math.round((float) o.optDouble("h", 300) * d());
    if (site == null || (t == top && h == height)) return;
    top = t; height = h;
    FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, height);
    p.topMargin = top;
    site.setLayoutParams(p);
  }
  /** Tells Aria's page where the website is now, so the address is always the true one. */
  private void tell(WebView v) {
    if (v != site || v.getUrl() == null) return;
    web.evaluateJavascript("window.dispatchEvent(new CustomEvent('aria-site',{detail:{url:" + JSONObject.quote(v.getUrl()) + ",title:" + JSONObject.quote(String.valueOf(v.getTitle())) + "}}))", null);
  }
  private void make() {
    site = new WebView(a);
    WebSettings s = site.getSettings();
    s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW); s.setMediaPlaybackRequiresUserGesture(true); s.setSupportMultipleWindows(false);
    s.setUseWideViewPort(true); s.setLoadWithOverviewMode(true);
    CookieManager.getInstance().setAcceptThirdPartyCookies(site, false);
    site.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return r.isForMainFrame() && !plain(r.getUrl()); }
      @Override public void onPageFinished(WebView v, String url) { Consumer<Object> f = opening; opening = null; if (f != null) f.accept(true); tell(v); CookieManager.getInstance().flush(); }
      @Override public void doUpdateVisitedHistory(WebView v, String url, boolean again) { tell(v); }
      @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail x) { close(); return true; }
    });
    site.setWebChromeClient(new WebChromeClient() {
      @Override public void onPermissionRequest(PermissionRequest r) { r.deny(); }
      // he picks the file himself, in Android's own picker. She cannot choose one
      @Override public boolean onShowFileChooser(WebView v, android.webkit.ValueCallback<Uri[]> cb, FileChooserParams p) { return host.pick(cb, p); }
      @Override public void onGeolocationPermissionsShowPrompt(String o, GeolocationPermissions.Callback cb) { cb.invoke(o, false, false); }
      // "Are you sure?" while she is the one pressing is answered no; his own touch gets the question
      @Override public boolean onJsConfirm(WebView v, String url, String msg, JsResult r) { if (through) return false; r.cancel(); return true; }
    });
    site.setDownloadListener((url, ua, disposition, mime, len) -> host.save(url, ua, disposition, mime));
    root.addView(site, 0);
  }
  /** One page back on the website, when there is one. */
  boolean back() { if (site == null || !site.canGoBack()) return false; site.goBack(); return true; }
  void close() {
    if (site == null) return;
    web.setBackgroundColor(Color.parseColor("#06070D"));
    WebView s = site; site = null; top = height = 0; through = false; opening = null;
    root.removeView(s); s.stopLoading(); s.destroy();
  }
  void end() { close(); }
}
