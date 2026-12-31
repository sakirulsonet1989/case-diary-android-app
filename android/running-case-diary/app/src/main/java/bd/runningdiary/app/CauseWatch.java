package bd.runningdiary.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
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
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.zip.GZIPInputStream;

/**
 * Reads the next working day's cause lists on the Supreme Court website (every High Court Division bench,
 * the Appellate Division courts and the Chamber Judge) from 9 pm Bangladesh time, and tells the user which
 * of their running cases and new filings (by case number or tender number) are listed.
 */
final class CauseWatch {
    static final TimeZone DHAKA = TimeZone.getTimeZone("Asia/Dhaka");
    static final String SITE = "https://www.supremecourt.gov.bd/web/";
    static final int[][] SLOTS = {{7, 30}, {21, 5}, {21, 45}, {22, 30}, {23, 30}};
    static final int[] AD_COURTS = {1, 2, 3, 4, 89};
    static final String CH = "causelist";
    private static final int REQ = 4001;
    private static final Object LOCK = new Object();

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("cause", Context.MODE_PRIVATE); }
    static boolean enabled(Context c) { return prefs(c).getBoolean("enabled", true); }

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CH, "Tomorrow's cause list", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Your cases found in the Supreme Court cause list for the next working day");
            c.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
    }

    /** The list to read: from noon on, the next working day; in the morning, today (Friday and Saturday skipped). */
    static Calendar target() {
        Calendar k = Calendar.getInstance(DHAKA);
        if (k.get(Calendar.HOUR_OF_DAY) >= 12) k.add(Calendar.DAY_OF_YEAR, 1);
        while (k.get(Calendar.DAY_OF_WEEK) == Calendar.FRIDAY || k.get(Calendar.DAY_OF_WEEK) == Calendar.SATURDAY) k.add(Calendar.DAY_OF_YEAR, 1);
        return k;
    }

    /* ---------------- schedule ---------------- */

    static void scheduleNext(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        PendingIntent pi = PendingIntent.getBroadcast(c, REQ, new Intent(c, CauseAlarmReceiver.class).setAction("bd.runningdiary.app.CAUSE"),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        am.cancel(pi);
        if (!enabled(c)) return;
        long now = System.currentTimeMillis();
        Calendar k = Calendar.getInstance(DHAKA);
        for (int day = 0; day < 2; day++) for (int[] s : SLOTS) {
            k.setTimeInMillis(now); k.add(Calendar.DAY_OF_YEAR, day);
            k.set(Calendar.HOUR_OF_DAY, s[0]); k.set(Calendar.MINUTE, s[1]); k.set(Calendar.SECOND, 0); k.set(Calendar.MILLISECOND, 0);
            if (k.getTimeInMillis() > now + 30_000) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, k.getTimeInMillis(), pi);
                prefs(c).edit().putLong("nextAt", k.getTimeInMillis()).apply();
                return;
            }
        }
    }

    static void enqueue(Context c) {
        OneTimeWorkRequest w = new OneTimeWorkRequest.Builder(CauseWorker.class)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build();
        WorkManager.getInstance(c).enqueueUniqueWork("cause-check", ExistingWorkPolicy.KEEP, w);
    }

    /** Opening the app between 9 pm and midnight (or 7 and 10 am) checks again if the last check is over 40 minutes old. */
    static void maybeCheckOnOpen(Context c) {
        if (!enabled(c)) return;
        Calendar k = Calendar.getInstance(DHAKA);
        int h = k.get(Calendar.HOUR_OF_DAY);
        if ((h >= 21 || (h >= 7 && h < 10)) && System.currentTimeMillis() - prefs(c).getLong("lastCheck", 0) > 40 * 60_000) enqueue(c);
        scheduleNext(c);
    }

    /* ---------------- fetching ---------------- */

    static String fetch(String url) throws Exception {
        Exception last = null;
        for (int attempt = 0; attempt < 3; attempt++) {
            HttpURLConnection h = null;
            try {
                h = (HttpURLConnection) new URL(url).openConnection();
                h.setConnectTimeout(30_000); h.setReadTimeout(120_000);
                h.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) RunningCaseDiary/1.0");
                h.setRequestProperty("Accept-Encoding", "gzip");
                h.setRequestProperty("Referer", SITE);
                int code = h.getResponseCode();
                if (code != 200) throw new Exception("website answered " + code);
                InputStream in = h.getInputStream();
                if ("gzip".equalsIgnoreCase(h.getContentEncoding())) in = new GZIPInputStream(in);
                ByteArrayOutputStream o = new ByteArrayOutputStream();
                byte[] buf = new byte[32768]; int n;
                while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
                return o.toString("UTF-8");
            } catch (Exception e) { last = e; Thread.sleep(2000L * (attempt + 1)); }
            finally { if (h != null) h.disconnect(); }
        }
        throw last;
    }

    static String benchListUrl(String dmy) { return SITE + "index.php/web/resources/resources/web/?page=bench_list.php&menu=00&div_id=2&date1=" + dmy; }
    static String benchUrl(String court, String bench, String dmy) { return SITE + "cause_list_print_without_result.php?court_id=" + court + "&date1=" + dmy + "&bench_id=" + bench; }
    static String adUrl(int court, String dmy) { return SITE + "cause_list_print_app.php?div_id=1&court_id=" + court + "&date1=" + dmy + "&result=1"; }

    /* ---------------- the check ---------------- */

    private static final class Page { String url, court, html; int adCourt = -1; String benchKey; }

    static String check(Context c, boolean manual) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(c);
            if (!enabled(c) && !manual) return "Cause list check is off.";
            JSONArray watch;
            try { watch = new JSONArray(p.getString("watch", "[]")); } catch (Exception e) { watch = new JSONArray(); }
            SimpleDateFormat dmyF = new SimpleDateFormat("dd/MM/yyyy", Locale.US); dmyF.setTimeZone(DHAKA);
            SimpleDateFormat isoF = new SimpleDateFormat("yyyy-MM-dd", Locale.US); isoF.setTimeZone(DHAKA);
            SimpleDateFormat longF = new SimpleDateFormat("EEEE d MMMM yyyy", Locale.US); longF.setTimeZone(DHAKA);
            SimpleDateFormat hm = new SimpleDateFormat("EEE d MMM, h:mm a", Locale.US); hm.setTimeZone(DHAKA);
            Calendar t = target();
            String dmy = dmyF.format(t.getTime()), iso = isoF.format(t.getTime()), day = longF.format(t.getTime());
            if (watch.length() == 0) return save(c, iso, "Checked " + hm.format(System.currentTimeMillis()) + ". No case numbers or tender numbers to look for yet.");

            // what was already read for this date
            boolean sameDay = iso.equals(p.getString("target", ""));
            Set<String> done = new HashSet<>();
            JSONArray hits = new JSONArray();
            JSONObject notified = new JSONObject();
            if (sameDay) {
                try { JSONArray d = new JSONArray(p.getString("done", "[]")); for (int i = 0; i < d.length(); i++) done.add(d.getString(i)); } catch (Exception ignored) { }
                try { hits = new JSONArray(p.getString("hits", "[]")); } catch (Exception ignored) { }
                try { notified = new JSONObject(p.getString("notified", "{}")); } catch (Exception ignored) { }
            }
            if (manual) done.clear();

            List<String[]> benches;
            String listHtml;
            try { listHtml = fetch(benchListUrl(dmy)); }
            catch (Exception e) { return save(c, iso, "Checked " + hm.format(System.currentTimeMillis()) + ". Could not reach the Supreme Court website (" + e.getMessage() + "). It will try again at the next check."); }
            benches = CauseParser.benches(listHtml, dmy);

            List<Page> pages = new ArrayList<>();
            for (String[] b : benches) { Page pg = new Page(); pg.url = benchUrl(b[0], b[1], dmy); pg.court = b[2]; pg.benchKey = "H" + b[0] + "_" + b[1]; if (!done.contains(pg.benchKey)) pages.add(pg); }
            for (int ac : AD_COURTS) { Page pg = new Page(); pg.url = adUrl(ac, dmy); pg.adCourt = ac; pg.benchKey = "A" + ac; if (!done.contains(pg.benchKey)) pages.add(pg); }

            ExecutorService ex = Executors.newFixedThreadPool(4);
            List<Future<?>> fs = new ArrayList<>();
            for (Page pg : pages) fs.add(ex.submit(() -> { try { pg.html = fetch(pg.url); } catch (Exception ignored) { } }));
            for (Future<?> f : fs) try { f.get(); } catch (Exception ignored) { }
            ex.shutdown();

            int failed = 0, read = 0, adLists = 0, newHits = 0; boolean notFinal = false;
            List<String> lines = new ArrayList<>();
            JSONObject single = null;
            for (Page pg : pages) {
                if (pg.html == null) { if (pg.adCourt < 0) failed++; continue; }
                if (pg.adCourt >= 0) {
                    if (AdParser.empty(pg.html)) { done.add(pg.benchKey); continue; }
                    adLists++;
                    String courtName = pg.adCourt == 89 ? "Appellate Division, Chamber Judge" : "Appellate Division, Court No. " + pg.adCourt;
                    for (AdParser.Row r : AdParser.parse(pg.html)) for (int i = 0; i < watch.length(); i++) {
                        JSONObject w = watch.optJSONObject(i); if (w == null) continue;
                        String how = AdParser.match(r, w.optString("adType"), w.optString("no"), w.optString("year"), w.optString("party"));
                        if (how == null) continue;
                        JSONObject h = hit(w, iso, courtName, r.bench + (r.time.isEmpty() ? "" : ", " + r.time), r.sl, false, "", r.type + " " + r.no + "/" + r.year, r.parties, how, pg.url);
                        if (add(hits, h)) { if (!notified.has(h.optString("key"))) { newHits++; lines.add(line(h)); single = w; put(notified, h.optString("key")); } }
                    }
                    done.add(pg.benchKey);
                    continue;
                }
                read++;
                CauseParser.Bench b = CauseParser.parse(pg.html);
                if (b.notFinal) notFinal = true;
                String courtName = b.court.isEmpty() ? pg.court : b.court;
                for (CauseParser.Row r : b.rows) for (int i = 0; i < watch.length(); i++) {
                    JSONObject w = watch.optJSONObject(i); if (w == null) continue;
                    String how = CauseParser.match(r, w.optString("type"), w.optString("no"), w.optString("suffix"), w.optString("year"), w.optString("tender"), w.optString("tenderYear"), w.optString("party"));
                    if (how == null) continue;
                    String listed = r.type.equalsIgnoreCase("In re") ? "In re, Tender No. " + r.tender + "/" + r.tenderYear : r.type + " " + r.no + r.suffix + "/" + r.year;
                    JSONObject h = hit(w, iso, courtName, b.judges, r.sl, r.with, r.section, listed, r.parties, how, pg.url);
                    if (add(hits, h)) { if (!notified.has(h.optString("key"))) { newHits++; lines.add(line(h)); single = w; put(notified, h.optString("key")); } }
                }
                if (!b.notFinal) done.add(pg.benchKey);
            }

            StringBuilder st = new StringBuilder("Checked " + hm.format(System.currentTimeMillis()) + " for " + day + ". ");
            int totalBenches = benches.size();
            if (totalBenches == 0) st.append("The High Court Division list for that day is not published yet (or the Court is not sitting). ");
            else st.append(totalBenches).append(" High Court Division benches").append(failed > 0 ? ", " + failed + " could not be read and will be tried again" : "").append(". ");
            if (adLists > 0) st.append("Appellate Division lists read: ").append(adLists).append(". ");
            if (notFinal) st.append("Some lists say “not yet final”; they will be read again. ");
            st.append(hits.length() == 0 ? "None of your " + watch.length() + " cases is listed so far." : hits.length() + " of your cases listed.");

            if (newHits > 0) {
                String title = (newHits == 1 ? "1 of your cases is" : newHits + " of your cases are") + " in the list for " + day;
                JSONArray calls = new JSONArray();
                if (newHits == 1 && single != null) {
                    try {
                        if (!single.optString("ownerPhone").isEmpty()) calls.put(new JSONObject().put("label", "Call petitioner").put("number", single.optString("ownerPhone")));
                        if (!single.optString("refPhone").isEmpty()) calls.put(new JSONObject().put("label", "Call reference").put("number", single.optString("refPhone")));
                    } catch (Exception ignored) { }
                }
                notify(c, ("cause" + iso + hits.length()).hashCode(), title, String.join("\n\n", lines), calls);
            } else if (totalBenches > 0 && failed == 0 && hits.length() == 0 && !notified.has("none") && p.getBoolean("notifyNone", true)) {
                notify(c, ("none" + iso).hashCode(), "Cause list for " + day, "None of your " + watch.length() + " running cases and filings is in the list.", new JSONArray());
                put(notified, "none");
            }

            JSONArray doneA = new JSONArray(); for (String d : done) doneA.put(d);
            p.edit().putString("target", iso).putString("targetText", day).putString("done", doneA.toString())
                    .putString("hits", hits.toString()).putString("notified", notified.toString()).apply();
            return save(c, iso, st.toString());
        }
    }

    private static void put(JSONObject o, String k) { try { o.put(k, System.currentTimeMillis()); } catch (Exception ignored) { } }

    private static JSONObject hit(JSONObject w, String iso, String court, String judges, String sl, boolean with, String section, String listed, String parties, String how, String url) {
        JSONObject h = new JSONObject();
        try {
            h.put("key", w.optString("id") + "|" + iso + "|" + court + "|" + sl + "|" + listed).put("id", w.optString("id")).put("kind", w.optString("kind"))
                    .put("label", w.optString("label")).put("date", iso).put("court", court).put("judges", judges).put("sl", sl).put("with", with)
                    .put("section", section).put("listed", listed).put("parties", parties).put("how", how).put("url", url);
        } catch (Exception ignored) { }
        return h;
    }

    private static boolean add(JSONArray hits, JSONObject h) {
        String k = h.optString("key");
        for (int i = 0; i < hits.length(); i++) if (k.equals(hits.optJSONObject(i).optString("key"))) return true;
        hits.put(h);
        return true;
    }

    private static String line(JSONObject h) {
        String how = h.optString("how");
        String why = "tender".equals(how) ? " (by tender number)" : "connected".equals(how) ? " (connected matter: " + h.optString("listed") + ")" : "name".equals(how) ? " (by party name, please check: " + h.optString("listed") + ")" : "";
        return h.optString("label") + why + "\n" + h.optString("court") + ", Sl. " + h.optString("sl") + (h.optBoolean("with") ? " (with)" : "")
                + (h.optString("section").isEmpty() ? "" : ", " + h.optString("section")) + (h.optString("judges").isEmpty() ? "" : "\n" + h.optString("judges"));
    }

    private static String save(Context c, String iso, String status) {
        prefs(c).edit().putLong("lastCheck", System.currentTimeMillis()).putString("lastStatus", status).apply();
        MainActivity a = MainActivity.current();
        if (a != null) a.causeUpdated();
        return status;
    }

    static void notify(Context c, int id, String title, String body, JSONArray calls) {
        if (!Reminders.allowed(c)) return;
        ensureChannel(c);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra("go", "causelist");
        PendingIntent pi = PendingIntent.getActivity(c, 7, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH)
                .setSmallIcon(R.drawable.ic_stat).setColor(0xFF0F5C4A)
                .setContentTitle(title).setContentText(body.split("\n")[0])
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setContentIntent(pi).setAutoCancel(true);
        for (int k = 0; calls != null && k < calls.length() && k < 2; k++) {
            JSONObject o = calls.optJSONObject(k);
            String num = o == null ? "" : o.optString("number").replaceAll("[^0-9+]", "");
            if (num.isEmpty()) continue;
            Intent dial = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + num)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            b.addAction(0, o.optString("label", "Call"), PendingIntent.getActivity(c, 7100 + k, dial, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        try { NotificationManagerCompat.from(c).notify(id, b.build()); } catch (SecurityException ignored) { }
    }

    static String state(Context c) {
        SharedPreferences p = prefs(c);
        JSONObject o = new JSONObject();
        try {
            o.put("enabled", enabled(c)).put("notifyNone", p.getBoolean("notifyNone", true)).put("lastCheck", p.getLong("lastCheck", 0)).put("nextAt", p.getLong("nextAt", 0))
                    .put("lastStatus", p.getString("lastStatus", "")).put("target", p.getString("target", "")).put("targetText", p.getString("targetText", ""))
                    .put("hits", new JSONArray(p.getString("hits", "[]"))).put("watching", new JSONArray(p.getString("watch", "[]")).length())
                    .put("busy", p.getBoolean("busy", false));
        } catch (Exception ignored) { }
        return o.toString();
    }

    private CauseWatch() { }
}
