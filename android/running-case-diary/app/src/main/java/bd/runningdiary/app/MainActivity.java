package bd.runningdiary.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

/** Shows the Running Case Diary (bundled in assets/www) full screen. Data stays in the app's own storage. */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String START = "https://" + HOST + "/assets/www/index.html";
    private static final int FILE_REQ = 41, NOTIF_REQ = 42;

    WebView web;
    private static java.lang.ref.WeakReference<MainActivity> CUR = new java.lang.ref.WeakReference<>(null);
    static MainActivity current() { return CUR.get(); }
    void causeUpdated() { if (web != null) web.post(() -> web.evaluateJavascript("window.rcdCauseUpdated && window.rcdCauseUpdated()", null)); }
    private ValueCallback<Uri[]> fileCb;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Reminders.ensureChannel(this);
        CauseWatch.ensureChannel(this);
        CUR = new java.lang.ref.WeakReference<>(this);
        web = new WebView(this);
        web.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setSupportMultipleWindows(false);   // target=_blank links come to shouldOverrideUrlLoading
        s.setTextZoom(100);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web.addJavascriptInterface(new Bridge(this), "AndroidBridge");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return loader.shouldInterceptRequest(r.getUrl());
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (HOST.equals(u.getHost())) return false;
                openOutside(u);
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                String[] types = p.getAcceptTypes();
                String mime = "*/*";
                if (types != null && types.length == 1 && types[0] != null && types[0].contains("/") && !types[0].contains(",")) mime = types[0];
                i.setType(mime);
                if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try { startActivityForResult(Intent.createChooser(i, "Choose file"), FILE_REQ); }
                catch (ActivityNotFoundException e) { fileCb = null; return false; }
                return true;
            }
        });

        if (saved != null) web.restoreState(saved);
        else {
            String g = getIntent() == null ? null : getIntent().getStringExtra("go");
            web.loadUrl(g != null && g.matches("[a-z]+") ? START + "#" + g : START);
        }
    }

    void openOutside(Uri u) {
        try {
            Intent i = "tel".equals(u.getScheme()) ? new Intent(Intent.ACTION_DIAL, u) : new Intent(Intent.ACTION_VIEW, u);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app on this phone can open that link.", Toast.LENGTH_SHORT).show();
        }
    }

    static final int SMS_REQ = 77;
    void askSms() {
        if (checkSelfPermission(Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{Manifest.permission.SEND_SMS}, SMS_REQ);
        else smsPage();
    }
    void smsPage() { if (web != null) web.evaluateJavascript("window.autoMsgRefresh && window.autoMsgRefresh()", null); AutoMessages.arm(this); }

    void askNotifications() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIF_REQ);
        } else if (!Reminders.allowed(this)) {
            Intent i = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
            try { startActivity(i); } catch (ActivityNotFoundException ignored) { }
        } else notifyPage();
    }

    void notifyPage() { web.post(() -> web.evaluateJavascript("window.rcdNotifChanged && window.rcdNotifChanged()", null)); }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (code == NOTIF_REQ) notifyPage();
        if (code == SMS_REQ) smsPage();
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != FILE_REQ || fileCb == null) return;
        Uri[] out = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                out = new Uri[n];
                for (int k = 0; k < n; k++) out[k] = data.getClipData().getItemAt(k).getUri();
            } else if (data.getData() != null) out = new Uri[]{data.getData()};
        }
        fileCb.onReceiveValue(out);
        fileCb = null;
    }

    @Override
    protected void onResume() { super.onResume(); CUR = new java.lang.ref.WeakReference<>(this); if (web != null) web.post(() -> web.evaluateJavascript("window.rcdResumed && window.rcdResumed()", null)); CauseWatch.maybeCheckOnOpen(this); }

    @Override
    protected void onNewIntent(Intent i) { super.onNewIntent(i); goTo(i); }

    /** A tap on a reminder opens the Calls list. */
    private void goTo(Intent i) {
        String g = i == null ? null : i.getStringExtra("go");
        if (g != null && g.matches("[a-z]+") && web != null) web.evaluateJavascript("location.hash='#" + g + "'", null);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // close an open panel first, then go back between sections, then leave the app
        web.evaluateJavascript("(function(){var s=document.querySelector('.sheet.open');if(s){var b=s.querySelector('[data-close]');if(b){b.click();return 'closed';}}if(location.hash&&location.hash!=='#home'){location.hash='#home';return 'home';}return 'exit';})()",
                v -> { if (v != null && v.contains("exit")) finish(); });
    }
}
