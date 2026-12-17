package cn.yonglian.wenti;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

public final class MainActivity extends Activity {
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private View setup, cancel;
    private EditText address;
    private TextView info;
    private Button connect;
    private WebView page;
    private PhotoChooser photos;
    private String server;
    private boolean ready;
    private int attempt;
    private Runnable timeout;
    private boolean resumed;
    private final Runnable poll = this::pollReminders;
    private static final int ALERT_GRANT = 92;
    private String consentToken;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.main);
        configureWindow();
        setup = findViewById(R.id.setup);
        cancel = findViewById(R.id.cancel);
        address = findViewById(R.id.address);
        info = findViewById(R.id.info);
        connect = findViewById(R.id.connect);
        page = findViewById(R.id.page);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true); // User-selected content:// images only; file:// stays off.
        settings.setUserAgentString(settings.getUserAgentString() + " YonglianAndroid/2.0");
        photos = new PhotoChooser(this);
        page.setWebChromeClient(photos);
        page.setWebViewClient(new Client());
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        connect.setOnClickListener(v -> connect());
        cancel.setOnClickListener(v -> showPage());
        address.setOnEditorActionListener((v, action, event) -> {
            if (action == EditorInfo.IME_ACTION_GO) connect();
            return action == EditorInfo.IME_ACTION_GO;
        });

        // A launcher intent can prefill a suggestion but never silently change a trusted host.
        String saved = LanServer.parse(getPreferences(MODE_PRIVATE).getString("server", null));
        String suggested = LanServer.parse(getIntent().getStringExtra("server"));
        address.setText(suggested == null ? saved : suggested);
        showSetup(0);
        if (saved != null && (suggested == null || suggested.equals(saved))) connect();
    }

    @SuppressWarnings("deprecation") // Compatibility with API 30–34 system bars.
    private void configureWindow() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().setNavigationBarColor(getColor(R.color.paper));
            findViewById(R.id.root).setOnApplyWindowInsetsListener((v, insets) -> {
                WindowInsetsController bars = v.getWindowInsetsController();
                if (bars != null) bars.setSystemBarsAppearance(
                        WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                        WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
                Insets p = insets.getInsets(WindowInsets.Type.systemBars() |
                        WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(p.left, p.top, p.right, p.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
    }

    private void showSetup(int error) {
        stopTimer();
        setup.setVisibility(View.VISIBLE);
        page.setVisibility(View.INVISIBLE);
        address.setEnabled(true);
        cancel.setVisibility(ready ? View.VISIBLE : View.INVISIBLE);
        info.setText(error == 0 ? R.string.port_hint : error);
        info.setTextColor(error == 0 ? getColor(R.color.muted) : 0xFFAF4523);
        connect.setEnabled(true);
        connect.setText(error == 0 ? R.string.connect : R.string.retry);
    }

    private void showPage() {
        stopTimer();
        hideKeyboard();
        setup.setVisibility(View.GONE);
        page.setVisibility(View.VISIBLE);
        pollReminders();
    }

    private void hideKeyboard() {
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(address.getWindowToken(), 0);
        address.clearFocus();
    }

    private void connect() {
        if (!connect.isEnabled()) return;
        String host = LanServer.parse(address.getText().toString());
        if (host == null) {
            showSetup(R.string.bad_address);
            return;
        }
        if (!host.equals(getPreferences(MODE_PRIVATE).getString("server", null))) {
            Reminders.stop(this);
            photos.clear();
        }
        hideKeyboard();
        address.setEnabled(false);
        connect.setEnabled(false);
        connect.setText(R.string.checking);
        info.setText("");
        final int request = ++attempt;
        network.execute(() -> {
            boolean ok = healthy(host);
            runOnUiThread(() -> {
                if (request != attempt || isFinishing() || isDestroyed()) return;
                if (!ok) {
                    showSetup(R.string.failed_connect);
                    return;
                }
                ready = false;
                cancel.setVisibility(View.INVISIBLE);
                server = host;
                timeout = () -> {
                    page.stopLoading();
                    showSetup(R.string.failed_load);
                };
                page.postDelayed(timeout, 10000);
                page.loadUrl("http://" + host + "/mobile/");
            });
        });
    }

    private static boolean healthy(String host) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL("http://" + host + "/api/health").openConnection();
            connection.setConnectTimeout(4000);
            connection.setReadTimeout(4000);
            connection.setUseCaches(false);
            connection.setInstanceFollowRedirects(false);
            if (connection.getResponseCode() != 200) return false;
            try (BufferedReader stream = new BufferedReader(new InputStreamReader(connection.getInputStream(), "UTF-8"))) {
                return new JSONObject(stream.readLine()).optBoolean("ok");
            }
        } catch (Exception ignored) {
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void stopTimer() {
        ++attempt;
        if (timeout != null) {
            page.removeCallbacks(timeout);
            timeout = null;
        }
    }

    private boolean sameHost(Uri uri) {
        if (!"http".equals(uri.getScheme()) || server == null) return false;
        int port = uri.getPort() == -1 ? 80 : uri.getPort();
        return server.equals(uri.getHost() + ":" + port);
    }

    boolean activePage() {
        if (!ready || isDestroyed() || isFinishing() || page.getVisibility() != View.VISIBLE) return false;
        String url = page.getUrl();
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        return sameHost(uri) && uri.getPath() != null && uri.getPath().startsWith("/mobile/");
    }

    @Override protected void onActivityResult(int request, int code, Intent data) {
        if (request == PhotoChooser.REQUEST) photos.returned(code, data);
        else super.onActivityResult(request, code, data);
    }

    // Read only from the active, verified main frame. No Java object is exposed to JavaScript.
    private void withLogin(Consumer<String> callback) {
        if (!activePage()) return;
        String origin = server;
        page.evaluateJavascript("localStorage.getItem('yl.mobile.login')", value -> {
            if (!activePage() || !origin.equals(server)) return;
            String token;
            try {
                JSONArray values = new JSONArray("[" + value + "]");
                token = values.isNull(0) ? "" : values.getString(0);
            } catch (Exception ignored) { token = ""; }
            callback.accept(token);
        });
    }

    private void pollReminders() {
        page.removeCallbacks(poll);
        if (!resumed || !activePage() || !Reminders.enabled(this)) return;
        withLogin(token -> {
            if (!Reminders.matches(this, server, token)) {
                Reminders.stop(this);
                return;
            }
            if (!resumed) return;
            network.execute(() -> Reminders.poll(getApplicationContext()));
            page.postDelayed(poll, 7000);
        });
    }

    private void reminderSettings() {
        withLogin(token -> {
            if (token.isEmpty()) {
                Reminders.stop(this);
                return;
            }
            boolean enabled = Reminders.matches(this, server, token) && Reminders.allowed(this);
            if (!enabled) Reminders.stop(this);
            new AlertDialog.Builder(this)
                    .setTitle(enabled ? "系统提醒已开启" : "开启系统提醒")
                    .setMessage(enabled
                            ? "仅提醒当前账号的待办。系统会在后台定期检查，热点断开或省电限制可能造成延迟。"
                            : "接收当前账号的工单或仓库待办通知。后台约每 15 分钟检查一次，需连接电脑。"
                            + "\n\n开启后，本次登录凭证会加密保存在手机。退出、切换服务器或关闭提醒时清除。")
                    .setPositiveButton(enabled ? "关闭提醒" : "开启提醒", (dialog, which) -> {
                        if (enabled) {
                            Reminders.stop(this);
                            return;
                        }
                        consentToken = token;
                        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                                != PackageManager.PERMISSION_GRANTED) {
                            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, ALERT_GRANT);
                        } else finishConsent();
                    })
                    .setNegativeButton("取消", null).show();
        });
    }

    @Override public void onRequestPermissionsResult(int request, String[] names, int[] grants) {
        super.onRequestPermissionsResult(request, names, grants);
        if (request == ALERT_GRANT && !isDestroyed() && !isFinishing()) finishConsent();
    }

    private void finishConsent() {
        String expected = consentToken;
        consentToken = null;
        if (expected == null || !activePage()) return;
        if (!Reminders.allowed(this)) {
            new AlertDialog.Builder(this).setTitle("通知权限未开启")
                    .setMessage("请在系统设置中允许发送通知，然后返回这里重新开启提醒。")
                    .setPositiveButton("前往设置", (dialog, which) -> startActivity(new Intent(
                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))))
                    .setNegativeButton("取消", null).show();
            return;
        }
        String origin = server;
        network.execute(() -> {
            try {
                String sealed = Reminders.seal(origin, expected);
                runOnUiThread(() -> withLogin(token -> {
                    if (origin.equals(server) && expected.equals(token)) {
                        Reminders.enable(this, origin, token, sealed);
                        Toast.makeText(this, "系统提醒已开启", Toast.LENGTH_SHORT).show();
                        pollReminders();
                    }
                }));
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(this, "手机无法加密保存登录凭证，请使用站内待办",
                        Toast.LENGTH_LONG).show());
            }
        });
    }

    private final class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if ("tel".equals(uri.getScheme()) && request.hasGesture()) {
                String number = uri.getSchemeSpecificPart();
                if (number != null && number.matches("[+0-9 ()-]{5,25}")) {
                    try {
                        startActivity(new Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", number, null)));
                    } catch (ActivityNotFoundException ignored) {
                        Toast.makeText(MainActivity.this, "此设备无法拨号", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }
            if (!sameHost(uri)) return true;
            if ("/mobile/_alerts_logout".equals(uri.getPath())) {
                if (request.isForMainFrame()) {
                    consentToken = null;
                    Reminders.stop(MainActivity.this);
                    photos.clear();
                }
                return true;
            }
            if ("/mobile/_alerts".equals(uri.getPath())) {
                if (request.isForMainFrame() && request.hasGesture()) reminderSettings();
                return true;
            }
            if ("/mobile/_server_settings".equals(uri.getPath())) {
                address.setText(server);
                showSetup(0);
                return true;
            }
            return uri.getPath() == null || !uri.getPath().startsWith("/mobile/");
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (timeout == null || !sameHost(Uri.parse(url))) return;
            getPreferences(MODE_PRIVATE).edit().putString("server", server).apply();
            ready = true;
            showPage();
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) loadError();
        }

        @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse error) {
            if (request.isForMainFrame()) loadError();
        }

        private void loadError() {
            ready = false;
            showSetup(R.string.failed_load);
        }
    }

    @SuppressWarnings("deprecation") // Hardware and gesture back on API 24–32.
    @Override public void onBackPressed() {
        back();
    }

    private void back() {
        if (setup.getVisibility() == View.VISIBLE) {
            if (ready) showPage();
            else finish();
            return;
        }
        page.evaluateJavascript("typeof window.handleAppBack === 'function' && window.handleAppBack()", result -> {
            if ("true".equals(result) || isFinishing() || isDestroyed()) return;
            new AlertDialog.Builder(this)
                    .setTitle("永联文体")
                    .setItems(new String[]{"服务器设置", "返回手机桌面"}, (dialog, choice) -> {
                        if (choice == 0) {
                            address.setText(server);
                            showSetup(0);
                        } else moveTaskToBack(true);
                    })
                    .setNegativeButton("取消", null).show();
        });
    }

    @Override protected void onPause() {
        resumed = false;
        page.removeCallbacks(poll);
        page.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        page.onResume();
        resumed = true;
        Reminders.schedule(this);
        pollReminders();
    }

    @Override protected void onDestroy() {
        stopTimer();
        photos.clear();
        network.shutdownNow();
        ((ViewGroup) page.getParent()).removeView(page);
        page.destroy();
        super.onDestroy();
    }
}
