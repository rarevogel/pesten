package nl.rarevogel.pesten;

import android.app.Activity;
import android.os.Bundle;
import android.os.Build;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.graphics.Color;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

public class MainActivity extends Activity {
    private WebView web;
    private LanServer lan;
    private static final int PORT = 8765;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setStatusBarColor(Color.parseColor("#0d3b26"));
        getWindow().setNavigationBarColor(Color.parseColor("#0b3823"));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0b3823"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new Bridge(), "AndroidHost");
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0b3823"));
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        // Android 15 tekent apps tot in de statusbalk: houd de pagina daarbuiten
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                int t, bo, l, r;
                if (Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                    t = i.top; bo = i.bottom; l = i.left; r = i.right;
                } else {
                    t = in.getSystemWindowInsetTop(); bo = in.getSystemWindowInsetBottom(); l = in.getSystemWindowInsetLeft(); r = in.getSystemWindowInsetRight();
                }
                v.setPadding(l, t, r, bo);
                return in;
            }
        });
        if (b != null) web.restoreState(b); else web.loadUrl("file:///android_asset/index.html");
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override
    protected void onDestroy() {
        if (lan != null) lan.stop();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.__terug ? window.__terug() : false", new ValueCallback<String>() {
            public void onReceiveValue(String v) { if (!"true".equals(v)) MainActivity.super.onBackPressed(); }
        });
    }

    private void js(final String code) {
        runOnUiThread(new Runnable() { public void run() { web.evaluateJavascript(code, null); } });
    }

    private byte[] asset(String name) {
        try {
            InputStream in = getAssets().open(name);
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] buf = new byte[16384]; int n;
            while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
            in.close();
            return o.toByteArray();
        } catch (Exception e) { return null; }
    }

    /** Wordt vanuit JavaScript aangeroepen als window.AndroidHost.* */
    public class Bridge {
        @JavascriptInterface
        public String startServer() {
            String ip = LanServer.localAddress();
            if (ip == null) return "";
            if (lan == null) {
                lan = new LanServer(new LanServer.Assets() {
                    public byte[] get(String path) { return path.contains("..") ? null : asset(path); }
                }, new LanServer.Listener() {
                    public void onOpen(int id) { js("window.__lan && __lan.onOpen(" + id + ")"); }
                    public void onMessage(int id, String text) { js("window.__lan && __lan.onMessage(" + id + "," + JSONObject.quote(text) + ")"); }
                    public void onClose(int id) { js("window.__lan && __lan.onClose(" + id + ")"); }
                });
            }
            int port = lan.start(PORT);
            return port > 0 ? ip + ":" + port : "";
        }
        @JavascriptInterface public void send(String id, String text) { if (lan != null) try { lan.send(Integer.parseInt(id), text); } catch (NumberFormatException e) { } }
        @JavascriptInterface public void stopServer() { if (lan != null) lan.stop(); }
        @JavascriptInterface public void keepScreenOn(final boolean on) {
            runOnUiThread(new Runnable() { public void run() {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } });
        }
    }
}
