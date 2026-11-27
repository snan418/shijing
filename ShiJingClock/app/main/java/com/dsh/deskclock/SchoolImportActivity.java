package com.dsh.deskclock;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.text.InputType;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebChromeClient;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.FrameLayout;
import android.view.View;
import java.util.ArrayList;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;

public class SchoolImportActivity extends Activity {
    private final ArrayList<WebView> windows = new ArrayList<>();
    private FrameLayout frame;
    private Button back;
    private Button closeWindow;
    private TextView status;
    private EditText address;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setBackgroundColor(Color.rgb(24, 29, 39));
        LinearLayout controls = new LinearLayout(this);
        back = new Button(this);
        back.setText("‹");
        back.setContentDescription("返回上一页");
        controls.addView(back);
        address = new EditText(this);
        address.setSingleLine(true);
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setTextColor(Color.WHITE);
        address.setHintTextColor(0xffacb5c8);
        address.setHint("学校教务网址（HTTPS）");
        controls.addView(address, new LinearLayout.LayoutParams(0, -2, 1));
        Button load = new Button(this);
        load.setText("打开");
        controls.addView(load);
        Button extract = new Button(this);
        extract.setText("读取课表");
        controls.addView(extract);
        layout.addView(controls);
        Button campusSignIn = new Button(this);
        campusSignIn.setText("南工统一认证");
        campusSignIn.setOnClickListener(v -> {
            status.setText("正在打开南京工业大学统一身份认证。");
            current().loadUrl(NjtechPortal.SIGN_IN);
        });
        layout.addView(campusSignIn);
        status = new TextView(this);
        status.setTextColor(Color.WHITE);
        status.setPadding(12, 8, 12, 8);
        status.setText("打开学校网站和个人课表，点「读取课表」。支持整学期列表。");
        layout.addView(status);
        closeWindow = new Button(this);
        closeWindow.setText("关闭登录窗口");
        closeWindow.setVisibility(View.GONE);
        layout.addView(closeWindow);
        frame = new FrameLayout(this);
        layout.addView(frame, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(layout);
        WebView initial = newBrowser();
        pushWindow(initial);
        load.setOnClickListener(v -> open());
        back.setOnClickListener(v -> onBackPressed());
        closeWindow.setOnClickListener(v -> closePopup(current()));
        address.setOnEditorActionListener((v, action, event) -> { open(); return true; });
        extract.setOnClickListener(v -> extract());
        if (state != null) { initial.restoreState(state); }
    }

    private WebView current() { return windows.get(windows.size() - 1); }

    private WebView newBrowser() {
        WebView site = new WebView(this);
        site.getSettings().setJavaScriptEnabled(true);
        site.getSettings().setDomStorageEnabled(true);
        site.getSettings().setAllowFileAccess(false);
        site.getSettings().setAllowContentAccess(false);
        site.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        site.getSettings().setSaveFormData(false);
        site.getSettings().setSupportMultipleWindows(true);
        site.getSettings().setJavaScriptCanOpenWindowsAutomatically(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(site, true);
        site.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onCreateWindow(WebView parent, boolean dialog,
                        boolean userGesture, Message result) {
                if (windows.isEmpty() || parent != current() || windows.size() >= 4
                        || !(result.obj instanceof WebView.WebViewTransport)) { return false; }
                Uri origin = Uri.parse(parent.getUrl() == null ? "" : parent.getUrl());
                if (!isHttps(origin)) { return false; }
                WebView child = newBrowser();
                pushWindow(child);
                ((WebView.WebViewTransport) result.obj).setWebView(child);
                result.sendToTarget();
                status.setText("新窗口已打开，可在这里登录或读取课表。");
                return true;
            }

            @Override public void onCloseWindow(WebView window) { closePopup(window); }
        });
        site.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (request.isForMainFrame() && "GET".equals(request.getMethod())) {
                    String upgraded = NjtechPortal.httpsAddress(url.toString());
                    if (upgraded != null) {
                        view.loadUrl(upgraded);
                        return true;
                    }
                }
                if (isHttps(url)) { return false; }
                if (request.isForMainFrame() && view == current() && !"about:blank".equals(url.toString())) {
                    status.setText("此登录方式需要 HTTPS 网页，请在学校页面切换其他认证方式。");
                }
                return !"about:blank".equals(url.toString());
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (windows.isEmpty() || view != current()) { return; }
                Uri uri = Uri.parse(url);
                if (isHttps(uri)) {
                    if (NjtechPortal.isIdentityPage(uri.getHost())) {
                        status.setText("请在学校的统一身份认证页面完成登录。");
                    } else if ("jwgl.njtech.edu.cn".equalsIgnoreCase(uri.getHost())) {
                        status.setText("登录后打开「个人课表」，选择学期，再点「读取课表」。");
                    }
                    // Avoid placing authorization callback parameters in the editable address.
                    showAddress(uri);
                }
            }
        });
        return site;
    }

    private static boolean isHttps(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null
                && uri.getUserInfo() == null;
    }

    private void showAddress(Uri uri) {
        String display = uri.toString();
        if (NjtechPortal.isSchoolPage(uri.getHost()) && uri.getQueryParameter("code") != null) {
            display = uri.buildUpon().clearQuery().fragment(null).build().toString();
        }
        address.setText(display);
    }

    private void pushWindow(WebView window) {
        if (!windows.isEmpty()) { current().setVisibility(View.GONE); }
        windows.add(window);
        frame.addView(window, new FrameLayout.LayoutParams(-1, -1));
        closeWindow.setVisibility(windows.size() > 1 ? View.VISIBLE : View.GONE);
    }

    private void closePopup(WebView window) {
        int index = windows.indexOf(window);
        if (index <= 0) { return; }
        windows.remove(index);
        frame.removeView(window);
        window.destroy();
        WebView top = current();
        top.setVisibility(View.VISIBLE);
        if (top.getUrl() != null && isHttps(Uri.parse(top.getUrl()))) { showAddress(Uri.parse(top.getUrl())); }
        closeWindow.setVisibility(windows.size() > 1 ? View.VISIBLE : View.GONE);
        status.setText("已返回教务页面，可继续打开或读取课表。");
    }

    private void open() {
        String text = address.getText().toString().trim();
        if (!text.contains("://")) { text = "https://" + text; }
        String upgraded = NjtechPortal.httpsAddress(text);
        if (upgraded != null) { text = upgraded; }
        Uri uri = Uri.parse(text);
        if (!isHttps(uri)) {
            status.setText("请输入学校提供的 HTTPS 教务网址");
            return;
        }
        ((android.view.inputmethod.InputMethodManager) getSystemService(INPUT_METHOD_SERVICE))
                .hideSoftInputFromWindow(address.getWindowToken(), 0);
        address.clearFocus();
        status.setText("打开个人课表并选择学期后，点「读取课表」。");
        current().loadUrl(text);
    }

    private void extract() {
        WebView site = current();
        if (site.getUrl() == null || !isHttps(Uri.parse(site.getUrl()))) {
            status.setText("请先打开个人课表的 HTTPS 页面。");
            return;
        }
        try (InputStream source = getAssets().open("www/school-extract.js")) {
            ByteArrayOutputStream code = new ByteArrayOutputStream();
            byte[] bytes = new byte[4096];
            int count;
            while ((count = source.read(bytes)) != -1) { code.write(bytes, 0, count); }
            site.evaluateJavascript(new String(code.toByteArray(), StandardCharsets.UTF_8), value -> {
                if (isFinishing() || windows.isEmpty() || site != current()) { return; }
                try {
                    if (value == null || value.length() > 500000) {
                        status.setText("课表数据无法读取或过大。");
                        return;
                    }
                    JSONArray rows = new JSONArray(value);
                    if (rows.length() == 0) {
                        status.setText("没有读到课程。请确认已选好学期并打开个人课表的列表或表格。");
                        return;
                    }
                    setResult(RESULT_OK, new Intent().putExtra("school_rows", rows.toString()));
                    finish();
                } catch (Exception error) {
                    status.setText("未能读取课表。可尝试学校提供的 CSV 导出。");
                }
            });
        } catch (Exception error) {
            status.setText("无法读取当前页面的课表");
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (!windows.isEmpty()) { windows.get(0).saveState(state); }
    }

    @Override public void onBackPressed() {
        if (current().canGoBack()) { current().goBack(); }
        else if (windows.size() > 1) { closePopup(current()); }
        else { super.onBackPressed(); }
    }

    @Override protected void onDestroy() {
        if (frame != null) { frame.removeAllViews(); }
        for (WebView window : windows) { window.destroy(); }
        windows.clear();
        super.onDestroy();
    }
}

