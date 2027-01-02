package site.ariaos.phone;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.app.role.RoleManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Color;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.File;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The Android shell around Aria's phone home screen. The screen itself is the web page /owner/&lt;shop&gt;/phone,
 * so a fix to Aria reaches every phone without an update. This class only adds what a web page cannot do:
 * list and open the phone's real apps, be the home screen, and take a photo.
 *
 * The structure (a WebView home screen with a message bridge) follows Bridge Launcher, MIT, (c) 2023 Tored.
 * No code was copied, and unlike it: the bridge answers ONLY Aria's own address, and there is no file,
 * accessibility or device-admin access.
 */
public class MainActivity extends Activity {
  static volatile boolean visible = false;
  private static final int PICK = 1, SHOOT = 2, ROLE = 3, PERM_SHOOT = 10, PERM_PAGE = 11, PERM_NOTE = 12, PERM_LATER = 13, HEAR = 4;

  private WebView web;
  private FrameLayout root;
  private View offline;
  private ValueCallback<Uri[]> files;
  private Uri photo;
  private PermissionRequest pageAsk;
  private Insets bars = Insets.NONE;
  private int keyboard = 0;
  private boolean torch = false, darkIcons = false, assistWaiting = false;
  /** One question at a time waits for Android's own screen: a permission, or listening. */
  private androidx.webkit.JavaScriptReplyProxy laterTo;
  private int laterId;
  private String laterName;
  private PhoneVoice voice;
  private PhoneSite site;
  private final ExecutorService work = Executors.newSingleThreadExecutor();

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    root = new FrameLayout(this);
    root.setBackgroundColor(Color.parseColor("#06070D"));
    web = new WebView(this);
    web.setBackgroundColor(Color.parseColor("#06070D"));
    root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    setContentView(root);
    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
    ViewCompat.setOnApplyWindowInsetsListener(root, (v, in) -> {
      bars = in.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
      keyboard = in.getInsets(WindowInsetsCompat.Type.ime()).bottom;
      fitBars();
      return WindowInsetsCompat.CONSUMED;
    });
    voice = new PhoneVoice(this, words -> web.evaluateJavascript("window.dispatchEvent(new CustomEvent('aria-part',{detail:" + JSONObject.quote(words) + "}))", null));
    site = new PhoneSite(this, root, web, new PhoneSite.Host() {
      @Override public boolean pick(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams p) { return pickFile(cb, p); }
      @Override public void save(String url, String ua, String disposition, String mime) { download(url, ua, disposition, mime, true); }
    });
    setUpWeb();
    if (Aria.prefs(this).getBoolean("awake", false)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    assistWaiting = b == null && Intent.ACTION_ASSIST.equals(getIntent().getAction());
    if (b == null || web.restoreState(b) == null) web.loadUrl(Aria.home());
  }

  private void setUpWeb() {
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setMediaPlaybackRequiresUserGesture(false); // her own voice answers without a tap. Only Aria's pages are ever in this view
    CookieManager.getInstance().setAcceptCookie(true);
    WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
    if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION))
      WebSettingsCompat.setWebAuthenticationSupport(s, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP);

    // Android itself keeps this object away from every other site, including one opened inside a frame.
    if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
      Set<String> origins = new HashSet<>();
      origins.add("https://ariaos.site");
      origins.add("https://www.ariaos.site");
      origins.add(Aria.BASE);
      WebViewCompat.addWebMessageListener(web, "AriaPhone", origins, (view, msg, origin, mainFrame, reply) -> {
        if (!mainFrame || !Aria.isOurs(origin) || msg.getData() == null) return;
        final JSONObject m;
        try { m = new JSONObject(msg.getData()); } catch (JSONException e) { return; }
        final int id = m.optInt("id");
        if ("apps".equals(m.optString("cmd"))) {
          work.execute(() -> { Object r = apps(); runOnUiThread(() -> answer(reply, id, r)); });
        } else if (!later(m.optString("cmd"), m.opt("arg"), reply, id)) answer(reply, id, handle(m.optString("cmd"), m.opt("arg")));
      });
    }

    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (Aria.isOurs(u)) return false;
        if (!r.isForMainFrame()) return false;
        // Google refuses to sign anyone in inside an app's web view, and its browser sign-in cannot come back here yet.
        if (u.getPath() != null && u.getPath().endsWith("/auth/v1/authorize")) {
          android.widget.Toast.makeText(MainActivity.this, R.string.use_email, android.widget.Toast.LENGTH_LONG).show();
          return true;
        }
        String sc = u.getScheme();
        // Only plain links leave the app. An "intent:" link could start any screen of any app, so it is dropped.
        if ("https".equals(sc) || "http".equals(sc) || "tel".equals(sc) || "sms".equals(sc) || "mailto".equals(sc) || "geo".equals(sc))
          PhoneApps.start(MainActivity.this, new Intent("tel".equals(sc) ? Intent.ACTION_DIAL : Intent.ACTION_VIEW, u));
        return true;
      }
      // Aria moves between its pages without loading a new one, so this is where a change of screen shows.
      @Override public void doUpdateVisitedHistory(WebView v, String url, boolean again) { fitBars(); }
      @Override public void onPageFinished(WebView v, String url) {
        fitBars();
        // the page needs a moment after loading before it can hear anything
        if (assistWaiting && onPhoneScreen()) { assistWaiting = false; v.postDelayed(MainActivity.this::assist, 1200); }
      }
      @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap f) { if (offline != null) { root.removeView(offline); offline = null; } }
      @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) showOffline(); }
      @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { recreate(); return true; }
    });

    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) { return pickFile(cb, p); }
      @Override public void onPermissionRequest(PermissionRequest r) {
        runOnUiThread(() -> {
          if (!Aria.isOurs(r.getOrigin())) { r.deny(); return; }
          List<String> need = new ArrayList<>();
          for (String x : r.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x)) need.add(Manifest.permission.CAMERA);
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(x)) need.add(Manifest.permission.RECORD_AUDIO);
          }
          if (need.isEmpty()) { r.deny(); return; }
          boolean all = true;
          for (String n : need) all &= checkSelfPermission(n) == PackageManager.PERMISSION_GRANTED;
          if (all) { r.grant(r.getResources()); return; }
          pageAsk = r;
          requestPermissions(need.toArray(new String[0]), PERM_PAGE);
        });
      }
      @Override public void onGeolocationPermissionsShowPrompt(String o, GeolocationPermissions.Callback cb) { cb.invoke(o, false, false); }
    });

    web.setDownloadListener((url, ua, disposition, mime, len) -> download(url, ua, disposition, mime, Aria.isOurs(Uri.parse(url))));
  }
  private boolean pickFile(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams p) {
    if (files != null) files.onReceiveValue(null);
    files = cb;
    if (p.isCaptureEnabled()) {
      if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) shoot();
      else requestPermissions(new String[]{Manifest.permission.CAMERA}, PERM_SHOOT);
    } else {
      try { startActivityForResult(p.createIntent(), PICK); } catch (RuntimeException e) { done(null); }
    }
    return true;
  }
  /** The website's own sign-in goes along only to that same address, so an invoice behind a login arrives as the invoice. */
  private void download(String url, String ua, String disposition, String mime, boolean signedIn) {
    Uri u = Uri.parse(url);
    if (!"https".equals(u.getScheme())) return;
    DownloadManager.Request q = new DownloadManager.Request(u).setMimeType(mime)
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
    String cookie = signedIn ? CookieManager.getInstance().getCookie(url) : null;
    if (cookie != null) q.addRequestHeader("Cookie", cookie);
    if (ua != null) q.addRequestHeader("User-Agent", ua);
    q.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, URLUtil.guessFileName(url, disposition, mime));
    getSystemService(DownloadManager.class).enqueue(q);
  }

  /* ── what the page may ask for ── */
  private Object handle(String cmd, Object arg) {
    String s = arg instanceof String ? (String) arg : "";
    switch (cmd) {
      case "open": return PhoneApps.open(this, s);
      case "link": return link(s);
      case "isHome": return isHome();
      case "setHome": askHome(); return true;
      case "can": { JSONArray c = new JSONArray(); c.put("panel"); c.put("level"); c.put("system"); c.put("site"); if (voice.canHear()) c.put("voice"); if (torchId() != null) c.put("torch"); return c; }
      case "torchOn": return torch;
      case "torch": return setTorch(!torch);
      case "panel": return panel(s);
      case "bars": darkIcons = "dark".equals(s); fitBars(); return true;
      case "net": return net();
      case "levels": return levels();
      case "level":
        if (arg instanceof JSONObject) setLevel(((JSONObject) arg).optString("which"), ((JSONObject) arg).optInt("value"));
        return true;
      case "about": return PhoneSystem.about(this, isHome());
      case "page": return PhoneSystem.page(this, s);
      case "appInfo": return PhoneSystem.appInfo(this, s);
      case "alarm": return arg instanceof JSONObject && PhoneSystem.alarm(this, (JSONObject) arg);
      case "timer": return arg instanceof JSONObject && PhoneSystem.timer(this, (JSONObject) arg);
      case "event": return arg instanceof JSONObject && PhoneSystem.event(this, (JSONObject) arg);
      case "navigate": return PhoneSystem.navigate(this, s);
      case "play": return PhoneSystem.play(this, s);
      case "askAssistant": return PhoneSystem.askAssistant(this);
      case "awake":
        if (Boolean.TRUE.equals(arg)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        Aria.prefs(this).edit().putBoolean("awake", Boolean.TRUE.equals(arg)).apply();
        return true;
      case "hush": voice.hush(); return true;
      case "hearStop": voice.hearStop(); return true;
      case "clearCache": web.clearCache(true); return true;
      case "watch":
        if (arg instanceof JSONObject) {
          JSONObject o = (JSONObject) arg;
          DecisionCheck.watch(this, o.optString("business_id"), o.optString("slug"));
          if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
              && !Aria.prefs(this).getBoolean("asked_notes", false)) {
            Aria.prefs(this).edit().putBoolean("asked_notes", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, PERM_NOTE);
          }
        }
        return true;
      default: return null;
    }
  }

  /* ── the phone's own switches. An app may not turn Wi-Fi on by itself, so Android's own panel is opened for it. ── */
  private String torchId() {
    CameraManager m = getSystemService(CameraManager.class);
    if (m == null) return null;
    try { for (String id : m.getCameraIdList()) if (Boolean.TRUE.equals(m.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE))) return id; }
    catch (CameraAccessException | RuntimeException ignored) { /* no camera to ask */ }
    return null;
  }
  private boolean setTorch(boolean on) {
    String id = torchId();
    if (id != null) try { getSystemService(CameraManager.class).setTorchMode(id, on); torch = on; } catch (CameraAccessException | RuntimeException ignored) { /* the camera is in use: it stays as it was */ }
    return torch;
  }
  private boolean panel(String which) {
    boolean panels = Build.VERSION.SDK_INT >= 29;
    switch (which) {
      case "internet": return PhoneApps.start(this, new Intent(panels ? Settings.Panel.ACTION_INTERNET_CONNECTIVITY : Settings.ACTION_WIRELESS_SETTINGS));
      case "bluetooth": return PhoneApps.start(this, new Intent(Settings.ACTION_BLUETOOTH_SETTINGS));
      case "sound": return PhoneApps.start(this, new Intent(panels ? Settings.Panel.ACTION_VOLUME : Settings.ACTION_SOUND_SETTINGS));
      case "settings": return PhoneApps.start(this, new Intent(Settings.ACTION_SETTINGS));
      default: return false;
    }
  }

  /** What is on, as Android itself reports it. */
  private JSONObject net() {
    boolean wifi = false, mobile = false;
    ConnectivityManager cm = getSystemService(ConnectivityManager.class);
    NetworkCapabilities n = cm == null ? null : cm.getNetworkCapabilities(cm.getActiveNetwork());
    if (n != null) { wifi = n.hasTransport(NetworkCapabilities.TRANSPORT_WIFI); mobile = n.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR); }
    JSONObject o = new JSONObject();
    try { o.put("wifi", wifi).put("mobile", mobile).put("bluetooth", Settings.Global.getInt(getContentResolver(), "bluetooth_on", 0) == 1); } catch (JSONException ignored) { /* plain booleans */ }
    return o;
  }
  /** Brightness is changed for Aria's own screen only: changing the whole phone's needs a permission this does not ask for. */
  private JSONObject levels() {
    AudioManager am = getSystemService(AudioManager.class);
    float b = getWindow().getAttributes().screenBrightness;
    if (b < 0) b = Settings.System.getInt(getContentResolver(), Settings.System.SCREEN_BRIGHTNESS, 128) / 255f;
    JSONObject o = new JSONObject();
    try { o.put("bright", Math.min(100, Math.round(b * 100))).put("volume", am == null ? 0 : Math.round(100f * am.getStreamVolume(AudioManager.STREAM_MUSIC) / am.getStreamMaxVolume(AudioManager.STREAM_MUSIC))); } catch (JSONException ignored) { /* plain numbers */ }
    return o;
  }
  private void setLevel(String which, int v) {
    float p = Math.max(0, Math.min(100, v)) / 100f;
    if ("bright".equals(which)) { WindowManager.LayoutParams a = getWindow().getAttributes(); a.screenBrightness = Math.max(.02f, p); getWindow().setAttributes(a); }
    PhoneSystem.volume(this, which, v);
  }

  private boolean link(String id) {
    switch (id) {
      case "sys-phone": return PhoneApps.start(this, new Intent(Intent.ACTION_DIAL));
      case "sys-sms": return PhoneApps.start(this, Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_MESSAGING));
      case "sys-mail": return PhoneApps.start(this, Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_EMAIL));
      case "sys-calendar": return PhoneApps.start(this, Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_CALENDAR));
      case "sys-maps": return PhoneApps.start(this, Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_MAPS));
      case "sys-web": return PhoneApps.start(this, Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_BROWSER));
      default: return false;
    }
  }

  /* ── what needs one of Android's own screens first ── */
  private boolean later(String cmd, Object raw, androidx.webkit.JavaScriptReplyProxy reply, int id) {
    String arg = raw instanceof String ? (String) raw : "";
    if (cmd.startsWith("site")) { site.handle(cmd, raw, r -> runOnUiThread(() -> answer(reply, id, r))); return true; }
    if ("speak".equals(cmd)) { JSONObject o = raw instanceof JSONObject ? (JSONObject) raw : new JSONObject(); voice.speak(o.optString("text"), (float) o.optDouble("rate", 1), ok -> runOnUiThread(() -> answer(reply, id, ok))); return true; }
    if ("hear".equals(cmd)) {
      if (PhoneSystem.may(this, "mic")) { voice.hear(t -> answer(reply, id, t == null ? JSONObject.NULL : t)); return true; }
      settle(JSONObject.NULL);
      laterTo = reply; laterId = id; laterName = "#hear";
      requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, PERM_LATER);
      return true;
    }
    if ("listen".equals(cmd)) {
      settle(JSONObject.NULL);
      Intent i = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, "en-AU").putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, getString(R.string.say));
      try { startActivityForResult(i, HEAR); } catch (RuntimeException e) { return false; } // no speech on this phone: the page is told null
      laterTo = reply; laterId = id; laterName = null;
      return true;
    }
    if ("contacts".equals(cmd)) {
      if (PhoneSystem.may(this, "contacts")) { work.execute(() -> { Object r = PhoneSystem.contacts(this, arg); runOnUiThread(() -> answer(reply, id, r)); }); return true; }
      settle(JSONObject.NULL);
      laterTo = reply; laterId = id; laterName = arg;
      requestPermissions(new String[]{Manifest.permission.READ_CONTACTS}, PERM_LATER);
      return true;
    }
    if ("permit".equals(cmd)) {
      String p = PhoneSystem.permission(arg);
      // Android stops showing the question after two refusals; its own page is the only way then
      if (p == null || Aria.prefs(this).getInt("refused_" + arg, 0) >= 2) { answer(reply, id, PhoneSystem.page(this, "ariaperms")); return true; }
      settle(JSONObject.NULL);
      laterTo = reply; laterId = id; laterName = null;
      Aria.prefs(this).edit().putInt("refused_" + arg, Aria.prefs(this).getInt("refused_" + arg, 0) + 1).apply();
      requestPermissions(new String[]{p}, PERM_LATER);
      return true;
    }
    return false;
  }
  private void settle(Object r) { if (laterTo != null) answer(laterTo, laterId, r); laterTo = null; laterName = null; }

  private static void answer(androidx.webkit.JavaScriptReplyProxy reply, int id, Object result) {
    try { reply.postMessage(new JSONObject().put("id", id).put("result", result == null ? JSONObject.NULL : result).toString()); }
    catch (JSONException ignored) { /* the page's own timeout answers it */ }
  }

  private JSONArray apps() {
    JSONArray out = new JSONArray();
    for (PhoneApps.App a : PhoneApps.list(this)) {
      try { out.put(new JSONObject().put("pkg", a.pkg).put("label", a.label).put("icon", PhoneApps.icon(this, a))); }
      catch (JSONException | RuntimeException ignored) { /* one broken icon must not hide the rest */ }
    }
    return out;
  }

  private boolean isHome() {
    ResolveInfo r = getPackageManager().resolveActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY);
    return r != null && r.activityInfo != null && getPackageName().equals(r.activityInfo.packageName);
  }

  private void askHome() {
    if (Build.VERSION.SDK_INT >= 29) {
      RoleManager rm = getSystemService(RoleManager.class);
      if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_HOME) && !rm.isRoleHeld(RoleManager.ROLE_HOME)) {
        startActivityForResult(rm.createRequestRoleIntent(RoleManager.ROLE_HOME), ROLE);
        return;
      }
    }
    PhoneApps.start(this, new Intent(Settings.ACTION_HOME_SETTINGS));
  }

  /** As the phone's home screen this must never be a dead end: with no connection the real apps are still one tap away. */
  private void showOffline() {
    if (offline != null) return;
    LinearLayout col = new LinearLayout(this);
    col.setOrientation(LinearLayout.VERTICAL);
    col.setBackgroundColor(Color.parseColor("#06070D"));
    int p = Math.round(20 * getResources().getDisplayMetrics().density);
    col.setPadding(p, p, p, 0);
    TextView t = new TextView(this);
    t.setText(R.string.offline);
    t.setTextSize(18);
    t.setTextColor(Color.WHITE);
    Button again = new Button(this);
    again.setText(R.string.retry);
    again.setOnClickListener(v -> web.loadUrl(Aria.home()));
    final List<PhoneApps.App> apps = PhoneApps.list(this);
    List<String> names = new ArrayList<>();
    for (PhoneApps.App a : apps) names.add(a.label);
    ListView list = new ListView(this);
    list.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_list_item_1, names));
    list.setOnItemClickListener((par, v, i, l) -> PhoneApps.open(this, apps.get(i).pkg));
    col.addView(t);
    col.addView(again);
    col.addView(list, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
    offline = col;
    fitBars();
    root.addView(col, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
  }

  /* ── photos and files ── */
  private void shoot() {
    File dir = new File(getCacheDir(), "photos");
    //noinspection ResultOfMethodCallIgnored
    dir.mkdirs();
    File[] old = dir.listFiles();
    if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 3_600_000) //noinspection ResultOfMethodCallIgnored
      f.delete();
    photo = FileProvider.getUriForFile(this, getPackageName() + ".photos", new File(dir, "photo-" + System.currentTimeMillis() + ".jpg"));
    Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo)
        .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
    try { startActivityForResult(i, SHOOT); } catch (RuntimeException e) { done(null); }
  }

  private void done(Uri[] u) { if (files != null) files.onReceiveValue(u); files = null; }

  @Override protected void onActivityResult(int code, int result, Intent data) {
    super.onActivityResult(code, result, data);
    if (code == PICK) done(WebChromeClient.FileChooserParams.parseResult(result, data));
    if (code == HEAR) { ArrayList<String> t = data == null ? null : data.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS); settle(result == RESULT_OK && t != null && !t.isEmpty() ? t.get(0) : JSONObject.NULL); }
    if (code == SHOOT) done(result == RESULT_OK && photo != null ? new Uri[]{photo} : null);
  }

  @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
    super.onRequestPermissionsResult(code, names, results);
    boolean ok = results.length > 0;
    for (int r : results) ok &= r == PackageManager.PERMISSION_GRANTED;
    if (code == PERM_SHOOT) { if (ok) shoot(); else done(null); }
    if (code == PERM_LATER) { if (laterName == null) settle(ok); else if ("#hear".equals(laterName)) { final androidx.webkit.JavaScriptReplyProxy to = laterTo; final int id = laterId; laterTo = null; laterName = null; if (ok) voice.hear(t -> answer(to, id, t == null ? JSONObject.NULL : t)); else answer(to, id, JSONObject.NULL); } else { final String who = laterName; final androidx.webkit.JavaScriptReplyProxy to = laterTo; final int id = laterId; laterTo = null; laterName = null; work.execute(() -> { Object r = PhoneSystem.contacts(this, who); runOnUiThread(() -> answer(to, id, r)); }); } }
    if (code == PERM_PAGE && pageAsk != null) { if (ok) pageAsk.grant(pageAsk.getResources()); else pageAsk.deny(); pageAsk = null; }
  }

  /* ── home, back, lifecycle ── */
  private boolean onPhoneScreen() {
    String u = web.getUrl();
    String p = u == null ? null : Uri.parse(u).getPath();
    return p != null && p.matches("/owner/[^/]+/phone/?");
  }

  /** The home screen's wallpaper runs behind the phone's own bars, and the page is told how tall they are. Every other page sits between them. */
  private void fitBars() {
    boolean full = offline == null && onPhoneScreen();
    root.setPadding(full ? 0 : bars.left, full ? 0 : bars.top, full ? 0 : bars.right, full ? keyboard : Math.max(keyboard, bars.bottom));
    WindowCompat.getInsetsController(getWindow(), root).setAppearanceLightStatusBars(full && darkIcons);
    WindowCompat.getInsetsController(getWindow(), root).setAppearanceLightNavigationBars(full && darkIcons);
    float d = getResources().getDisplayMetrics().density;
    if (full) web.evaluateJavascript("document.documentElement.style.setProperty('--aria-top','" + Math.round(bars.top / d) + "px');document.documentElement.style.setProperty('--aria-bottom','" + (keyboard > 0 ? 0 : Math.round(bars.bottom / d)) + "px')", null);
  }

  @Override protected void onNewIntent(Intent i) {
    super.onNewIntent(i);
    String go = i.getStringExtra("go");
    if (Intent.ACTION_ASSIST.equals(i.getAction())) { assist(); return; }
    if (go != null && Aria.isOurs(Uri.parse(Aria.BASE + go))) web.loadUrl(Aria.BASE + go);
    else if (i.hasCategory(Intent.CATEGORY_HOME)) {
      if (onPhoneScreen()) web.evaluateJavascript("window.dispatchEvent(new Event('aria-home'))", null);
      else web.loadUrl(Aria.home());
    }
  }

  /** The power or home button was held: Aria listens. If her home screen is not in front yet, as soon as it is. */
  private void assist() {
    if (onPhoneScreen()) web.evaluateJavascript("window.dispatchEvent(new Event('aria-assist'))", null);
    else { assistWaiting = true; web.loadUrl(Aria.home()); }
  }

  @Override @SuppressWarnings("deprecation") public void onBackPressed() {
    if (site.back()) return; // one step back on the website first
    if (onPhoneScreen()) {
      // Back shuts whatever is open on the phone screen first. A home screen has nothing behind it.
      web.evaluateJavascript("!!(window.ariaBack&&window.ariaBack())", r -> { if (!"true".equals(r) && !isHome()) moveTaskToBack(true); });
    } else if (web.canGoBack()) web.goBack();
    else web.loadUrl(Aria.home());
  }

  @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); web.saveState(b); }
  @Override protected void onResume() { super.onResume(); visible = true; web.onResume(); }
  @Override protected void onPause() { visible = false; voice.hush(); voice.hearStop(); web.onPause(); CookieManager.getInstance().flush(); super.onPause(); }
  @Override protected void onDestroy() { voice.end(); site.end(); work.shutdownNow(); root.removeView(web); web.destroy(); super.onDestroy(); }
}
