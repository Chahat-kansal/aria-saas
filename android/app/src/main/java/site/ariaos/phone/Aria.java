package site.ariaos.phone;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

/** Which addresses are Aria. Everything that trusts a page asks here, so there is one answer. */
final class Aria {
  static final String BASE = BuildConfig.ARIA_URL;
  private Aria() {}

  static boolean isOurs(Uri u) {
    if (u == null || !"https".equals(u.getScheme()) || u.getHost() == null) return false;
    String h = u.getHost();
    return h.equals("ariaos.site") || h.equals("www.ariaos.site") || h.equals(Uri.parse(BASE).getHost());
  }

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("aria", Context.MODE_PRIVATE); }

  /** /login sends a signed-in person straight on, and keeps the whole address for one who is not. /owner then finds the venue. */
  static String home() { return BASE + "/login?redirectTo=%2Fowner%3Fto%3Dphone"; }
}
