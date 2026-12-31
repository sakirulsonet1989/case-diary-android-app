package bd.casediary.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

/** Morning reminders worked out by the page and kept here, so they fire even when the app is closed. */
final class Reminders {
    static final String CH = "daily";
    private static final int MAX = 14, BASE = 1000;

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CH, "Daily case reminders", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("Cases, tasks and interim orders due");
            c.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
    }

    static boolean allowed(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        return NotificationManagerCompat.from(c).areNotificationsEnabled();
    }

    static void show(Context c, int id, String title, String body) {
        if (!allowed(c)) return;
        ensureChannel(c);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String first = body == null ? "" : body.split("\n")[0];
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH)
                .setSmallIcon(R.drawable.ic_stat)
                .setColor(0xFF0B4F8A)
                .setContentTitle(title)
                .setContentText(first)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(pi)
                .setAutoCancel(true);
        try { NotificationManagerCompat.from(c).notify(id, b.build()); } catch (SecurityException ignored) { }
    }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("reminders", Context.MODE_PRIVATE); }

    static void schedule(Context c, String json) {
        prefs(c).edit().putString("list", json == null ? "[]" : json).apply();
        arm(c);
    }

    /** Sets an alarm for each saved reminder still in the future. Also called after a restart. */
    static void arm(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        for (int i = 0; i < MAX; i++) am.cancel(pending(c, i, null, null));
        try {
            JSONArray arr = new JSONArray(prefs(c).getString("list", "[]"));
            long now = System.currentTimeMillis();
            int n = 0;
            for (int i = 0; i < arr.length() && n < MAX; i++) {
                JSONObject o = arr.getJSONObject(i);
                long at = o.optLong("at");
                if (at <= now) continue;
                PendingIntent pi = pending(c, n++, o.optString("title", "Case diary"), o.optString("body", ""));
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            }
        } catch (Exception ignored) { }
    }

    private static PendingIntent pending(Context c, int slot, String title, String body) {
        Intent i = new Intent(c, ReminderReceiver.class).setAction("bd.casediary.app.REMIND." + slot);
        if (title != null) i.putExtra("title", title).putExtra("body", body);
        return PendingIntent.getBroadcast(c, BASE + slot, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Reminders() { }
}
