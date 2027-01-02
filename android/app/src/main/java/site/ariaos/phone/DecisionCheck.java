package site.ariaos.phone;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Web push does not reach a page inside an Android app, so about every 15 minutes this asks Aria the same
 * question the Decisions tab asks, as the signed-in person, and buzzes ONCE for anything new.
 * Same manners as Aria's own push: one buzz per decision, nothing between 9 pm and 7 am.
 */
public class DecisionCheck extends JobService {
  private static final int JOB = 41, NOTE = 42;
  private static final String CHANNEL = "decisions";
  private volatile Thread running;

  static void watch(Context c, String businessId, String slug) {
    if (businessId.isEmpty() || slug.isEmpty()) return;
    SharedPreferences p = Aria.prefs(c);
    if (!businessId.equals(p.getString("business", ""))) p.edit().putString("business", businessId).putString("slug", slug).remove("seen").apply();
    JobScheduler js = c.getSystemService(JobScheduler.class);
    if (js.getPendingJob(JOB) == null)
      js.schedule(new JobInfo.Builder(JOB, new ComponentName(c, DecisionCheck.class))
          .setPeriodic(15 * 60 * 1000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
  }

  static boolean quiet(int hour) { return hour >= 21 || hour < 7; }

  /** Ids not seen before. On the very first look everything already waiting counts as seen, so it never opens with a flood. */
  static Set<String> fresh(Set<String> seen, List<String> now) {
    Set<String> out = new HashSet<>();
    if (seen == null) return out;
    for (String id : now) if (!seen.contains(id)) out.add(id);
    return out;
  }

  @Override public boolean onStartJob(JobParameters params) {
    // While Aria is open it shows the count itself, and two askers must not renew the sign-in at once.
    if (MainActivity.visible) return false;
    Thread t = new Thread(() -> {
      try { check(); } catch (Exception ignored) { /* no connection: the next run asks again */ }
      jobFinished(params, false);
    });
    running = t;
    t.start();
    return true;
  }

  @Override public boolean onStopJob(JobParameters params) { Thread t = running; if (t != null) t.interrupt(); return true; }

  private void check() throws Exception {
    SharedPreferences p = Aria.prefs(this);
    String id = p.getString("business", ""), slug = p.getString("slug", "");
    CookieManager cm = CookieManager.getInstance();
    String cookie = cm.getCookie(Aria.BASE);
    if (id.isEmpty() || cookie == null) return;

    // Clocked off: only what the owner chose may wake them, at any hour, and nothing else is asked.
    JSONObject rest = ask(cm, "/api/owner/rest?see=phone&business_id=" + Uri.encode(id));
    if (rest != null && rest.optBoolean("off")) {
      JSONObject w = rest.optJSONObject("wake");
      if (w == null || w.optString("key").equals(p.getString("woke", ""))) return;
      p.edit().putString("woke", w.optString("key")).apply();
      wake(w.optString("title"), w.optString("body"), slug);
      return;
    }
    if (quiet(Calendar.getInstance().get(Calendar.HOUR_OF_DAY))) return;
    JSONObject said = ask(cm, "/api/owner/decisions?status=waiting&business_id=" + Uri.encode(id));
    if (said == null) return; // signed out: say nothing, the app asks for sign-in when opened
    {
      JSONArray a = said.optJSONArray("decisions");
      if (a == null) return;
      List<String> ids = new ArrayList<>();
      for (int i = 0; i < a.length(); i++) ids.add(a.getJSONObject(i).getString("id"));
      Set<String> fresh = fresh(p.getStringSet("seen", null), ids);
      p.edit().putStringSet("seen", new HashSet<>(ids)).apply();
      if (fresh.isEmpty()) return;
      String title = null;
      if (fresh.size() == 1) for (int i = 0; i < a.length(); i++) { JSONObject d = a.getJSONObject(i); if (fresh.contains(d.getString("id")) && !d.isNull("title")) title = d.getString("title"); }
      buzz(title != null ? title : getString(R.string.many_waiting, fresh.size()), slug);
    }
  }

  /** One question to Aria as the signed-in person. Null when it was not answered. */
  private static JSONObject ask(CookieManager cm, String path) throws Exception {
    HttpURLConnection h = (HttpURLConnection) new URL(Aria.BASE + path).openConnection();
    h.setRequestProperty("Cookie", cm.getCookie(Aria.BASE));
    h.setInstanceFollowRedirects(false);
    h.setConnectTimeout(15000);
    h.setReadTimeout(30000);
    try {
      int status = h.getResponseCode();
      // Aria may renew the sign-in while answering. Dropping the renewed cookies would sign the owner out.
      for (Map.Entry<String, List<String>> e : h.getHeaderFields().entrySet())
        if ("Set-Cookie".equalsIgnoreCase(e.getKey())) for (String v : e.getValue()) cm.setCookie(Aria.BASE, v);
      cm.flush();
      return status == 200 ? new JSONObject(read(h.getInputStream())) : null;
    } finally { h.disconnect(); }
  }

  /** Louder than a decision, because the owner asked to be woken for it. */
  private void wake(String title, String body, String slug) {
    NotificationManager nm = getSystemService(NotificationManager.class);
    NotificationChannel ch = new NotificationChannel("wake", getString(R.string.channel_wake), NotificationManager.IMPORTANCE_HIGH);
    ch.enableVibration(true); ch.setVibrationPattern(new long[] { 0, 400, 200, 400, 200, 600 });
    nm.createNotificationChannel(ch);
    Intent i = new Intent(this, MainActivity.class).putExtra("go", "/owner/" + Uri.encode(slug) + "/rest").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    nm.notify(NOTE + 1, new Notification.Builder(this, "wake").setSmallIcon(R.drawable.ic_note).setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
        .setAutoCancel(true).setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PRIVATE)
        .setContentIntent(PendingIntent.getActivity(this, 1, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
  }

  private static String read(InputStream in) throws Exception {
    ByteArrayOutputStream o = new ByteArrayOutputStream();
    byte[] b = new byte[8192];
    for (int n; (n = in.read(b)) > 0; ) { if (Thread.interrupted()) throw new InterruptedException(); o.write(b, 0, n); }
    return new String(o.toByteArray(), StandardCharsets.UTF_8);
  }

  private void buzz(String title, String slug) {
    NotificationManager nm = getSystemService(NotificationManager.class);
    nm.createNotificationChannel(new NotificationChannel(CHANNEL, getString(R.string.channel), NotificationManager.IMPORTANCE_DEFAULT));
    Intent i = new Intent(this, MainActivity.class).putExtra("go", "/owner/" + Uri.encode(slug) + "/decisions").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    nm.notify(NOTE, new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_note).setContentTitle(title).setContentText(getString(R.string.tap))
        .setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE)
        .setContentIntent(PendingIntent.getActivity(this, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
  }
}
