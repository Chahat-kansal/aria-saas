package site.ariaos.phone;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** The apps installed on this phone: name, icon, and opening one. Nothing about them leaves the phone. */
final class PhoneApps {
  static final class App {
    final String pkg, label; final ResolveInfo info;
    App(String p, String l, ResolveInfo i) { pkg = p; label = l; info = i; }
  }
  private static final Map<String, String> ICONS = new HashMap<>();
  private PhoneApps() {}

  static List<App> list(Context c) {
    PackageManager pm = c.getPackageManager();
    Intent q = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
    List<App> out = new ArrayList<>();
    Set<String> seen = new HashSet<>();
    for (ResolveInfo r : pm.queryIntentActivities(q, 0)) {
      String p = r.activityInfo.packageName;
      if (p.equals(c.getPackageName()) || !seen.add(p)) continue;
      out.add(new App(p, String.valueOf(r.loadLabel(pm)), r));
    }
    out.sort((a, b) -> a.label.compareToIgnoreCase(b.label));
    return out;
  }

  static synchronized String icon(Context c, App a) {
    String hit = ICONS.get(a.pkg);
    if (hit != null) return hit;
    Drawable d = a.info.loadIcon(c.getPackageManager());
    Bitmap b = Bitmap.createBitmap(120, 120, Bitmap.Config.ARGB_8888);
    d.setBounds(0, 0, 120, 120);
    d.draw(new Canvas(b));
    ByteArrayOutputStream o = new ByteArrayOutputStream();
    b.compress(Bitmap.CompressFormat.PNG, 100, o);
    b.recycle();
    String url = "data:image/png;base64," + Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP);
    ICONS.put(a.pkg, url);
    return url;
  }

  static boolean open(Context c, String pkg) {
    Intent i = pkg == null ? null : c.getPackageManager().getLaunchIntentForPackage(pkg);
    return start(c, i);
  }

  static boolean start(Context c, Intent i) {
    if (i == null) return false;
    try { c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return true; }
    catch (RuntimeException e) { return false; } // no app for it, or the app refuses
  }
}
