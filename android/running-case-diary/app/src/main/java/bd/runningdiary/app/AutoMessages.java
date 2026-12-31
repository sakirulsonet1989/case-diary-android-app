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
import android.os.Build;
import android.telephony.SmsManager;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;

/**
 * Automatic reminder messages to the petitioner / reference before an interim order ends.
 * The page sends the full list of planned messages; each one is sent once (by its key) at its time,
 * by SMS from this phone and/or by the WhatsApp Business Cloud API, even when the app is closed.
 */
public final class AutoMessages {
    private AutoMessages() { }
    static final String CH = "automsg";
    private static final int REQ = 5001;
    private static final long LATE = 3L * 24 * 3600 * 1000;   // still send up to 3 days late (phone off)
    private static final long RETRY = 3600L * 1000;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("automsg", Context.MODE_PRIVATE); }

    static boolean smsAllowed(Context c) { return c.checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED; }

    static synchronized void schedule(Context c, String json) {
        try { new JSONArray(json); } catch (Exception e) { return; }
        prefs(c).edit().putString("list", json).apply();
        arm(c);
    }

    private static JSONObject obj(SharedPreferences p, String k) { try { return new JSONObject(p.getString(k, "{}")); } catch (Exception e) { return new JSONObject(); } }

    static synchronized void arm(Context c) {
        SharedPreferences p = prefs(c);
        long now = System.currentTimeMillis(), next = Long.MAX_VALUE;
        JSONObject sent = obj(p, "sent"), tries = obj(p, "tries");
        try {
            JSONArray l = new JSONArray(p.getString("list", "[]"));
            for (int i = 0; i < l.length(); i++) {
                JSONObject o = l.getJSONObject(i); String k = o.optString("key");
                if (sent.has(k)) continue;
                long at = o.optLong("at"); if (at < now - LATE) continue;
                JSONObject t = tries.optJSONObject(k);
                if (t != null) { if (t.optInt("n") >= 3) continue; at = Math.max(at, t.optLong("last") + RETRY); }
                next = Math.min(next, at);
            }
        } catch (Exception ignored) { }
        AlarmManager am = c.getSystemService(AlarmManager.class);
        PendingIntent pi = PendingIntent.getBroadcast(c, REQ, new Intent(c, AutoMsgReceiver.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        am.cancel(pi);
        if (next == Long.MAX_VALUE) return;
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, Math.max(next, now + 5000), pi);
    }

    /** Sends everything that is due. Runs on a background thread. */
    static void sendDue(Context c) {
        ArrayList<String> done = new ArrayList<>(), failed = new ArrayList<>();
        synchronized (AutoMessages.class) {
            SharedPreferences p = prefs(c);
            long now = System.currentTimeMillis();
            JSONObject sent = obj(p, "sent"), tries = obj(p, "tries");
            try {
                JSONArray l = new JSONArray(p.getString("list", "[]"));
                for (int i = 0; i < l.length(); i++) {
                    JSONObject o = l.getJSONObject(i); String k = o.optString("key");
                    if (sent.has(k)) continue;
                    long at = o.optLong("at"); if (at > now + 30000 || at < now - LATE) continue;
                    JSONObject t = tries.optJSONObject(k);
                    if (t != null && (t.optInt("n") >= 3 || now < t.optLong("last") + RETRY - 30000)) continue;
                    String err = send(c, o);
                    if (err == null) { sent.put(k, now); tries.remove(k); done.add(o.optString("name") + " (" + label(o) + ")"); }
                    else { JSONObject n = new JSONObject().put("n", t == null ? 1 : t.optInt("n") + 1).put("last", now); tries.put(k, n); failed.add(o.optString("name") + ": " + err); }
                    log(p, o, err, now);
                }
            } catch (Exception ignored) { }
            // forget keys of messages no longer planned, after 400 days
            for (Iterator<String> it = sent.keys(); it.hasNext(); ) { String k = it.next(); if (sent.optLong(k) < now - 400L * 24 * 3600 * 1000) it.remove(); }
            p.edit().putString("sent", sent.toString()).putString("tries", tries.toString()).apply();
        }
        if (!done.isEmpty() || !failed.isEmpty()) {
            StringBuilder b = new StringBuilder();
            if (!done.isEmpty()) b.append("Sent to: ").append(String.join(", ", done));
            if (!failed.isEmpty()) b.append(b.length() > 0 ? "\n" : "").append("Not sent: ").append(String.join("; ", failed));
            notify(c, done.isEmpty() ? "Reminder messages could not be sent" : "Reminder messages sent (" + done.size() + ")", b.toString());
        }
        arm(c);
    }

    private static String label(JSONObject o) { return "wa".equals(o.optString("ch")) ? "WhatsApp" : "SMS"; }

    private static void log(SharedPreferences p, JSONObject o, String err, long now) {
        try {
            JSONArray l = new JSONArray(p.getString("log", "[]"));
            l.put(new JSONObject().put("at", now).put("key", o.optString("key")).put("ch", o.optString("ch")).put("to", o.optString("to"))
                    .put("name", o.optString("name")).put("case", o.optString("case")).put("ok", err == null).put("err", err == null ? "" : err));
            JSONArray out = new JSONArray(); for (int i = Math.max(0, l.length() - 300); i < l.length(); i++) out.put(l.get(i));
            p.edit().putString("log", out.toString()).apply();
        } catch (Exception ignored) { }
    }

    static String send(Context c, JSONObject o) {
        String to = o.optString("to").replaceAll("[^0-9+]", "");
        if (to.length() < 6) return "no number";
        if ("wa".equals(o.optString("ch"))) return sendWa(c, to, o);
        if (!smsAllowed(c)) return "SMS permission is off";
        try {
            SmsManager sm = Build.VERSION.SDK_INT >= 31 ? c.getSystemService(SmsManager.class) : SmsManager.getDefault();
            if (sm == null) return "no SIM for SMS";
            ArrayList<String> parts = sm.divideMessage(o.optString("text"));
            sm.sendMultipartTextMessage(to, null, parts, null, null);
            return null;
        } catch (Exception e) { return "SMS failed: " + e.getClass().getSimpleName(); }
    }

    private static String sendWa(Context c, String to, JSONObject o) {
        JSONObject w = obj(prefs(c), "wa");
        String id = w.optString("id"), token = w.optString("token"), tpl = w.optString("tpl");
        if (id.isEmpty() || token.isEmpty() || tpl.isEmpty()) return "WhatsApp Business is not set up";
        String d = to.replace("+", ""); if (d.startsWith("0") && d.length() == 11) d = "88" + d;
        HttpURLConnection h = null;
        try {
            JSONArray params = new JSONArray(); JSONArray src = o.optJSONArray("params");
            for (int i = 0; src != null && i < src.length(); i++) params.put(new JSONObject().put("type", "text").put("text", src.optString(i).isEmpty() ? "-" : src.optString(i)));
            JSONObject t = new JSONObject().put("name", tpl).put("language", new JSONObject().put("code", w.optString("lang", "bn")));
            if (params.length() > 0) t.put("components", new JSONArray().put(new JSONObject().put("type", "body").put("parameters", params)));
            JSONObject body = new JSONObject().put("messaging_product", "whatsapp").put("to", d).put("type", "template").put("template", t);
            h = (HttpURLConnection) new URL("https://graph.facebook.com/v21.0/" + id.replaceAll("[^0-9]", "") + "/messages").openConnection();
            h.setConnectTimeout(20000); h.setReadTimeout(30000); h.setRequestMethod("POST"); h.setDoOutput(true);
            h.setRequestProperty("Authorization", "Bearer " + token); h.setRequestProperty("Content-Type", "application/json");
            try (OutputStream os = h.getOutputStream()) { os.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            int code = h.getResponseCode();
            if (code >= 200 && code < 300) return null;
            String msg = "";
            try (InputStream is = h.getErrorStream()) { if (is != null) { byte[] b = new byte[600]; int n = is.read(b); if (n > 0) msg = new String(b, 0, n, StandardCharsets.UTF_8); } }
            try { msg = new JSONObject(msg).getJSONObject("error").optString("message", msg); } catch (Exception ignored) { }
            return "WhatsApp " + code + (msg.isEmpty() ? "" : ": " + msg);
        } catch (Exception e) { return "WhatsApp: no internet or blocked (" + e.getClass().getSimpleName() + ")"; }
        finally { if (h != null) h.disconnect(); }
    }

    static void setWa(Context c, String json) {
        try {
            JSONObject in = new JSONObject(json), w = obj(prefs(c), "wa");
            for (String k : new String[]{"id", "tpl", "lang"}) if (in.has(k)) w.put(k, in.optString(k).trim());
            if (in.has("token") && !in.optString("token").trim().isEmpty()) w.put("token", in.optString("token").trim());
            if (in.optBoolean("clear")) w = new JSONObject();
            prefs(c).edit().putString("wa", w.toString()).apply();
        } catch (Exception ignored) { }
    }

    static String waInfo(Context c) {
        JSONObject w = obj(prefs(c), "wa");
        try { return new JSONObject().put("id", w.optString("id")).put("tpl", w.optString("tpl")).put("lang", w.optString("lang", "bn")).put("hasToken", !w.optString("token").isEmpty()).toString(); }
        catch (Exception e) { return "{}"; }
    }

    static String state(Context c) {
        SharedPreferences p = prefs(c);
        try { return new JSONObject().put("sms", smsAllowed(c)).put("sent", obj(p, "sent")).put("log", new JSONArray(p.getString("log", "[]"))).put("wa", new JSONObject(waInfo(c))).toString(); }
        catch (Exception e) { return "{}"; }
    }

    /** One message now (test). */
    static void sendNow(Context c, String json) {
        new Thread(() -> {
            try { JSONObject o = new JSONObject(json); String err = send(c, o); log(prefs(c), o, err, System.currentTimeMillis());
                notify(c, err == null ? "Test message sent" : "Test message not sent", err == null ? "Sent to " + o.optString("to") + " (" + label(o) + ")" : err);
            } catch (Exception ignored) { }
        }).start();
    }

    static void notify(Context c, String title, String body) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CH, "Automatic reminder messages", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("Reports of the SMS and WhatsApp reminders sent to petitioners and references");
            c.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        NotificationCompat.Builder nb = new NotificationCompat.Builder(c, CH).setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body)).setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(c, 5002, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        try { NotificationManagerCompat.from(c).notify(5003 + (int) (System.currentTimeMillis() % 1000), nb.build()); } catch (SecurityException ignored) { }
    }
}
