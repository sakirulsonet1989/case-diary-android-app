package bd.runningdiary.app;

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
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Running Case Diary");
                Uri u = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (u == null) throw new Exception("Could not create the file");
                try (OutputStream o = cr.openOutputStream(u)) { if (o == null) throw new Exception("Could not write"); o.write(data); }
                a.runOnUiThread(() -> Toast.makeText(a, "Saved in Downloads › Running Case Diary: " + safe(name), Toast.LENGTH_LONG).show());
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

    /** calls: JSON array of {label, number}; each becomes a button on the notification that opens the dialer. */
    @JavascriptInterface
    public void notifyNow(String title, String body, String calls) { Reminders.show(a, 1, title, body, calls); }

    /** JSON array of {at: epoch ms, key, title, body, calls:[{label, number}]}: every extension reminder still to come. */
    @JavascriptInterface
    public void scheduleAlerts(String json) { Reminders.schedule(a, json); }


    /* ---- tomorrow's cause list ---- */
    /** JSON array of {id, kind, label, type, adType, no, suffix, year, tender, tenderYear, party, ownerPhone, refPhone}. */
    @JavascriptInterface
    public void setCauseWatch(String json) { CauseWatch.prefs(a).edit().putString("watch", json == null ? "[]" : json).apply(); CauseWatch.scheduleNext(a); }

    @JavascriptInterface
    public void setCauseConfig(boolean enabled, boolean notifyNone) { CauseWatch.prefs(a).edit().putBoolean("enabled", enabled).putBoolean("notifyNone", notifyNone).apply(); CauseWatch.scheduleNext(a); }

    @JavascriptInterface
    public String getCauseState() { return CauseWatch.state(a); }

    /** Reads the whole list again now, in the background. */
    @JavascriptInterface
    public void causeCheckNow() {
        androidx.work.OneTimeWorkRequest w = new androidx.work.OneTimeWorkRequest.Builder(CauseWorker.class)
                .setInputData(new androidx.work.Data.Builder().putBoolean("manual", true).build())
                .setConstraints(new androidx.work.Constraints.Builder().setRequiredNetworkType(androidx.work.NetworkType.CONNECTED).build()).build();
        androidx.work.WorkManager.getInstance(a).enqueueUniqueWork("cause-check", androidx.work.ExistingWorkPolicy.REPLACE, w);
        CauseWatch.prefs(a).edit().putBoolean("busy", true).apply();
    }
}
