package site.ariaos.phone;

import android.Manifest;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.app.role.RoleManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.location.LocationManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.os.StatFs;
import android.os.SystemClock;
import android.provider.AlarmClock;
import android.provider.CalendarContract;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.telephony.TelephonyManager;
import android.text.format.DateFormat;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import android.webkit.WebView;
import java.io.File;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * ARIA-PHONE-7: what this phone is, its settings pages, and the small things Aria can do on it when asked.
 * Everything goes through Android's public doors. There is no accessibility service and no screen reading: Google Play does not allow an
 * assistant that works other apps that way, and a phone that can pay should not have one. So a text, a call and a calendar event open ready and the owner finishes them.
 */
final class PhoneSystem {
  private PhoneSystem() {}

  /** Only pages on this list can be opened by the web page. */
  private static final Map<String, String> PAGES = new HashMap<>();
  static {
    PAGES.put("wifi", Settings.ACTION_WIFI_SETTINGS); PAGES.put("data", Settings.ACTION_NETWORK_OPERATOR_SETTINGS); PAGES.put("hotspot", Settings.ACTION_WIRELESS_SETTINGS);
    PAGES.put("airplane", Settings.ACTION_AIRPLANE_MODE_SETTINGS); PAGES.put("vpn", Settings.ACTION_VPN_SETTINGS); PAGES.put("usage", Settings.ACTION_DATA_USAGE_SETTINGS);
    PAGES.put("bluetooth", Settings.ACTION_BLUETOOTH_SETTINGS); PAGES.put("nfc", Settings.ACTION_NFC_SETTINGS); PAGES.put("cast", Settings.ACTION_CAST_SETTINGS); PAGES.put("print", Settings.ACTION_PRINT_SETTINGS);
    PAGES.put("dnd", "android.settings.ZEN_MODE_SETTINGS"); PAGES.put("sound", Settings.ACTION_SOUND_SETTINGS); PAGES.put("display", Settings.ACTION_DISPLAY_SETTINGS); PAGES.put("nightlight", "android.settings.NIGHT_DISPLAY_SETTINGS");
    PAGES.put("apps", Settings.ACTION_APPLICATION_SETTINGS); PAGES.put("defaults", Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS); PAGES.put("battery", Settings.ACTION_BATTERY_SAVER_SETTINGS); PAGES.put("batteryuse", Intent.ACTION_POWER_USAGE_SUMMARY);
    PAGES.put("storage", Settings.ACTION_INTERNAL_STORAGE_SETTINGS); PAGES.put("security", Settings.ACTION_SECURITY_SETTINGS); PAGES.put("accounts", Settings.ACTION_SYNC_SETTINGS); PAGES.put("privacy", Settings.ACTION_PRIVACY_SETTINGS); PAGES.put("location", Settings.ACTION_LOCATION_SOURCE_SETTINGS);
    PAGES.put("language", Settings.ACTION_LOCALE_SETTINGS); PAGES.put("keyboard", Settings.ACTION_INPUT_METHOD_SETTINGS); PAGES.put("date", Settings.ACTION_DATE_SETTINGS); PAGES.put("accessibility", Settings.ACTION_ACCESSIBILITY_SETTINGS);
    PAGES.put("backup", "android.settings.BACKUP_AND_RESET_SETTINGS"); PAGES.put("developer", Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS); PAGES.put("update", "android.settings.SYSTEM_UPDATE_SETTINGS"); PAGES.put("about", Settings.ACTION_DEVICE_INFO_SETTINGS);
    PAGES.put("assistant", Settings.ACTION_VOICE_INPUT_SETTINGS);
  }

  static boolean page(Activity a, String which) {
    if ("alerts".equals(which)) return PhoneApps.start(a, new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, a.getPackageName()));
    if ("ariaperms".equals(which)) return appInfo(a, a.getPackageName());
    String action = PAGES.get(which);
    // some makers leave a page out; the front page of Settings is always there
    return action != null && (PhoneApps.start(a, new Intent(action)) || PhoneApps.start(a, new Intent(Settings.ACTION_SETTINGS)));
  }
  static boolean appInfo(Activity a, String pkg) {
    return pkg.matches("[A-Za-z0-9_.]{2,200}") && PhoneApps.start(a, new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", pkg, null)));
  }

  /* ── doing ── */
  static boolean alarm(Activity a, JSONObject o) {
    int h = o.optInt("hour", -1), m = o.optInt("minute", 0);
    if (h < 0 || h > 23 || m < 0 || m > 59) return false;
    return PhoneApps.start(a, new Intent(AlarmClock.ACTION_SET_ALARM).putExtra(AlarmClock.EXTRA_HOUR, h).putExtra(AlarmClock.EXTRA_MINUTES, m).putExtra(AlarmClock.EXTRA_MESSAGE, o.optString("label")).putExtra(AlarmClock.EXTRA_SKIP_UI, true));
  }
  static boolean timer(Activity a, JSONObject o) {
    int s = o.optInt("seconds", 0);
    return s > 0 && s <= 86400 && PhoneApps.start(a, new Intent(AlarmClock.ACTION_SET_TIMER).putExtra(AlarmClock.EXTRA_LENGTH, s).putExtra(AlarmClock.EXTRA_MESSAGE, o.optString("label")).putExtra(AlarmClock.EXTRA_SKIP_UI, true));
  }
  /** Opens the calendar with the event written. Saving it is his. */
  static boolean event(Activity a, JSONObject o) {
    java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm", Locale.US);
    try {
      java.util.Date from = f.parse(o.optString("start"));
      if (from == null) return false;
      java.util.Date to = o.optString("end").isEmpty() ? null : f.parse(o.optString("end"));
      return PhoneApps.start(a, new Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI).putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, from.getTime()).putExtra(CalendarContract.EXTRA_EVENT_END_TIME, to == null ? from.getTime() + 3_600_000L : to.getTime())
          .putExtra(CalendarContract.Events.TITLE, o.optString("title")).putExtra(CalendarContract.Events.EVENT_LOCATION, o.optString("where")).putExtra(CalendarContract.Events.DESCRIPTION, o.optString("notes")));
    } catch (java.text.ParseException e) { return false; }
  }
  static boolean navigate(Activity a, String to) {
    return !to.isEmpty() && (PhoneApps.start(a, new Intent(Intent.ACTION_VIEW, Uri.parse("google.navigation:q=" + Uri.encode(to)))) || PhoneApps.start(a, new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(to)))));
  }
  static boolean play(Activity a, String what) {
    return !what.isEmpty() && PhoneApps.start(a, new Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*").putExtra(android.app.SearchManager.QUERY, what));
  }
  static String permission(String k) {
    switch (k) {
      case "camera": return Manifest.permission.CAMERA;
      case "mic": return Manifest.permission.RECORD_AUDIO;
      case "contacts": return Manifest.permission.READ_CONTACTS;
      case "notes": return Build.VERSION.SDK_INT >= 33 ? Manifest.permission.POST_NOTIFICATIONS : null;
      default: return null;
    }
  }
  static boolean may(Context c, String k) {
    if ("notes".equals(k)) return c.getSystemService(NotificationManager.class).areNotificationsEnabled();
    String p = permission(k);
    return p != null && c.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED;
  }
  /** People by that name who have a number. Read only when he says a name, and only those found go to the page. */
  static JSONObject contacts(Context c, String name) {
    JSONObject out = new JSONObject();
    JSONArray people = new JSONArray();
    Set<String> seen = new LinkedHashSet<>();
    String n = name.trim();
    try {
      if (!may(c, "contacts")) return out.put("ok", false);
      if (n.length() >= 2) try (Cursor q = c.getContentResolver().query(Uri.withAppendedPath(ContactsContract.CommonDataKinds.Phone.CONTENT_FILTER_URI, Uri.encode(n)),
          new String[]{ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER}, null, null, ContactsContract.CommonDataKinds.Phone.STARRED + " DESC")) {
        while (q != null && q.moveToNext() && people.length() < 6) {
          String who = q.getString(0), num = q.getString(1);
          if (who == null || num == null || !seen.add(num.replaceAll("[^0-9+]", ""))) continue;
          people.put(new JSONObject().put("name", who).put("number", num));
        }
      }
      return out.put("ok", true).put("people", people);
    } catch (JSONException | RuntimeException e) { try { return new JSONObject().put("ok", false); } catch (JSONException x) { return out; } }
  }
  /** Aria becomes what the power or home button opens. Android asks him; an app cannot take this by itself. */
  static boolean askAssistant(Activity a) { return PhoneApps.start(a, new Intent(Settings.ACTION_VOICE_INPUT_SETTINGS)) || PhoneApps.start(a, new Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)); }

  static int stream(String k) {
    switch (k) {
      case "volume": return AudioManager.STREAM_MUSIC;
      case "ring": return AudioManager.STREAM_RING;
      case "alarm": return AudioManager.STREAM_ALARM;
      case "note": return AudioManager.STREAM_NOTIFICATION;
      case "call": return AudioManager.STREAM_VOICE_CALL;
      default: return -1;
    }
  }
  static void volume(Context c, String k, int v) {
    AudioManager am = c.getSystemService(AudioManager.class);
    int s = stream(k);
    if (am == null || s < 0) return;
    int lo = Build.VERSION.SDK_INT >= 28 ? am.getStreamMinVolume(s) : 0, hi = am.getStreamMaxVolume(s);
    try { am.setStreamVolume(s, Math.max(lo, Math.round(Math.max(0, Math.min(100, v)) / 100f * hi)), 0); } catch (SecurityException ignored) { /* do not disturb is on: it stays as it was */ }
  }

  /* ── knowing ── */
  interface Ask { Object get() throws Exception; }
  /** One fact Android will not give must not hide the rest. */
  private static void put(JSONObject o, String k, Ask a) { try { Object v = a.get(); if (v != null && !(v instanceof String && ((String) v).isEmpty())) o.put(k, v); } catch (Exception ignored) { /* left out */ } }

  static JSONObject about(Activity a, boolean isHome) {
    JSONObject o = new JSONObject();
    put(o, "name", () -> Settings.Global.getString(a.getContentResolver(), Settings.Global.DEVICE_NAME));
    put(o, "maker", () -> Build.MANUFACTURER); put(o, "model", () -> Build.MODEL); put(o, "android", () -> Build.VERSION.RELEASE); put(o, "sdk", () -> Build.VERSION.SDK_INT); put(o, "patch", () -> Build.VERSION.SECURITY_PATCH);
    put(o, "build", () -> Build.DISPLAY); put(o, "kernel", () -> System.getProperty("os.version")); put(o, "abi", () -> Build.SUPPORTED_ABIS[0]); put(o, "cores", () -> Runtime.getRuntime().availableProcessors());
    put(o, "chip", () -> Build.VERSION.SDK_INT >= 31 && !Build.UNKNOWN.equals(Build.SOC_MODEL) ? Build.SOC_MANUFACTURER + " " + Build.SOC_MODEL : Build.HARDWARE);
    put(o, "ram", () -> { ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo(); a.getSystemService(ActivityManager.class).getMemoryInfo(m); o.put("ramFree", m.availMem); return m.totalMem; });
    put(o, "disk", () -> { StatFs f = new StatFs(Environment.getDataDirectory().getPath()); o.put("diskFree", f.getAvailableBytes()); return f.getTotalBytes(); });
    put(o, "width", () -> { DisplayMetrics d = new DisplayMetrics(); a.getWindowManager().getDefaultDisplay().getRealMetrics(d); o.put("height", d.heightPixels).put("dpi", d.densityDpi).put("hz", a.getWindowManager().getDefaultDisplay().getRefreshRate()); return d.widthPixels; });
    put(o, "battery", () -> {
      Intent b = a.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
      if (b == null) return null;
      int st = b.getIntExtra(BatteryManager.EXTRA_STATUS, 0), t = b.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, -1), v = b.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0);
      o.put("charging", st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL);
      if (t > 0) o.put("heat", t / 10.0);
      if (v > 1000) o.put("volts", v / 1000.0);
      o.put("cellType", b.getStringExtra(BatteryManager.EXTRA_TECHNOLOGY));
      switch (b.getIntExtra(BatteryManager.EXTRA_HEALTH, 0)) {
        case BatteryManager.BATTERY_HEALTH_GOOD: o.put("health", "Good"); break;
        case BatteryManager.BATTERY_HEALTH_OVERHEAT: o.put("health", "Too hot"); break;
        case BatteryManager.BATTERY_HEALTH_COLD: o.put("health", "Too cold"); break;
        case BatteryManager.BATTERY_HEALTH_DEAD: o.put("health", "Worn out"); break;
        case BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE: o.put("health", "Voltage too high"); break;
        default: break; // Android does not know: nothing is said
      }
      int level = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), scale = b.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
      return level < 0 ? null : Math.round(100f * level / scale);
    });
    put(o, "saver", () -> a.getSystemService(PowerManager.class).isPowerSaveMode());
    put(o, "up", SystemClock::elapsedRealtime);
    put(o, "web", () -> { PackageInfo p = WebView.getCurrentWebViewPackage(); return p == null ? null : p.versionName; });
    put(o, "app", () -> BuildConfig.VERSION_NAME); put(o, "appCode", () -> BuildConfig.VERSION_CODE);
    put(o, "carrier", () -> a.getSystemService(TelephonyManager.class).getNetworkOperatorName());
    put(o, "locale", () -> Locale.getDefault().getDisplayName()); put(o, "zone", () -> TimeZone.getDefault().getID()); put(o, "h24", () -> DateFormat.is24HourFormat(a)); put(o, "font", () -> (double) a.getResources().getConfiguration().fontScale);
    put(o, "locked", () -> a.getSystemService(KeyguardManager.class).isDeviceSecure());
    put(o, "airplane", () -> Settings.Global.getInt(a.getContentResolver(), Settings.Global.AIRPLANE_MODE_ON, 0) == 1);
    put(o, "quiet", () -> { int f = a.getSystemService(NotificationManager.class).getCurrentInterruptionFilter(); return f == NotificationManager.INTERRUPTION_FILTER_UNKNOWN ? null : f != NotificationManager.INTERRUPTION_FILTER_ALL; });
    put(o, "location", () -> { LocationManager l = a.getSystemService(LocationManager.class); return Build.VERSION.SDK_INT >= 28 ? l.isLocationEnabled() : l.isProviderEnabled(LocationManager.GPS_PROVIDER) || l.isProviderEnabled(LocationManager.NETWORK_PROVIDER); });
    put(o, "home", () -> isHome);
    put(o, "assistant", () -> Build.VERSION.SDK_INT >= 29 && a.getSystemService(RoleManager.class).isRoleHeld(RoleManager.ROLE_ASSISTANT));
    put(o, "awake", () -> (a.getWindow().getAttributes().flags & WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) != 0);
    put(o, "cache", () -> weigh(a.getCacheDir()));
    put(o, "may", () -> { JSONObject m = new JSONObject(); for (String k : new String[]{"camera", "mic", "contacts", "notes"}) m.put(k, may(a, k)); return m; });
    put(o, "vol", () -> { JSONObject v = new JSONObject(); AudioManager am = a.getSystemService(AudioManager.class); for (String k : new String[]{"volume", "ring", "alarm", "note", "call"}) v.put(k, Math.round(100f * am.getStreamVolume(stream(k)) / am.getStreamMaxVolume(stream(k)))); return v; });
    return o;
  }
  private static long weigh(File f) {
    File[] l = f.listFiles();
    if (l == null) return f.length();
    long n = 0;
    for (File x : l) n += weigh(x);
    return n;
  }
}
