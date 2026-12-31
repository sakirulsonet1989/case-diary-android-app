package bd.casediary.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Constraints;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;

/**
 * Watches the Judge-in-Chamber cause list of the Appellate Division on the Supreme Court website.
 * Every day at about 1:05, 1:30, 2:00, 2:30 and 3:00 pm (Bangladesh time) it reads the lists for today
 * and the next three days and tells the user when one of their Appellate Division cases is listed.
 */
final class ChamberWatch {
    static final TimeZone DHAKA = TimeZone.getTimeZone("Asia/Dhaka");
    static final String DEFAULT_LINK = "https://www.supremecourt.gov.bd/web/index.php/web/resources/resources/web/?page=cause_list.php&menu=00&div_id=1&court_id=89";
    static final int[][] SLOTS = {{13, 5}, {13, 30}, {14, 0}, {14, 30}, {15, 0}};
    static final String CH = "chamber";
    private static final int REQ = 2001, DAYS = 4;
    private static final Object LOCK = new Object();

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("chamber", Context.MODE_PRIVATE); }

    static boolean enabled(Context c) { return prefs(c).getBoolean("enabled", true); }

    static String param(String link, String name, String def) {
        Matcher m = Pattern.compile("[?&]" + name + "=(\\d+)").matcher(link == null ? "" : link);
        return m.find() ? m.group(1) : def;
    }

    static String link(Context c) { return prefs(c).getString("link", DEFAULT_LINK); }

    static String printUrl(Context c, String ddmmyyyy) {
        String l = link(c);
        return "https://www.supremecourt.gov.bd/web/cause_list_print_app.php?div_id=" + param(l, "div_id", "1") + "&court_id=" + param(l, "court_id", "89") + "&date1=" + ddmmyyyy + "&result=1";
    }

    static String pageUrl(Context c, String ddmmyyyy) {
        String l = link(c);
        return "https://www.supremecourt.gov.bd/web/?page=cause_list.php&menu=00&div_id=" + param(l, "div_id", "1") + "&court_id=" + param(l, "court_id", "89") + "&date1=" + ddmmyyyy;
    }

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CH, "Judge-in-Chamber list", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Your Appellate Division cases in the Judge-in-Chamber cause list");
            c.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
    }

    /* ---------------- schedule ---------------- */

    /** Sets an alarm for the next check time (Bangladesh time). */
    static void scheduleNext(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        PendingIntent pi = PendingIntent.getBroadcast(c, REQ, new Intent(c, ChamberAlarmReceiver.class).setAction("bd.casediary.app.CHAMBER"),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        am.cancel(pi);
        if (!enabled(c)) return;
        long now = System.currentTimeMillis();
        Calendar k = Calendar.getInstance(DHAKA);
        for (int day = 0; day < 2; day++) {
            for (int[] s : SLOTS) {
                k.setTimeInMillis(now);
                k.add(Calendar.DAY_OF_YEAR, day);
                k.set(Calendar.HOUR_OF_DAY, s[0]); k.set(Calendar.MINUTE, s[1]); k.set(Calendar.SECOND, 0); k.set(Calendar.MILLISECOND, 0);
                if (k.getTimeInMillis() > now + 30_000) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, k.getTimeInMillis(), pi);
                    prefs(c).edit().putLong("nextAt", k.getTimeInMillis()).apply();
                    return;
                }
            }
        }
    }

    /** Asks Android to run a check as soon as there is internet. */
    static void enqueue(Context c) {
        OneTimeWorkRequest w = new OneTimeWorkRequest.Builder(ChamberWorker.class)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build();
        WorkManager.getInstance(c).enqueueUniqueWork("chamber-check", ExistingWorkPolicy.KEEP, w);
    }

    /** When the app is opened between 1 and 3:30 pm and the last check is older than 25 minutes, check now. */
    static void maybeCheckOnOpen(Context c) {
        if (!enabled(c)) return;
        Calendar k = Calendar.getInstance(DHAKA);
        int m = k.get(Calendar.HOUR_OF_DAY) * 60 + k.get(Calendar.MINUTE);
        if (m >= 13 * 60 && m <= 15 * 60 + 30 && System.currentTimeMillis() - prefs(c).getLong("lastCheck", 0) > 25 * 60_000) enqueue(c);
        scheduleNext(c);
    }

    /* ---------------- the check ---------------- */

    static String fetch(String url) throws Exception {
        Exception last = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            HttpURLConnection h = null;
            try {
                h = (HttpURLConnection) new URL(url).openConnection();
                h.setConnectTimeout(30_000); h.setReadTimeout(90_000);
                h.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) CaseDiary/1.2");
                h.setRequestProperty("Accept-Encoding", "gzip");
                h.setRequestProperty("Referer", "https://www.supremecourt.gov.bd/web/");
                int code = h.getResponseCode();
                if (code != 200) throw new Exception("website answered " + code);
                InputStream in = h.getInputStream();
                if ("gzip".equalsIgnoreCase(h.getContentEncoding())) in = new GZIPInputStream(in);
                ByteArrayOutputStream o = new ByteArrayOutputStream();
                byte[] buf = new byte[16384]; int n;
                while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
                return o.toString("UTF-8");
            } catch (Exception e) {
                last = e;
                Thread.sleep(3000);
            } finally { if (h != null) h.disconnect(); }
        }
        throw last;
    }

    private static String lower(String s) { return s == null ? "" : s.toLowerCase(Locale.ROOT); }

    /** Runs one check. Returns a short status line. Safe to call from any background thread. */
    static String check(Context c, boolean manual) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(c);
            if (!enabled(c) && !manual) return "Watching is off.";
            JSONArray watch;
            try { watch = new JSONArray(p.getString("watch", "[]")); } catch (Exception e) { watch = new JSONArray(); }
            if (watch.length() == 0) { save(c, "No Appellate Division cases to watch yet. Add case numbers in your diary."); return p.getString("lastStatus", ""); }

            JSONArray hits; JSONObject notified;
            try { hits = new JSONArray(p.getString("hits", "[]")); } catch (Exception e) { hits = new JSONArray(); }
            try { notified = new JSONObject(p.getString("notified", "{}")); } catch (Exception e) { notified = new JSONObject(); }

            SimpleDateFormat dmy = new SimpleDateFormat("dd/MM/yyyy", Locale.US); dmy.setTimeZone(DHAKA);
            SimpleDateFormat ymd = new SimpleDateFormat("yyyy-MM-dd", Locale.US); ymd.setTimeZone(DHAKA);
            SimpleDateFormat shortD = new SimpleDateFormat("EEE dd.MM", Locale.US); shortD.setTimeZone(DHAKA);
            Calendar k = Calendar.getInstance(DHAKA);
            List<String> found = new ArrayList<>(), none = new ArrayList<>(), failed = new ArrayList<>();
            int newHits = 0;

            for (int d = 0; d < DAYS; d++) {
                if (d > 0) k.add(Calendar.DAY_OF_YEAR, 1);
                String ds = dmy.format(k.getTime()), iso = ymd.format(k.getTime()), sd = shortD.format(k.getTime());
                String html;
                try { html = fetch(printUrl(c, ds)); } catch (Exception e) { failed.add(sd); continue; }
                if (ChamberParser.empty(html)) { none.add(sd); continue; }
                List<ChamberParser.Row> rows = ChamberParser.parse(html);
                String title = ChamberParser.title(html);
                found.add(sd + " (" + rows.size() + ")");
                for (ChamberParser.Row r : rows) {
                    for (int i = 0; i < watch.length(); i++) {
                        JSONObject w = watch.optJSONObject(i); if (w == null) continue;
                        String kind = ChamberParser.match(r, w.optString("type"), w.optString("no"), w.optString("year"), w.optString("party"));
                        if (kind == null) continue;
                        String key = w.optString("id") + "|" + iso + "|" + r.sl;
                        JSONObject h = null;
                        for (int j = 0; j < hits.length(); j++) if (key.equals(hits.optJSONObject(j).optString("key"))) { h = hits.optJSONObject(j); break; }
                        boolean isNew = h == null;
                        String oldResult = isNew ? "" : h.optString("result");
                        try {
                            if (isNew) { h = new JSONObject(); hits.put(h); h.put("found", System.currentTimeMillis()); }
                            h.put("key", key).put("id", w.optString("id")).put("label", w.optString("label")).put("kind", kind)
                                    .put("date", iso).put("dateText", title).put("sl", r.sl).put("type", r.type).put("no", r.no).put("year", r.year)
                                    .put("note", r.note).put("parties", r.parties).put("advocates", r.advocates).put("result", r.result)
                                    .put("bench", r.bench).put("time", r.time).put("url", pageUrl(c, ds));
                        } catch (Exception ignored) { }
                        String what = "listed".equals(kind) ? "" : "connected".equals(kind) ? " (connected with " + r.type + " " + r.no + "/" + r.year + ")" : " (possible match by party name: " + r.note + ")";
                        if (!notified.has(key)) {
                            newHits++;
                            notify(c, key.hashCode(), "Judge-in-Chamber list: " + w.optString("label"),
                                    title + "\nSl. " + r.sl + (r.time.isEmpty() ? "" : ", " + r.time) + what + "\n" + r.parties + (r.result.isEmpty() ? "" : "\nResult: " + r.result));
                            try { notified.put(key, System.currentTimeMillis()); } catch (Exception ignored) { }
                        } else if (!r.result.isEmpty() && !r.result.equals(oldResult) && !notified.has(key + "|r")) {
                            notify(c, (key + "|r").hashCode(), "Judge-in-Chamber result: " + w.optString("label"), r.result + "\n" + title + ", Sl. " + r.sl);
                            try { notified.put(key + "|r", System.currentTimeMillis()); } catch (Exception ignored) { }
                        }
                    }
                }
            }

            // keep the last 45 days
            String cutoff; { Calendar old = Calendar.getInstance(DHAKA); old.add(Calendar.DAY_OF_YEAR, -45); cutoff = ymd.format(old.getTime()); }
            JSONArray keep = new JSONArray();
            for (int j = 0; j < hits.length(); j++) { JSONObject h = hits.optJSONObject(j); if (h != null && h.optString("date").compareTo(cutoff) >= 0) keep.put(h); }
            JSONObject keepN = new JSONObject();
            long ago = System.currentTimeMillis() - 60L * 86400_000L;
            for (java.util.Iterator<String> it = notified.keys(); it.hasNext(); ) { String key = it.next(); if (notified.optLong(key) > ago) try { keepN.put(key, notified.optLong(key)); } catch (Exception ignored) { } }

            SimpleDateFormat hm = new SimpleDateFormat("EEE dd.MM, h:mm a", Locale.US); hm.setTimeZone(DHAKA);
            StringBuilder st = new StringBuilder("Checked " + hm.format(System.currentTimeMillis()) + ". ");
            if (!found.isEmpty()) st.append("Lists found: ").append(String.join(", ", found)).append(". ");
            if (!none.isEmpty()) st.append("Not published yet: ").append(String.join(", ", none)).append(". ");
            if (!failed.isEmpty()) st.append("Could not reach the website for: ").append(String.join(", ", failed)).append(". ");
            st.append(newHits == 0 ? "None of your " + watch.length() + " watched numbers is newly listed." : newHits + " new listing" + (newHits == 1 ? "" : "s") + " of your cases.");
            p.edit().putString("hits", keep.toString()).putString("notified", keepN.toString()).apply();
            save(c, st.toString());
            return st.toString();
        }
    }

    private static void save(Context c, String status) {
        prefs(c).edit().putLong("lastCheck", System.currentTimeMillis()).putString("lastStatus", status).apply();
        MainActivity a = MainActivity.current();
        if (a != null) a.chamberUpdated();
    }

    static void notify(Context c, int id, String title, String body) {
        if (!Reminders.allowed(c)) return;
        ensureChannel(c);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP).putExtra("go", "home");
        PendingIntent pi = PendingIntent.getActivity(c, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH)
                .setSmallIcon(R.drawable.ic_stat).setColor(0xFFC1121F)
                .setContentTitle(title).setContentText(body.split("\n")[0])
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setContentIntent(pi).setAutoCancel(true);
        try { NotificationManagerCompat.from(c).notify(id, b.build()); } catch (SecurityException ignored) { }
    }

    static String state(Context c) {
        SharedPreferences p = prefs(c);
        JSONObject o = new JSONObject();
        try {
            o.put("enabled", enabled(c)).put("link", link(c)).put("lastCheck", p.getLong("lastCheck", 0)).put("nextAt", p.getLong("nextAt", 0))
                    .put("lastStatus", p.getString("lastStatus", "")).put("hits", new JSONArray(p.getString("hits", "[]")))
                    .put("hidden", new JSONArray(p.getString("hidden", "[]"))).put("watching", new JSONArray(p.getString("watch", "[]")).length());
        } catch (Exception ignored) { }
        return o.toString();
    }

    static void hide(Context c, String key) {
        try {
            JSONArray h = new JSONArray(prefs(c).getString("hidden", "[]"));
            h.put(key);
            JSONArray keep = new JSONArray();
            for (int i = Math.max(0, h.length() - 300); i < h.length(); i++) keep.put(h.get(i));
            prefs(c).edit().putString("hidden", keep.toString()).apply();
        } catch (Exception ignored) { }
    }

    private ChamberWatch() { }
}
