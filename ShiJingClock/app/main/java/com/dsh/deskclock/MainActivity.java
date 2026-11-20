package com.dsh.deskclock;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.provider.Settings;
import android.location.Address;
import android.location.Geocoder;
import android.os.SystemClock;
import java.util.List;
import java.util.Locale;
import android.provider.AlarmClock;
import android.provider.MediaStore;
import android.content.ClipData;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.util.Calendar;
import android.speech.RecognizerIntent;
import android.speech.RecognitionListener;
import android.speech.SpeechRecognizer;
import android.os.Handler;
import android.os.Looper;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

public class MainActivity extends Activity {

    private static final String TAG = "JingshiClock";
    private static final int REQ_FILE = 1001;
    private static final int REQ_LOCATION = 1002;

    private static final int REQ_NOTIFICATIONS = 1003;
    private static final int REQ_SPEECH = 1004;
    private static final int REQ_MICROPHONE = 1007;
    private SpeechRecognizer speechRecognizer;
    private boolean speechPermissionPending;
    private boolean externalSpeech;
    private boolean stoppingSpeech;
    private final Handler speechHandler = new Handler(Looper.getMainLooper());
    private final Runnable speechTimeout = () -> finishSpeech("", "语音识别超时，请重试");
    private static final int REQ_SCHEDULE_IMAGE = 1005;
    private static final int REQ_SCHEDULE_CAMERA = 1006;
    private static final long EXIT_BACK_INTERVAL_MS = 2500;
    private long lastExitBack = -1;
    private Toast exitToast;
    private final ExecutorService geocoderExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService aiExecutor = Executors.newSingleThreadExecutor();
    private SensorManager sensors;
    private boolean resumed;
    private boolean autoBrightness;
    private float appliedBrightness = -1;
    private final SensorEventListener lightListener = new SensorEventListener() {
        @Override
        public void onSensorChanged(SensorEvent event) {
            if (!autoBrightness || !resumed || event.values.length == 0) {
                return;
            }
            float lux = event.values[0];
            if (Float.isNaN(lux) || Float.isInfinite(lux) || lux < 0) {
                return;
            }

            float target = (float) Math.min(1, 0.10 + 0.90 * Math.log10(1 + lux) / 3.4);
            if (appliedBrightness < 0 || Math.abs(target - appliedBrightness) >= 0.025f) {
                applyWindowBrightness(target);
            }
        }

        @Override
        public void onAccuracyChanged(Sensor sensor, int accuracy) { }
    };

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;
    private int currentBrightness = 100;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_FULLSCREEN);
        getWindow().setBackgroundDrawableResource(android.R.color.black);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attributes = getWindow().getAttributes();
            attributes.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(attributes);
        }

        sensors = getSystemService(SensorManager.class);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.BLACK);
        webView.setKeepScreenOn(true);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setLongClickable(false);

        WebSettings webSettings = webView.getSettings();
        webSettings.setJavaScriptEnabled(true);
        webSettings.setDomStorageEnabled(true);
        webSettings.setDatabaseEnabled(true);
        webSettings.setAllowFileAccess(true);
        webSettings.setAllowContentAccess(true);
        // The clock UI is a trusted local asset; allow it to call the HTTPS weather API.
        webSettings.setAllowFileAccessFromFileURLs(true);
        webSettings.setAllowUniversalAccessFromFileURLs(true);
        webSettings.setGeolocationEnabled(true);
        webSettings.setMediaPlaybackRequiresUserGesture(false);
        webSettings.setSupportZoom(false);
        webSettings.setBuiltInZoomControls(false);
        webSettings.setDisplayZoomControls(false);
        webSettings.setTextZoom(100);
        webSettings.setCacheMode(WebSettings.LOAD_DEFAULT);
        webSettings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? "none" : uri.getScheme();
                if ("file:///android_asset/www/index.html".equals(uri.toString()) || "about:blank".equals(uri.toString())) {
                    return false;
                }
                if (!request.isForMainFrame() || !("https".equals(scheme) || "http".equals(scheme))) {
                    return true;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                    // No external handler; keep the clock on screen.
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                applyImmersiveMode();
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;

                Intent intent;
                try {
                    intent = params.createIntent();
                } catch (Exception e) {
                    intent = new Intent(Intent.ACTION_GET_CONTENT);
                }
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("image/*");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                try {
                    startActivityForResult(Intent.createChooser(intent, "选择背景图片"), REQ_FILE);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    callback.onReceiveValue(null);
                    Toast.makeText(MainActivity.this, "没有找到可用的图片选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin,
                                                           GeolocationPermissions.Callback callback) {
                boolean fineGranted = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED;
                boolean coarseGranted = checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED;
                if (fineGranted || coarseGranted) {
                    callback.invoke(origin, true, false);
                    return;
                }
                if (geoCallback != null) {
                    geoCallback.invoke(geoOrigin, false, false);
                }
                geoCallback = callback;
                geoOrigin = origin;
                requestPermissions(new String[]{
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                }, REQ_LOCATION);
            }

            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage consoleMessage) {
                Log.d(TAG, consoleMessage.message() + " @" + consoleMessage.lineNumber());
                return true;
            }
        });

        webView.addJavascriptInterface(new AndroidBridge(), "Android");
        setContentView(webView);
        webView.loadUrl("file:///android_asset/www/index.html");
        applyImmersiveMode();
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        refreshBrightness();
        applyImmersiveMode();
        webView.postDelayed(new Runnable() {
            @Override
            public void run() {
                applyImmersiveMode();
                webView.evaluateJavascript(
                        "window.onAppResume && window.onAppResume();", null);
            }
        }, 120);
    }

    @Override
    protected void onPause() {
        if (speechRecognizer != null) { finishSpeech("", "语音输入已取消"); }
        lastExitBack = -1;
        if (exitToast != null) { exitToast.cancel(); }
        resumed = false;
        sensors.unregisterListener(lightListener);
        webView.evaluateJavascript("window.onAppPause && window.onAppPause();", null);
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveMode();
        }
    }

    @SuppressWarnings("deprecation")
    private void applyImmersiveMode() {
        Window window = getWindow();
        View decor = window.getDecorView();

        decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);

        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.setNavigationBarDividerColor(Color.TRANSPARENT);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Api30Immersive.apply(window);
        }
    }

    @android.annotation.TargetApi(Build.VERSION_CODES.R)
    private static class Api30Immersive {
        static void apply(Window window) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions,
                                           int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MICROPHONE) {
            if (!speechPermissionPending) { return; }
            speechPermissionPending = false;
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                startScheduleSpeech();
            } else {
                finishSpeech("", "请在系统设置允许时静使用麦克风");
            }
            return;
        }
        if (requestCode == REQ_LOCATION) {
            boolean granted = false;
            for (int result : grantResults) {
                if (result == PackageManager.PERMISSION_GRANTED) {
                    granted = true;
                    break;
                }
            }
            if (geoCallback != null) {
                geoCallback.invoke(geoOrigin, granted, false);
                geoCallback = null;
                geoOrigin = null;
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_SCHEDULE_IMAGE || requestCode == REQ_SCHEDULE_CAMERA) {
            boolean camera = requestCode == REQ_SCHEDULE_CAMERA;
            Uri uri = camera ? scheduleCameraUri() : data == null ? null : data.getData();
            if (camera) {
                revokeUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            }
            if (resultCode == RESULT_OK && uri != null) {
                aiExecutor.execute(() -> readScheduleImage(uri, camera));
            } else {
                if (camera) { new File(getCacheDir(), "schedule-camera.jpg").delete(); }
                callWeb("onScheduleImage", "null,null");
            }
            return;
        }
        if (requestCode == REQ_SPEECH) {
            ArrayList<String> results = resultCode == RESULT_OK && data != null
                    ? data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS) : null;
            externalSpeech = false;
            finishSpeech(results == null || results.isEmpty() ? "" : results.get(0), "");
            return;
        }
        if (requestCode != REQ_FILE) {
            return;
        }
        if (filePathCallback == null) {
            return;
        }
        Uri[] results = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                results = new Uri[count];
                for (int i = 0; i < count; i++) {
                    results[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
        }
        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
    }

    @Override
    public void onBackPressed() {
        long pressedAt = SystemClock.elapsedRealtime();
        if (webView == null) {
            confirmBackExit(pressedAt);
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{return window.handleAndroidBack ? window.handleAndroidBack() : false;}catch(e){return false;}})()",
                value -> {
                    if ("true".equals(value)) {
                        lastExitBack = -1;
                        if (exitToast != null) { exitToast.cancel(); }
                    } else if (!isFinishing()) {
                        confirmBackExit(pressedAt);
                    }
                });
    }

    private void confirmBackExit(long pressedAt) {
        if (lastExitBack >= 0 && pressedAt >= lastExitBack
                && pressedAt - lastExitBack <= EXIT_BACK_INTERVAL_MS) {
            if (exitToast != null) { exitToast.cancel(); }
            finish();
            return;
        }
        lastExitBack = pressedAt;
        if (exitToast != null) { exitToast.cancel(); }
        exitToast = Toast.makeText(this, "再按一次返回退出时静", Toast.LENGTH_SHORT);
        exitToast.show();
    }

    @Override
    protected void onDestroy() {
        releaseSpeech();
        aiExecutor.shutdownNow();
        geocoderExecutor.shutdownNow();
        if (webView != null) {
            webView.removeJavascriptInterface("Android");
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private void applyWindowBrightness(float brightness) {
        WindowManager.LayoutParams attributes = getWindow().getAttributes();
        attributes.screenBrightness = brightness;
        getWindow().setAttributes(attributes);
        appliedBrightness = brightness;
    }

    private void refreshBrightness() {
        sensors.unregisterListener(lightListener);
        if (!autoBrightness) {
            applyWindowBrightness(currentBrightness / 100.0f);
            return;
        }
        applyWindowBrightness(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE);
        Sensor light = sensors.getDefaultSensor(Sensor.TYPE_LIGHT);
        if (resumed && light != null) {
            sensors.registerListener(lightListener, light, SensorManager.SENSOR_DELAY_NORMAL);
        }
    }

    private void callWeb(String callback, String args) {
        runOnUiThread(() -> {
            if (webView != null && !isFinishing()) {
                webView.evaluateJavascript("window." + callback + " && window." + callback
                        + "(" + args + ");", null);
            }
        });
    }

    private Uri scheduleCameraUri() {
        return Uri.parse("content://" + getPackageName() + ".schedulecamera/capture.jpg");
    }

    private void readScheduleImage(Uri uri, boolean camera) {
        try {
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inJustDecodeBounds = true;
            try (InputStream input = getContentResolver().openInputStream(uri)) {
                BitmapFactory.decodeStream(input, null, options);
            }
            if (options.outWidth <= 0 || options.outHeight <= 0) {
                throw new IllegalArgumentException("Image dimensions");
            }
            options.inSampleSize = 1;
            while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > 2400) {
                options.inSampleSize *= 2;
            }
            options.inJustDecodeBounds = false;
            Bitmap bitmap;
            try (InputStream input = getContentResolver().openInputStream(uri)) {
                bitmap = BitmapFactory.decodeStream(input, null, options);
            }
            if (bitmap == null) {
                throw new IllegalArgumentException("Image decode");
            }
            int orientation = ExifInterface.ORIENTATION_NORMAL;
            try (InputStream input = getContentResolver().openInputStream(uri)) {
                orientation = new ExifInterface(input).getAttributeInt(ExifInterface.TAG_ORIENTATION,
                        ExifInterface.ORIENTATION_NORMAL);
            } catch (java.io.IOException ignored) { }
            Matrix matrix = new Matrix();
            switch (orientation) {
                case ExifInterface.ORIENTATION_ROTATE_90: matrix.setRotate(90); break;
                case ExifInterface.ORIENTATION_ROTATE_180: matrix.setRotate(180); break;
                case ExifInterface.ORIENTATION_ROTATE_270: matrix.setRotate(270); break;
                default: break;
            }
            float scale = Math.min(1f, 1800f / Math.max(bitmap.getWidth(), bitmap.getHeight()));
            matrix.postScale(scale, scale);
            bitmap = Bitmap.createBitmap(bitmap, 0, 0, bitmap.getWidth(), bitmap.getHeight(), matrix, true);
            ByteArrayOutputStream encoded = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.JPEG, 82, encoded);
            if (encoded.size() > 1400000) {
                encoded.reset();
                bitmap.compress(Bitmap.CompressFormat.JPEG, 65, encoded);
            }
            if (encoded.size() > 1400000) {
                throw new IllegalArgumentException("Image size");
            }
            callWeb("onScheduleImage", JSONObject.quote("data:image/jpeg;base64,"
                    + android.util.Base64.encodeToString(encoded.toByteArray(), android.util.Base64.NO_WRAP))
                    + ",null");
        } catch (Exception error) {
            callWeb("onScheduleImage", "null," + JSONObject.quote("无法读取这张图片，请尝试其他图片"));
        } finally {
            if (camera) { new File(getCacheDir(), "schedule-camera.jpg").delete(); }
        }
    }

    private boolean isNextClockOccurrence(long due) {
        Calendar requested = Calendar.getInstance();
        requested.setTimeInMillis(due);
        Calendar next = Calendar.getInstance();
        next.set(Calendar.HOUR_OF_DAY, requested.get(Calendar.HOUR_OF_DAY));
        next.set(Calendar.MINUTE, requested.get(Calendar.MINUTE));
        next.set(Calendar.SECOND, 0);
        next.set(Calendar.MILLISECOND, 0);
        if (next.getTimeInMillis() <= System.currentTimeMillis()) {
            next.add(Calendar.DAY_OF_YEAR, 1);
        }
        return next.getTimeInMillis() == due;
    }

    private void resolvePlace(int requestId, double latitude, double longitude) {
        if (!Geocoder.isPresent() || !Double.isFinite(latitude) || !Double.isFinite(longitude)
                || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
            sendPlace(requestId, null);
            return;
        }
        Geocoder geocoder = new Geocoder(this, Locale.SIMPLIFIED_CHINESE);
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                geocoder.getFromLocation(latitude, longitude, 1, new Geocoder.GeocodeListener() {
                    @Override public void onGeocode(List<Address> addresses) {
                        sendPlace(requestId, addresses);
                    }

                    @Override public void onError(String message) {
                        sendPlace(requestId, null);
                    }
                });
            } catch (RuntimeException error) {
                sendPlace(requestId, null);
            }
        } else {
            geocoderExecutor.execute(() -> {
                try {
                    sendPlace(requestId, geocoder.getFromLocation(latitude, longitude, 1));
                } catch (Exception error) {
                    sendPlace(requestId, null);
                }
            });
        }
    }

    private void sendPlace(int requestId, List<Address> addresses) {
        String district = "";
        String city = "";
        if (addresses != null && !addresses.isEmpty()) {
            Address address = addresses.get(0);
            city = firstPlace(address.getLocality(), address.getSubAdminArea(), address.getAdminArea());
            district = firstPlace(address.getSubLocality(), address.getLocality(),
                    address.getSubAdminArea(), address.getAdminArea(), address.getCountryName());
        }
        callWeb("onWeatherPlace", requestId + "," + JSONObject.quote(district) + "," + JSONObject.quote(city));
    }

    private String firstPlace(String... names) {
        for (String name : names) {
            if (name != null && !name.trim().isEmpty()) {
                return name.trim();
            }
        }
        return "";
    }

    private Intent speechIntent() {
        return new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-CN")
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                .putExtra(RecognizerIntent.EXTRA_PROMPT, "说一句日程或待办");
    }

    private void openExternalSpeech() {
        try {
            startActivityForResult(speechIntent(), REQ_SPEECH);
            externalSpeech = true;
        } catch (RuntimeException error) {
            finishSpeech("", "设备没有可用的语音识别服务，可以用键盘输入");
        }
    }

    private void startScheduleSpeech() {
        if (isFinishing() || isDestroyed()) { return; }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            openExternalSpeech();
            return;
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            speechPermissionPending = true;
            speechState("permission");
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MICROPHONE);
            return;
        }
        try {
            SpeechRecognizer recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            speechRecognizer = recognizer;
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {
                    if (speechRecognizer == recognizer && !stoppingSpeech) { speechState("listening"); }
                }
                @Override public void onEndOfSpeech() {
                    if (speechRecognizer == recognizer) {
                        stoppingSpeech = true;
                        speechState("processing");
                    }
                }
                @Override public void onError(int error) {
                    if (speechRecognizer != recognizer) { return; }
                    switch (error) {
                        case SpeechRecognizer.ERROR_NO_MATCH:
                        case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                            finishSpeech("", "没有听清，请再试一次");
                            break;
                        case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                            finishSpeech("", "请在系统设置允许时静使用麦克风");
                            break;
                        case SpeechRecognizer.ERROR_NETWORK:
                        case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                            finishSpeech("", "语音服务网络异常，请检查网络后重试");
                            break;
                        default:
                            finishSpeech("", "语音服务暂时不可用，请重试或用键盘输入");
                    }
                }
                @Override public void onResults(Bundle results) {
                    if (speechRecognizer != recognizer) { return; }
                    ArrayList<String> texts = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String best = texts == null || texts.isEmpty() ? "" : texts.get(0);
                    finishSpeech(best, best.isEmpty() ? "没有听清，请再试一次" : "");
                }
                @Override public void onBeginningOfSpeech() { }
                @Override public void onRmsChanged(float rms) { }
                @Override public void onBufferReceived(byte[] buffer) { }
                @Override public void onPartialResults(Bundle results) { }
                @Override public void onEvent(int type, Bundle params) { }
            });
            speechState("starting");
            speechHandler.postDelayed(speechTimeout, 30000);
            recognizer.startListening(speechIntent());
        } catch (RuntimeException error) {
            releaseSpeech();
            openExternalSpeech();
        }
    }

    private void speechState(String state) {
        callWeb("onScheduleSpeechState", JSONObject.quote(state));
    }

    private void finishSpeech(String text, String error) {
        releaseSpeech();
        callWeb("onScheduleSpeech", JSONObject.quote(text) + "," + JSONObject.quote(error));
    }

    private void releaseSpeech() {
        speechHandler.removeCallbacks(speechTimeout);
        SpeechRecognizer recognizer = speechRecognizer;
        speechRecognizer = null;
        stoppingSpeech = false;
        if (recognizer != null) { recognizer.destroy(); }
    }

    private class AndroidBridge {

        @JavascriptInterface
        public void setBrightness(int percent, boolean automatic) {
            runOnUiThread(() -> {
                int manual = Math.max(10, Math.min(100, percent));
                if (manual != currentBrightness || automatic != autoBrightness) {
                    currentBrightness = manual;
                    autoBrightness = automatic;
                    refreshBrightness();
                }
            });
        }

        @JavascriptInterface
        public void resolveWeatherPlace(int requestId, double latitude, double longitude) {
            resolvePlace(requestId, latitude, longitude);
        }

        @JavascriptInterface
        public String aiConfig() {
            return ScheduleAi.config(MainActivity.this);
        }

        @JavascriptInterface
        public String saveAiConfig(String endpoint, String model, String token, boolean clear) {
            return ScheduleAi.save(MainActivity.this, endpoint, model, token, clear);
        }

        @JavascriptInterface
        public void parseSchedule(int id, String sentence, String localTime, String history, String image) {
            aiExecutor.execute(() -> {
                try {
                    JSONObject result = ScheduleAi.parse(MainActivity.this, sentence, localTime, history, image);
                    callWeb("onScheduleAi", id + "," + result.toString() + ",null");
                } catch (ScheduleAi.UserError error) {
                    callWeb("onScheduleAi", id + ",null," + JSONObject.quote(error.getMessage()));
                } catch (Exception error) {
                    callWeb("onScheduleAi", id + ",null," + JSONObject.quote("无法连接 AI 接口，请检查网络或稍后重试"));
                }
            });
        }

        @JavascriptInterface
        public void dictateSchedule() {
            runOnUiThread(() -> {
                if (speechRecognizer != null) {
                    if (!stoppingSpeech) {
                        stoppingSpeech = true;
                        try {
                            speechRecognizer.stopListening();
                            speechState("processing");
                        } catch (RuntimeException error) {
                            finishSpeech("", "暂时无法完成语音识别，请重试");
                        }
                    }
                } else if (!externalSpeech && !speechPermissionPending) {
                    startScheduleSpeech();
                }
            });
        }

        @JavascriptInterface
        public void cancelScheduleSpeech() {
            runOnUiThread(() -> {
                speechPermissionPending = false;
                if (speechRecognizer != null) { finishSpeech("", ""); }
            });
        }

        @JavascriptInterface
        public void chooseScheduleImage(boolean camera) {
            runOnUiThread(() -> {
                Intent intent;
                if (camera) {
                    new File(getCacheDir(), "schedule-camera.jpg").delete();
                    Uri uri = scheduleCameraUri();
                    intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                            .putExtra(MediaStore.EXTRA_OUTPUT, uri)
                            
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    intent.setClipData(ClipData.newRawUri("schedule photo", uri));
                } else {
                    intent = new Intent(Intent.ACTION_GET_CONTENT).setType("image/*")
                            .addCategory(Intent.CATEGORY_OPENABLE);
                }
                try {
                    startActivityForResult(intent, camera ? REQ_SCHEDULE_CAMERA : REQ_SCHEDULE_IMAGE);
                } catch (android.content.ActivityNotFoundException error) {
                    callWeb("onScheduleImage", "null," + JSONObject.quote("设备没有可用的拍照或图片选择应用"));
                }
            });
        }

        @JavascriptInterface
        public boolean canUseSystemClock(long due) {
            return isNextClockOccurrence(due);
        }

        @JavascriptInterface
        public void openSystemClock(String title, long due) {
            runOnUiThread(() -> {
                if (!isNextClockOccurrence(due)) {
                    Toast.makeText(MainActivity.this, "请使用指定日期响铃", Toast.LENGTH_LONG).show();
                    return;
                }
                Calendar date = Calendar.getInstance();
                date.setTimeInMillis(due);
                Intent intent = new Intent(AlarmClock.ACTION_SET_ALARM)
                        .putExtra(AlarmClock.EXTRA_MESSAGE, title)
                        .putExtra(AlarmClock.EXTRA_HOUR, date.get(Calendar.HOUR_OF_DAY))
                        .putExtra(AlarmClock.EXTRA_MINUTES, date.get(Calendar.MINUTE))
                        .putExtra(AlarmClock.EXTRA_SKIP_UI, false);
                try {
                    startActivity(intent);
                } catch (android.content.ActivityNotFoundException error) {
                    Toast.makeText(MainActivity.this, "未找到系统时钟，可改用指定日期响铃", Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public String updateReminder(String id, String title, long due, String mode) {
            return ReminderReceiver.update(MainActivity.this, id, title, due, mode);
        }

        @JavascriptInterface
        public void requestReminderAccess(String reason, String mode) {
            runOnUiThread(() -> {
                if ("notifications".equals(reason) && Build.VERSION.SDK_INT >= 33
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED
                        && (!getPreferences(MODE_PRIVATE).getBoolean("asked_notifications", false)
                        || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
                    getPreferences(MODE_PRIVATE).edit().putBoolean("asked_notifications", true).apply();
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFICATIONS);
                    return;
                }
                Intent intent;
                if ("exact".equals(reason) && Build.VERSION.SDK_INT >= 31) {
                    intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                            Uri.parse("package:" + getPackageName()));
                } else if ("channel".equals(reason) && Build.VERSION.SDK_INT >= 26) {
                    intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
                            .putExtra(Settings.EXTRA_CHANNEL_ID, "alarm".equals(mode)
                                    ? "schedule_alarm" : "schedule_notice");
                } else if (Build.VERSION.SDK_INT >= 26) {
                    intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                } else {
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + getPackageName()));
                }
                try {
                    startActivity(intent);
                } catch (android.content.ActivityNotFoundException error) {
                    Toast.makeText(MainActivity.this, "请在系统设置中打开时静的提醒权限", Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public void keepAwake(final boolean keep) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (keep) {
                        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        if (webView != null) {
                            webView.setKeepScreenOn(true);
                        }
                    } else {
                        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        if (webView != null) {
                            webView.setKeepScreenOn(false);
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    finish();
                }
            });
        }

        @JavascriptInterface
        public void showToast(final String message) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void setScreenOrientation(final String mode) {
            final int requested;
            if ("portrait".equals(mode)) {
                requested = ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT;
            } else if ("auto".equals(mode)) {
                requested = ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR;
            } else {
                requested = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (getRequestedOrientation() != requested) {
                        setRequestedOrientation(requested);
                    }
                }
            });
        }

        @JavascriptInterface
        public String getVersion() {
            return "1.6.2";
        }
    }
}


