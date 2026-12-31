package bd.casediary.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/** Small set of phone functions the page can call: save a file, open a file, reminders. */
public class Bridge {
    private final MainActivity a;
    Bridge(MainActivity a) { this.a = a; }

    private static String safe(String n) {
        String s = n == null ? "file" : n.replaceAll("[\\\\/:*?\"<>|]+", "-").trim();
        return s.isEmpty() ? "file" : s;
    }

    private File shared(String name, byte[] data) throws Exception {
        File dir = new File(a.getCacheDir(), "shared");
        if (!dir.exists() && !dir.mkdirs()) throw new Exception("No space");
        File f = new File(dir, safe(name));
        try (FileOutputStream o = new FileOutputStream(f)) { o.write(data); }
        return f;
    }

    /** Saves to the phone's Downloads folder (Android 10+), or offers the share sheet on older phones. */
    @JavascriptInterface
    public String saveFile(String name, String mime, String b64) {
        try {
            byte[] data = Base64.decode(b64, Base64.DEFAULT);
            String type = (mime == null || mime.isEmpty()) ? "application/octet-stream" : mime.split(";")[0];
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = a.getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, safe(name));
                v.put(MediaStore.MediaColumns.MIME_TYPE, type);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Case diary");
                Uri u = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (u == null) throw new Exception("Could not create the file");
                try (OutputStream o = cr.openOutputStream(u)) { if (o == null) throw new Exception("Could not write"); o.write(data); }
                a.runOnUiThread(() -> Toast.makeText(a, "Saved in Downloads › Case diary: " + safe(name), Toast.LENGTH_LONG).show());
                return "ok";
            }
            File f = shared(name, data);
            Uri u = FileProvider.getUriForFile(a, a.getPackageName() + ".files", f);
            Intent s = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            a.runOnUiThread(() -> a.startActivity(Intent.createChooser(s, "Save or send " + safe(name))));
            return "ok";
        } catch (Exception e) {
            return "The file could not be saved: " + e.getMessage();
        }
    }

    /** Opens an attached order (PDF or photo) in the phone's viewer. */
    @JavascriptInterface
    public String openFile(String name, String mime, String b64) {
        try {
            File f = shared(name, Base64.decode(b64, Base64.DEFAULT));
            Uri u = FileProvider.getUriForFile(a, a.getPackageName() + ".files", f);
            Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(u, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            a.runOnUiThread(() -> {
                try { a.startActivity(i); }
                catch (Exception e) { Toast.makeText(a, "No app on this phone can open this file.", Toast.LENGTH_LONG).show(); }
            });
            return "ok";
        } catch (Exception e) {
            return "The file could not be opened: " + e.getMessage();
        }
    }

    @JavascriptInterface
    public String notificationsAllowed() { return Reminders.allowed(a) ? "yes" : "no"; }

    @JavascriptInterface
    public void requestNotifications() { a.runOnUiThread(a::askNotifications); }

    /* ---------- automatic reminder messages (SMS / WhatsApp Business) ---------- */
    /** JSON array of {key, at, ch: "sms"|"wa", to, name, case, text, params:[...]}: every planned message. Each key is sent once. */
    @JavascriptInterface
    public void scheduleMessages(String json) { AutoMessages.schedule(a, json); }
    /** {sms: permission on, sent: {key: time}, log: [...], wa: {id, tpl, lang, hasToken}} */
    @JavascriptInterface
    public String autoState() { return AutoMessages.state(a); }
    @JavascriptInterface
    public void requestSms() { a.runOnUiThread(a::askSms); }
    @JavascriptInterface
    public void setWaApi(String json) { AutoMessages.setWa(a, json); }
    @JavascriptInterface
    public void sendMessageNow(String json) { AutoMessages.sendNow(a, json); }

    @JavascriptInterface
    public void notifyNow(String title, String body) { Reminders.show(a, 1, title, body); }

    /** JSON array of {at: epoch ms, title, body}: the reminders for the next mornings. */
    @JavascriptInterface
    public void scheduleReminders(String json) { Reminders.schedule(a, json); }

    /* ---- Judge-in-Chamber list watch ---- */
    /** JSON array of {id, label, type, no, year, party}: the Appellate Division numbers to look for. */
    @JavascriptInterface
    public void setChamberWatch(String json) { ChamberWatch.prefs(a).edit().putString("watch", json == null ? "[]" : json).apply(); ChamberWatch.scheduleNext(a); }

    @JavascriptInterface
    public void setChamberConfig(boolean enabled, String link) {
        String l = link == null || link.trim().isEmpty() ? ChamberWatch.DEFAULT_LINK : link.trim();
        ChamberWatch.prefs(a).edit().putBoolean("enabled", enabled).putString("link", l).apply();
        ChamberWatch.scheduleNext(a);
    }

    @JavascriptInterface
    public String getChamberState() { return ChamberWatch.state(a); }

    @JavascriptInterface
    public void chamberCheckNow() { new Thread(() -> ChamberWatch.check(a.getApplicationContext(), true)).start(); }

    @JavascriptInterface
    public void hideChamberHit(String key) { ChamberWatch.hide(a, key); }
}
