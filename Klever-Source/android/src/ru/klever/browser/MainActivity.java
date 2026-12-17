package ru.klever.browser;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.InputMethodManager;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** A local, network-isolated UI and a separate, unprivileged WebView for each website. */
public final class MainActivity extends Activity {
    private static final String LOCAL = "https://klever.invalid/";
    private static final String INDEX = LOCAL + "index.html";
    private static final int PICK_FILES = 31;
    private final Map<String, Tab> tabs = new HashMap<>();
    private final ArrayList<WebView> popups = new ArrayList<>();
    private FrameLayout root;
    private WebView shell;
    private JSONObject viewport;
    private boolean ready, disposed;
    private String pendingUrl;
    private Tab visible;
    private View video;
    private WebChromeClient.CustomViewCallback videoCallback;
    private ValueCallback<Uri[]> upload;
    private AlertDialog downloadDialog;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        WebView.setWebContentsDebuggingEnabled(false);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(16, 34, 28));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarContrastEnforced(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars() |
                        WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                root.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }
        shell = makeView(true);
        shell.setBackgroundColor(Color.TRANSPARENT);
        shell.setWebViewClient(new ShellClient());
        shell.addJavascriptInterface(new ShellBridge(), "Klever");
        root.addView(shell, -1, -1);
        shell.loadUrl(INDEX);
        if (saved == null) receiveLink(getIntent());
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView makeView(boolean isUi) {
        WebView view = new WebView(this);
        view.setSaveEnabled(false);
        view.setFocusableInTouchMode(true);
        WebSettings settings = view.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setGeolocationEnabled(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(true);
        settings.setSupportZoom(!isUi);
        settings.setBuiltInZoomControls(!isUi);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(!isUi);
        settings.setLoadWithOverviewMode(!isUi);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false);
        if (isUi) {
            settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
            settings.setTextZoom(100);
            view.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
            view.setWebChromeClient(new WebChromeClient());
        }
        return view;
    }

    private static boolean website(String url) {
        if (url == null || url.length() > 16384 || url.indexOf('\\') >= 0) return false;
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme(), host = uri.getHost();
        return ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme)) &&
                uri.getEncodedUserInfo() == null && host != null && !host.isEmpty() && host.indexOf('@') < 0 &&
                !"klever.invalid".equalsIgnoreCase(host) && !"ui.klever.invalid".equalsIgnoreCase(host);
    }

    private static WebResourceResponse denied() {
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null,
                new ByteArrayInputStream(new byte[0]));
    }

    private final class ShellClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri uri = req.getUrl();
            if (!uri.toString().startsWith(LOCAL) || !"GET".equals(req.getMethod())) return denied();
            if (req.isForMainFrame() && !INDEX.equals(uri.toString())) return denied();
            String path = uri.getPath();
            if (path == null || path.contains("..") || path.contains("\\") || path.startsWith("//")) return denied();
            path = path.substring(1);
            String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
            String mime;
            switch (ext) {
                case "html": mime = "text/html"; break;
                case "js": case "mjs": mime = "application/javascript"; break;
                case "css": mime = "text/css"; break;
                case "svg": mime = "image/svg+xml"; break;
                case "woff": case "woff2": mime = "font/" + ext; break;
                default: mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            }
            if (mime == null) return denied();
            try {
                InputStream stream = getAssets().open(path);
                Map<String, String> headers = new HashMap<>();
                headers.put("Content-Security-Policy", "default-src 'none'; script-src 'self'; " +
                        "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; " +
                        "frame-src 'none'; frame-ancestors 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'");
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, stream);
            } catch (IOException ignored) {
                return denied();
            }
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            ready = false;
            shell = null;
            dispose(view);
            if (!disposed) recreate();
            return true;
        }
    }

    private final class ShellBridge {
        @JavascriptInterface public void postMessage(String raw) {
            if (raw == null || raw.length() > 65536) return;
            runOnUiThread(() -> {
                if (disposed || shell == null || !INDEX.equals(shell.getUrl())) return;
                try { dispatch(new JSONObject(raw)); }
                catch (JSONException ignored) { }
            });
        }
    }

    private void send(Object... pairs) {
        if (disposed || !ready || !INDEX.equals(shell.getUrl())) return;
        JSONObject data = new JSONObject();
        try {
            for (int i = 0; i < pairs.length; i += 2) data.put((String)pairs[i], pairs[i + 1]);
        } catch (JSONException ignored) { return; }
        String message = data.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        shell.evaluateJavascript("window.receiveKlever(" + message + ")", null);
    }

    private void dispatch(JSONObject cmd) {
        String type = cmd.optString("type"), id = cmd.optString("id");
        Tab tab = tabs.get(id);
        switch (type) {
            case "ready":
                ready = true;
                if (pendingUrl != null) {
                    send("type", "new", "url", pendingUrl);
                    pendingUrl = null;
                }
                break;
            case "theme": theme(cmd.optString("color"), cmd.optBoolean("dark")); break;
            case "view": viewport = cmd; placeViews(); break;
            case "open":
                String url = cmd.optString("url");
                if (!id.matches("[A-Za-z0-9._-]{1,100}")) return;
                if (!website(url)) {
                    send("type", "error", "id", id, "message", "Нужен адрес HTTP или HTTPS");
                    return;
                }
                if (tab == null) {
                    tab = new Tab(id);
                    tabs.put(id, tab);
                    placeViews();
                }
                if (shell.hasFocus()) hideKeyboard();
                tab.lastUrl = url;
                tab.view.loadUrl(url);
                break;
            case "close":
                if (tab != null) {
                    tabs.remove(id);
                    placeViews();
                    dispose(tab.view);
                }
                break;
            case "back": if (tab != null && tab.view.canGoBack()) tab.view.goBack(); break;
            case "forward": if (tab != null && tab.view.canGoForward()) tab.view.goForward(); break;
            case "reload": if (tab != null) tab.view.reload(); break;
            case "stop":
                if (tab != null) {
                    tab.view.stopLoading();
                    tab.busy = false;
                    tab.state();
                }
                break;
            case "clear":
                shell.clearCache(true);
                CookieManager.getInstance().removeAllCookies(removed -> {
                    CookieManager.getInstance().flush();
                    send("type", "notice", "message", "Кеш и файлы cookie удалены");
                });
                break;
            case "exit": finish(); break;
        }
    }

    private void theme(String color, boolean dark) {
        if (!color.matches("#[0-9A-Fa-f]{6}")) return;
        int bg = Color.parseColor(color);
        root.setBackgroundColor(bg);
        if (Build.VERSION.SDK_INT >= 30) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) controller.setSystemBarsAppearance(dark ? 0 : light, light);
        } else {
            getWindow().setStatusBarColor(bg);
            getWindow().setNavigationBarColor(bg);
            getWindow().getDecorView().setSystemUiVisibility(dark ? 0 :
                    View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    private void placeViews() {
        if (viewport == null) return;
        float scale = (float)viewport.optDouble("scale", getResources().getDisplayMetrics().density);
        int x = Math.round((float)viewport.optDouble("x", 0) * scale);
        int y = Math.round((float)viewport.optDouble("y", 0) * scale);
        int w = Math.round((float)viewport.optDouble("w", 0) * scale);
        int h = Math.round((float)viewport.optDouble("h", 0) * scale);
        Tab next = w > 0 && h > 0 ? tabs.get(viewport.optString("id")) : null;
        if (visible != next) {
            endVideo();
            if (downloadDialog != null) downloadDialog.dismiss();
            if (visible != null) {
                if (visible.view.hasFocus()) {
                    hideKeyboard();
                    visible.view.clearFocus();
                }
                visible.view.setVisibility(View.GONE);
                visible.view.onPause();
            }
            visible = next;
            if (next != null) {
                next.view.onResume();
                next.view.setVisibility(View.VISIBLE);
            }
        }
        if (next == null) return;
        int zoom = Math.max(50, Math.min(300, viewport.optInt("zoom", 100)));
        WebSettings settings = next.view.getSettings();
        if (settings.getTextZoom() != zoom) settings.setTextZoom(zoom);
        FrameLayout.LayoutParams rect = new FrameLayout.LayoutParams(w, h, Gravity.TOP | Gravity.LEFT);
        rect.leftMargin = Math.max(0, x);
        rect.topMargin = Math.max(0, y);
        next.view.setLayoutParams(rect);
    }

    private void hideKeyboard() {
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(root.getWindowToken(), 0);
    }

    private final class Tab {
        final String id;
        final WebView view;
        String lastUrl;
        boolean busy, failed;

        Tab(String id) {
            this.id = id;
            view = makeView(false);
            view.setWebViewClient(new PageClient());
            view.setWebChromeClient(new PageChrome());
            view.setDownloadListener((url, ua, cd, mime, size) -> {
                if (this == visible) download(url, ua, cd, mime);
            });
            view.setVisibility(View.GONE);
            root.addView(view, -1, -1);
        }

        void state() {
            String url = view.getUrl();
            if (tabs.get(id) != this || failed || !website(url)) return;
            lastUrl = url;
            String title = view.getTitle();
            send("type", "state", "id", id, "url", url,
                    "title", title == null ? "" : title.substring(0, Math.min(512, title.length())),
                    "busy", busy, "progress", view.getProgress(),
                    "back", view.canGoBack(), "forward", view.canGoForward());
        }

        void error(String url, String message) {
            if (tabs.get(id) != this || failed) return;
            busy = false;
            failed = true;
            send("type", "error", "id", id, "url", website(url) ? url : lastUrl, "message", message);
        }

        final class PageClient extends WebViewClient {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame() || website(r.getUrl().toString())) return false;
                if (visible == Tab.this && r.hasGesture()) {
                    send("type", "notice", "message", "Поддерживаются ссылки HTTP и HTTPS");
                }
                return true;
            }
            @Override public void onPageStarted(WebView v, String url, Bitmap icon) {
                failed = false;
                busy = true;
                if (website(url)) lastUrl = url;
                state();
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (url == null || !url.equals(v.getUrl())) return;
                busy = false;
                state();
            }
            @Override public void doUpdateVisitedHistory(WebView v, String url, boolean reload) {
                state();
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                String url = r.getUrl().toString();
                switch (e.getErrorCode()) {
                    case ERROR_HOST_LOOKUP: error(url, "Не удалось найти сайт. Проверьте адрес и подключение к интернету."); break;
                    case ERROR_FAILED_SSL_HANDSHAKE: error(url, "Не удалось установить защищённое соединение."); break;
                    case ERROR_TIMEOUT: error(url, "Сайт слишком долго не отвечает."); break;
                    default: error(url, "Не удалось открыть страницу. Проверьте подключение к интернету.");
                }
            }
            @Override public void onReceivedSslError(WebView v, SslErrorHandler handler, SslError e) {
                handler.cancel();
                if (e.getUrl() != null && e.getUrl().equals(v.getUrl())) {
                    error(e.getUrl(), "Сертификат сайта не прошёл проверку.");
                }
            }
            @Override public boolean onRenderProcessGone(WebView gone, RenderProcessGoneDetail info) {
                if (tabs.get(id) == Tab.this) {
                    error(lastUrl, "Страница остановлена. Откройте её ещё раз.");
                    tabs.remove(id);
                    if (visible == Tab.this) {
                        endVideo();
                        visible = null;
                    }
                    dispose(gone);
                }
                return true;
            }
        }

        final class PageChrome extends WebChromeClient {
            @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                callback.invoke(origin, false, false);
            }
            private boolean cancelHiddenDialog(JsResult result) {
                if (visible == Tab.this) return false;
                result.cancel();
                return true;
            }
            @Override public boolean onJsAlert(WebView v, String url, String msg, JsResult result) {
                return cancelHiddenDialog(result);
            }
            @Override public boolean onJsConfirm(WebView v, String url, String msg, JsResult result) {
                return cancelHiddenDialog(result);
            }
            @Override public boolean onJsPrompt(WebView v, String url, String msg, String value, JsPromptResult result) {
                return cancelHiddenDialog(result);
            }
            @Override public void onProgressChanged(WebView v, int progress) {
                if (progress == 100) busy = false;
                state();
            }
            @Override public void onReceivedTitle(WebView v, String title) { state(); }
            @Override public boolean onCreateWindow(WebView v, boolean dialog, boolean userGesture, Message result) {
                if (!userGesture || visible != Tab.this || !popups.isEmpty()) return false;
                interceptPopup(result);
                return true;
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> reply, FileChooserParams params) {
                if (upload != null || visible != Tab.this || params.getMode() == FileChooserParams.MODE_SAVE) return false;
                return chooseFiles(reply, params);
            }
            @Override public void onShowCustomView(View content, CustomViewCallback callback) {
                if (video != null || visible != Tab.this) { callback.onCustomViewHidden(); return; }
                hideKeyboard();
                videoCallback = callback;
                video = content;
                video.setBackgroundColor(Color.BLACK);
                root.addView(content, -1, -1);
                content.requestFocus();
                String url = view.getUrl();
                String origin = website(url) ? Uri.parse(url).getHost() : "Клевер";
                Toast.makeText(MainActivity.this, origin + "\nДля выхода нажмите «Назад»", Toast.LENGTH_LONG).show();
            }
            @Override public void onHideCustomView() {
                if (visible == Tab.this) endVideo();
            }
        }
    }

    private void endVideo() {
        if (video == null) return;
        root.removeView(video);
        video = null;
        WebChromeClient.CustomViewCallback callback = videoCallback;
        videoCallback = null;
        callback.onCustomViewHidden();
    }

    // Capture only direct user-initiated HTTP(S) popup links. No bridge or page content here.
    private void interceptPopup(Message message) {
        Tab opener = visible;
        WebView popup = new WebView(this);
        popups.add(popup);
        popup.getSettings().setAllowFileAccess(false);
        popup.getSettings().setAllowContentAccess(false);
        popup.setWebViewClient(new WebViewClient() {
            private void openLink(WebResourceRequest r) {
                String url = r.getUrl().toString();
                if (!r.isForMainFrame() || !"GET".equals(r.getMethod()) || !website(url)) return;
                root.post(() -> {
                    if (visible == opener && popups.contains(popup)) send("type", "new", "url", url);
                    closePopup(popup);
                });
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest r) {
                openLink(r);
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                openLink(r);
                return denied();
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                closePopup(v);
                return true;
            }
        });
        ((WebView.WebViewTransport)message.obj).setWebView(popup);
        message.sendToTarget();
        root.postDelayed(() -> closePopup(popup), 4000);
    }

    private void closePopup(WebView popup) {
        if (popups.remove(popup)) popup.destroy();
    }

    private void download(String url, String agent, String disposition, String mime) {
        if (downloadDialog != null && downloadDialog.isShowing()) return;
        if (!website(url)) {
            send("type", "notice", "message", "Скачивание доступно по прямой ссылке HTTP или HTTPS");
            return;
        }
        String name = URLUtil.guessFileName(url, disposition, mime)
                .replaceAll("[\\\\/:*?\"<>|\\p{Cc}\\p{Cf}]", "_").trim();
        if (name.isEmpty() || name.startsWith(".") || name.length() > 160) name = "download";
        final String file = name;
        downloadDialog = new AlertDialog.Builder(this).setTitle("Скачать файл?")
                .setMessage(Uri.parse(url).getHost() + "\n\n" + file)
                .setNegativeButton("Отмена", null)
                .setPositiveButton("Скачать", (d, which) -> enqueue(url, file, agent, mime))
                .setOnDismissListener(d -> { if (downloadDialog == d) downloadDialog = null; })
                .show();
    }

    private void enqueue(String url, String file, String agent, String mime) {
        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url))
                    .setTitle(file)
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            if (Build.VERSION.SDK_INT >= 29) {
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, file);
            } else {
                request.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, file);
            }
            if (agent != null) request.addRequestHeader("User-Agent", agent);
            if (mime != null) request.setMimeType(mime);
            getSystemService(DownloadManager.class).enqueue(request);
            Toast.makeText(this, "Скачивание началось", Toast.LENGTH_SHORT).show();
        } catch (RuntimeException e) {
            send("type", "notice", "message", "Не удалось начать скачивание");
        }
    }

    private boolean chooseFiles(ValueCallback<Uri[]> result, WebChromeClient.FileChooserParams params) {
        Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        pick.addCategory(Intent.CATEGORY_OPENABLE);
        pick.setType("*/*");
        ArrayList<String> types = new ArrayList<>();
        for (String token : params.getAcceptTypes()) {
            if (token != null && token.matches("[\\w.+-]+/[\\w.+*-]+")) types.add(token);
        }
        if (!types.isEmpty()) pick.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
        pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE);
        try {
            startActivityForResult(pick, PICK_FILES);
            upload = result;
            return true;
        } catch (RuntimeException e) {
            send("type", "notice", "message", "Не удалось открыть выбор файлов");
            return false;
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK_FILES || upload == null) return;
        ArrayList<Uri> files = new ArrayList<>();
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip == null) acceptFile(files, data.getData());
            else for (int i = 0; i < clip.getItemCount(); i++) acceptFile(files, clip.getItemAt(i).getUri());
        }
        upload.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
        upload = null;
    }

    private void acceptFile(ArrayList<Uri> files, Uri uri) {
        if (uri == null || !"content".equals(uri.getScheme())) return;
        if (checkUriPermission(uri, android.os.Process.myPid(), android.os.Process.myUid(),
                Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED) files.add(uri);
    }

    private void receiveLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        String url = intent.getDataString();
        if (!website(url)) return;
        endVideo();
        if (ready) send("type", "new", "url", url);
        else pendingUrl = url;
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        receiveLink(intent);
    }

    @Override public void onBackPressed() { goBack(); }
    private void goBack() {
        if (video != null) endVideo();
        else if (ready) send("type", "key", "key", "back");
        else finish();
    }

    @Override protected void onResume() {
        super.onResume();
        if (shell != null) shell.onResume();
        if (visible != null) visible.view.onResume();
    }

    @Override protected void onPause() {
        if (visible != null) visible.view.onPause();
        if (shell != null) shell.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    private void dispose(WebView view) {
        root.removeView(view);
        view.destroy();
    }

    @Override protected void onDestroy() {
        disposed = true;
        endVideo();
        if (downloadDialog != null) downloadDialog.dismiss();
        if (upload != null) upload.onReceiveValue(null);
        for (WebView popup : new ArrayList<>(popups)) closePopup(popup);
        for (Tab tab : tabs.values()) dispose(tab.view);
        tabs.clear();
        if (shell != null) dispose(shell);
        super.onDestroy();
    }
}
