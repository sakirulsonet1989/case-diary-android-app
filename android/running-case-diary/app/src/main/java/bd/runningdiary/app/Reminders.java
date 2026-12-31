package bd.runningdiary.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Extension reminders worked out by the page and kept here, so they fire even when the app is closed.
 * One alarm is set for the earliest reminder; when it fires, every reminder due by then is shown
 * (one notification per case, with buttons to call the petitioner and the reference) and the next alarm is set.
 */
final class Reminders {
    static final String CH = "extensions";
    private static final int ALARM_REQ = 3001;

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CH, "Extension reminders", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Interim orders about to end, and calls to make to the petitioner or reference");
            c.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
    }

    static boolean allowed(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        return NotificationManagerCompat.from(c).areNotificationsEnabled();
    }

    static void show(Context c, int id, String title, String body, String callsJson) {
        if (!allowed(c)) return;
        ensureChannel(c);
        Intent open = new Intent(c, MainActivity.class).putExtra("go", "calls").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String b = body == null ? "" : body;
        NotificationCompat.Builder nb = new NotificationCompat.Builder(c, CH)
                .setSmallIcon(R.drawable.ic_stat)
                .setColor(0xFF0F5C4A)
                .setContentTitle(title)
                .setContentText(b.split("\n")[0])
                .setStyle(new NotificationCompat.BigTextStyle().bigText(b))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setContentIntent(pi)
                .setAutoCancel(true);
        try {
            JSONArray calls = new JSONArray(callsJson == null || callsJson.isEmpty() ? "[]" : callsJson);
            for (int k = 0; k < calls.length() && k < 3; k++) {
                JSONObject o = calls.getJSONObject(k);
                String url = o.optString("url", "");
                String num = o.optString("number", "").replaceAll("[^0-9+]", "");
                Intent dial;
                if (url.startsWith("https://wa.me/")) dial = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                else if (!num.isEmpty()) dial = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + num)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                else continue;
                PendingIntent dp = PendingIntent.getActivity(c, id * 4 + k + 1, dial, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
                nb.addAction(0, o.optString("label", "Call"), dp);
            }
        } catch (Exception ignored) { }
        try { NotificationManagerCompat.from(c).notify(id, nb.build()); } catch (SecurityException ignored) { }
    }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("reminders", Context.MODE_PRIVATE); }

    static void schedule(Context c, String json) {
        prefs(c).edit().putString("list", json == null ? "[]" : json).apply();
        arm(c);
    }

    private static PendingIntent alarm(Context c) {
        Intent i = new Intent(c, ReminderReceiver.class).setAction("bd.runningdiary.app.REMIND");
        return PendingIntent.getBroadcast(c, ALARM_REQ, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Sets one alarm for the earliest reminder not yet shown. Also called after a restart or an update. */
    static void arm(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        am.cancel(alarm(c));
        long shown = prefs(c).getLong("shownUntil", 0), next = Long.MAX_VALUE;
        try {
            JSONArray arr = new JSONArray(prefs(c).getString("list", "[]"));
            for (int i = 0; i < arr.length(); i++) {
                long at = arr.getJSONObject(i).optLong("at");
                if (at > shown && at < next) next = at;
            }
        } catch (Exception ignored) { }
        if (next == Long.MAX_VALUE) return;
        long now = System.currentTimeMillis();
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, Math.max(next, now + 5000), alarm(c));
    }

    /** Shows every reminder due now (missed ones from the last 2 days included), then sets the next alarm. */
    static void fire(Context c) {
        long now = System.currentTimeMillis(), shown = prefs(c).getLong("shownUntil", 0);
        try {
            JSONArray arr = new JSONArray(prefs(c).getString("list", "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                long at = o.optLong("at");
                if (at <= shown || at > now + 60000 || at < now - 2 * 86400000L) continue;
                JSONArray calls = o.optJSONArray("calls");
                show(c, 100 + (o.optString("key").hashCode() & 0x3fffffff) % 900000, o.optString("title", "Running Case Diary"), o.optString("body", ""), calls == null ? "[]" : calls.toString());
            }
        } catch (Exception ignored) { }
        prefs(c).edit().putLong("shownUntil", now + 60000).apply();
        arm(c);
    }

    private Reminders() { }
}
